"""Measure complete local batch CLI latency with a position-balanced three-arm crossover."""

import argparse
import hashlib
import json
import os
import platform
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from collections import Counter
from itertools import permutations
from pathlib import Path

from contextual_entity import rank
from local_receipts import DURATIONS, ENDPOINT, PINS, checked_run
from qampari import FAMILIES
from resolve_entity import prepare_batch, run_batch
from retrieval_width import paired
from shadowlink import select
from title_choice_transfer import packet_for

ARMS = {
    "direct": ("lead", "packet"),
    "serial": ("qwen_handoff", "packet"),
    "grouped": ("qwen_handoff", "grouped"),
}
ORDERS = tuple(permutations(ARMS))
CLI = Path(__file__).with_name("resolve_entity.py")


def cases_for(cache):
    previous, _ = select(cache)
    wide, _ = select(cache, sizes=range(13, 31), exclude=previous)
    other, _ = select(cache, sizes=range(13, 81), exclude=previous + wide[:144])
    pairs = other[24:48]
    prior_names = {a.name for a, _ in previous + wide[:144] + other[:24]}
    if len(pairs) != 24 or prior_names.intersection(a.name for a, _ in pairs):
        raise ValueError("incomplete or overlapping serving cohort")
    return [c for pair in pairs for c in pair]


def digest(value):
    return hashlib.sha256(
        json.dumps(
            value, sort_keys=True, separators=(",", ":"), allow_nan=False
        ).encode()
    ).hexdigest()


def write_once(path, value):
    with path.open("x", encoding="utf-8") as f:
        json.dump(value, f, sort_keys=True, allow_nan=False)
        f.flush()
        os.fsync(f.fileno())


def residents():
    with urllib.request.urlopen(ENDPOINT + "/api/ps", timeout=10) as r:
        models = json.load(r)["models"]
    return {
        "pinned": sorted(
            m["name"]
            for m in models
            if m["name"] in PINS and m["digest"] == PINS[m["name"]]
        ),
        "other_count": sum(m.get("digest") not in PINS.values() for m in models),
    }


def source_identity():
    folder = CLI.parent.resolve()
    files = {
        path.resolve()
        for module in tuple(sys.modules.values())
        if (name := getattr(module, "__file__", None))
        and (path := Path(name)).suffix == ".py"
        and path.resolve().parent == folder
    }
    return {
        "python": platform.python_version(),
        "platform": platform.system() + "-" + platform.machine(),
        "source_sha256": digest(
            {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
        ),
    }


def campaign_state(directory, mode, expected, *, tags=None, context=None):
    if tags is None:
        tags = [f"{i}-{arm}" for i, order in enumerate(ORDERS, 1) for arm in order]
    required = {
        tag + suffix
        for tag in tags
        for suffix in (".start.json", ".finish.json", ".jsonl", ".jsonl.sha256")
    }
    header = directory / "campaign.json"
    entries = {p.name for p in directory.iterdir()}
    if not entries and mode == "acquire" and expected is None:
        new = {
            "session": uuid.uuid4().hex,
            "started_unix_ns": time.time_ns(),
            **source_identity(),
        }
        if context is not None:
            new["context"] = context
        write_once(header, new)
        return new, True
    if not required <= entries or entries - required - {
        "campaign.json",
        "measurement.sha256",
    }:
        raise ValueError(
            "incomplete or foreign campaign inventory; preserve the original attempt"
        )
    saved = json.loads(header.read_bytes()) if header.is_file() else None
    if context is not None and (saved is None or saved.get("context") != context):
        raise ValueError("campaign context differs")
    return saved, False


def measure(directory, tag, arm, packets, campaign, *, cli=CLI, flags=None):
    start_path = directory / (tag + ".start.json")
    finish = directory / (tag + ".finish.json")
    journal = directory / (tag + ".jsonl")
    config = {"arm": arm, "input_sha256": digest(packets), "trial": tag}
    if source_identity()["source_sha256"] != campaign["source_sha256"]:
        raise ValueError("campaign executable changed")
    config.update(campaign_sha256=digest(campaign), started_unix_ns=time.time_ns())
    if (
        start_path.exists()
        or finish.exists()
        or journal.exists()
        or journal.with_suffix(".jsonl.sha256").exists()
    ):
        raise ValueError(f"existing artifacts for {tag}; inspect before acquisition")
    if flags is None:
        strategy, order = ARMS[arm]
        flags = ["--strategy", strategy, "--batch-order", order]
    with tempfile.TemporaryDirectory(dir=directory) as td:
        packet_path = Path(td) / "input.json"
        packet_path.write_text(json.dumps(packets), encoding="utf-8")
        write_once(start_path, config)
        before = residents()
        args = [
            sys.executable,
            "-B",
            str(cli),
            "acquire",
            str(packet_path),
            str(journal),
            *flags,
        ]
        start = time.monotonic_ns()
        result = subprocess.run(args, stdout=subprocess.PIPE, check=True)
        wall = time.monotonic_ns() - start
        after = residents()
    if source_identity()["source_sha256"] != campaign["source_sha256"]:
        raise ValueError("campaign executable changed during trial")
    output = json.loads(result.stdout)
    record = {
        **config,
        "finished_unix_ns": time.time_ns(),
        "before": before,
        "after": after,
        "wall_ns": wall,
        "journal_sha256": output["journal_sha256"],
        "output_sha256": digest(output),
    }
    write_once(finish, record)
    print(f"{tag} completed in {wall / 1e9:.2f} s", file=sys.stderr, flush=True)


def trial_record(directory, tag, arm, packets, campaign):
    record = json.loads((directory / (tag + ".finish.json")).read_bytes())
    config = {"arm": arm, "input_sha256": digest(packets), "trial": tag}
    if campaign is not None:
        start, finish = record["started_unix_ns"], record["finished_unix_ns"]
        if (
            type(start) is not int
            or type(finish) is not int
            or not campaign["started_unix_ns"] <= start <= finish
        ):
            raise ValueError("invalid trial timestamps")
        config.update(campaign_sha256=digest(campaign), started_unix_ns=start)
    for state in (record["before"], record["after"]):
        if (
            not isinstance(state["pinned"], list)
            or not set(state["pinned"]) <= PINS.keys()
            or type(state["other_count"]) is not int
            or state["other_count"] < 0
        ):
            raise ValueError("invalid resident inventory")
    if json.loads((directory / (tag + ".start.json")).read_bytes()) != config or any(
        record[k] != v for k, v in config.items()
    ):
        raise ValueError("trial inputs or arm changed")
    if type(record["wall_ns"]) is not int or record["wall_ns"] <= 0:
        raise ValueError("missing measured wall time")
    return record


def audit(directory, tag, arm, cases, packets, campaign, *, route=None):
    record = trial_record(directory, tag, arm, packets, campaign)
    strategy, order = ARMS[arm] if route is None else route
    plans = prepare_batch(packets, strategy, False)
    diagnostics = Counter()

    def evaluate(plans, journal):
        output = run_batch(plans, journal, strategy=strategy, order=order)
        previous = None
        for r in journal.done.values():
            if not all(k in r.get("native_ns", {}) for k in DURATIONS):
                raise ValueError("missing native duration")
            diagnostics.update(r["native_ns"])
            diagnostics["model_transitions"] += int(
                previous is not None and previous != r["model"]
            )
            diagnostics["heavy_calls"] += r["model"] == FAMILIES["llama"]
            previous = r["model"]
        return output

    output = checked_run(
        plans,
        directory / (tag + ".jsonl"),
        "replay",
        record["journal_sha256"],
        evaluate=evaluate,
    )
    if (
        digest(output) != record["output_sha256"]
        or record["wall_ns"] < output["usage"]["elapsed_ns"]
    ):
        raise ValueError("recorded CLI response or wall interval differs")
    answers = [r["candidate_id"] for r in output["results"]]
    if len(answers) != len(cases):
        raise ValueError("incomplete trial")
    return (
        record,
        answers,
        {
            **output["usage"],
            **diagnostics,
            "wall_ns": record["wall_ns"],
            "correct": sum(v == c.gold for v, c in zip(answers, cases, strict=True)),
            "invalid": answers.count(None),
        },
    )


def run(cache, directory, mode, expected=None):
    cases = cases_for(cache)
    if mode == "acquire":
        directory.mkdir(mode=0o700, parents=False, exist_ok=True)
    seal = directory / "measurement.sha256"
    if mode == "replay" and not seal.is_file() and not expected:
        raise ValueError("replay requires a measurement seal")
    campaign, fresh = campaign_state(directory, mode, expected)
    totals = {a: Counter() for a in ARMS}
    answers = {a: [] for a in ARMS}
    records = []
    blocks = []
    for i, order in enumerate(ORDERS):
        sub = cases[i * 8 : (i + 1) * 8]
        packets = [
            {**packet_for(c), "preferred": rank(c, "semantic_pop")[0][0]} for c in sub
        ]
        trials = {}
        for arm in order:
            tag = f"{i + 1}-{arm}"
            if fresh:
                measure(directory, tag, arm, packets, campaign)
            record, values, stats = audit(directory, tag, arm, sub, packets, campaign)
            if (
                campaign
                and records
                and records[-1]["finished_unix_ns"] > record["started_unix_ns"]
            ):
                raise ValueError("invalid trial chronology")
            totals[arm].update(stats)
            answers[arm].extend(values)
            records.append(record)
            trials[arm] = {
                **stats,
                "before": record["before"],
                "after": record["after"],
                "journal_sha256": record["journal_sha256"],
            }
        blocks.append({"order": order, "trials": trials})
    checksum = digest(records)
    if (expected is not None and checksum != expected) or (
        seal.exists() and checksum != json.loads(seal.read_bytes())
    ):
        raise ValueError("measurement seal differs")
    if mode == "acquire" and not seal.exists():
        write_once(seal, checksum)
    return {
        "measurement_sha256": checksum,
        "capture": campaign
        or {"session": "legacy; no embedded timestamps or executable fingerprint"},
        "cases": len(cases),
        "blocks": blocks,
        "totals": totals,
        "grouped_vs_direct": paired(cases, answers["direct"], answers["grouped"]),
        "serial_vs_direct": paired(cases, answers["direct"], answers["serial"]),
        "schedule_answer_disagreements": sum(
            a != b for a, b in zip(answers["serial"], answers["grouped"], strict=True)
        ),
        "grouped_faster_blocks": {
            a: sum(
                b["trials"]["grouped"]["wall_ns"] < b["trials"][a]["wall_ns"]
                for b in blocks
            )
            for a in ("direct", "serial")
        },
    }


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("mode", choices=("acquire", "replay"))
    cli.add_argument("cache", type=Path)
    cli.add_argument("directory", type=Path)
    cli.add_argument("--expect-sha256")
    args = cli.parse_args()
    print(
        json.dumps(
            run(args.cache, args.directory, args.mode, args.expect_sha256),
            indent=2,
            sort_keys=True,
        )
    )
