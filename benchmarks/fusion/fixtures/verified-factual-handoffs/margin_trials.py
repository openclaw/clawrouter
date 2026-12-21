"""Time a confidence-budgeted batch against direct lexical-width Llama."""

import argparse
import json
from functools import partial
from pathlib import Path

from evidence_critique import cohort
from lexical_handoff_transfer import plans_for, report
from local_receipts import checked_run
from resolve_entity import prepare_batch, run_batch
from resolve_margin_batch import prepare
from resolve_margin_batch import run as run_margin
from serving_crossover import (
    CLI,
    campaign_state,
    digest,
    measure,
    trial_record,
    write_once,
)
from serving_crossover import cases_for as serving_cases
from shadowlink import norm, select

ORDERS = (
    ("margin", "direct"),
    ("direct", "margin"),
    ("direct", "margin"),
    ("margin", "direct"),
)
CALIBRATION = Path(__file__).with_name("choice-margin-calibration-results.json")
MARGIN_CLI = Path(__file__).with_name("resolve_margin_batch.py")


def cases_for(cache):
    small, _ = select(cache)
    wide, _ = select(cache, sizes=range(13, 31), exclude=small)
    older = small + wide[:144]
    rest, _ = select(cache, sizes=range(13, 81), exclude=older)
    pairs = rest[48:96]
    excluded = older + rest[:48]
    if len(pairs) != 48 or {a.name for a, _ in excluded} & {a.name for a, _ in pairs}:
        raise ValueError("unexpected transfer cohort")
    previous_text = {
        norm(c.before + c.mention + c.after) for group in excluded for c in group
    }
    held = [c for group in pairs for c in group]
    if previous_text & {norm(c.before + c.mention + c.after) for c in held}:
        raise ValueError("prior passage in transfer cohort")
    return held


def trial_packets(cases, arm):
    route = "qwen_handoff" if arm == "margin" else "lexical_width"
    return [plans_for(c)[route][0] for c in cases]


def evaluate(cache, directory, mode, expected=None, *, tight_margin_only=False):
    if tight_margin_only:
        cases = cohort(cache) + serving_cases(cache)
        orders = tuple(tuple(reversed(order)) for order in ORDERS)
        context = {"protocol": "choice-margin-tight-v1", "quota": 6}
        quota = 6
        calibration = policy = None
        margin_flags = ["--quota", "6", "--margin-only"]
    else:
        cases = cases_for(cache)
        orders = ORDERS
        calibration = report("choice-margin-calibration")
        context = {
            "policy_sha256": digest(calibration),
            "protocol": "choice-margin-transfer-v1",
        }
        policy = calibration["policy"]
        quota = "disagreements"
        margin_flags = ["--quota", "disagreements", "--calibration", str(CALIBRATION)]
    tags = [f"{i}-{arm}" for i, order in enumerate(orders, 1) for arm in order]
    if mode == "acquire":
        directory.mkdir(mode=0o700, exist_ok=True)
    seal = directory / "measurement.sha256"
    if mode == "replay" and not seal.is_file() and not expected:
        raise ValueError("replay requires the measurement checksum")
    campaign, fresh = campaign_state(
        directory, mode, expected, tags=tags, context=context
    )
    records, blocks = [], []
    for i, order in enumerate(orders, 1):
        group = cases[(i - 1) * 24 : i * 24]
        block = {}
        for arm in order:
            tag = f"{i}-{arm}"
            packets = trial_packets(group, arm)
            if arm == "margin":
                cli = MARGIN_CLI
                flags = margin_flags
                plans = prepare(packets, policy, quota)
                run = partial(run_margin, policy=policy, quota=quota)
            else:
                cli = CLI
                flags = ["--strategy", "lexical_width", "--batch-order", "packet"]
                plans = prepare_batch(packets, "lexical_width", False)
                run = partial(run_batch, strategy="lexical_width", order="packet")
            if fresh:
                if (
                    calibration is not None
                    and report("choice-margin-calibration") != calibration
                ):
                    raise ValueError("fitted policy changed")
                measure(directory, tag, arm, packets, campaign, cli=cli, flags=flags)
            record = trial_record(directory, tag, arm, packets, campaign)
            if records and records[-1]["finished_unix_ns"] > record["started_unix_ns"]:
                raise ValueError("trial timestamps overlap")
            output = checked_run(
                plans,
                directory / (tag + ".jsonl"),
                "replay",
                record["journal_sha256"],
                evaluate=run,
            )
            if (
                digest(output) != record["output_sha256"]
                or record["wall_ns"] < output["usage"]["elapsed_ns"]
            ):
                raise ValueError("measured CLI response differs")
            records.append(record)
            block[arm] = {
                **record,
                **output["usage"],
                "dense_packets": output.get("dense_packets", len(packets)),
                "correct": sum(
                    v["candidate_id"] == c.gold
                    for v, c in zip(output["results"], group, strict=True)
                ),
            }
        blocks.append({"order": order, "arms": block})
    checksum = digest(records)
    if (
        expected is not None
        and expected != checksum
        or seal.is_file()
        and json.loads(seal.read_bytes()) != checksum
    ):
        raise ValueError("measurement checksum differs")
    if mode == "acquire" and not seal.exists():
        write_once(seal, checksum)
    return {"measurement_sha256": checksum, "campaign": campaign, "blocks": blocks}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("directory", type=Path)
    p.add_argument("--expect-sha256")
    p.add_argument(
        "--tight-margin-only",
        action="store_true",
        help="time the six-slot raw-margin replication cohort",
    )
    a = p.parse_args()
    print(
        json.dumps(
            evaluate(
                a.cache,
                a.directory,
                a.mode,
                a.expect_sha256,
                tight_margin_only=a.tight_margin_only,
            ),
            indent=2,
            sort_keys=True,
        )
    )
