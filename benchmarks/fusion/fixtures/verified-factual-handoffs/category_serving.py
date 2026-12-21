"""Time Qwen and Llama on the same corrected entity cards using the actual batch CLI."""

import argparse
import json
from collections import Counter
from pathlib import Path

from category_blank_qwen import sources
from category_evidence import SNAPSHOT, card_packet, menu
from category_handoff import SNAPSHOT_PIN
from lexical_handoff_transfer import report
from local_receipts import key
from resolve_entity import decode, planned
from serving_crossover import audit, campaign_state, digest, measure, write_once

QL = ("qwen_cards", "cards")
LQ = tuple(reversed(QL))
ORDERS = (QL, LQ, LQ, QL, QL, LQ)


def run(cache, directory, mode, expected):
    pins = [
        report(s)["journal_sha256"]
        for s in ("category-handoff", "category-handoff-no-stubs")
    ]
    (rows, _), prior = sources(
        cache,
        cache / "category-handoff-v1.jsonl",
        cache / "category-handoff-no-stubs-v1.jsonl",
        pins,
    )
    pages = json.loads(SNAPSHOT.read_bytes())
    tags = [f"{i}-{arm}" for i, order in enumerate(ORDERS, 1) for arm in order]
    if mode == "acquire":
        directory.mkdir(mode=0o700, exist_ok=True)
    seal = directory / "measurement.sha256"
    if mode == "replay" and not seal.is_file() and not expected:
        raise ValueError("replay requires the measurement seal")
    campaign, fresh = campaign_state(
        directory,
        mode,
        expected,
        tags=tags,
        context={
            "protocol": "entity-category-serving-v1",
            "snapshot_sha256": SNAPSHOT_PIN,
            "source_journals": pins,
            "orders": [list(order) for order in ORDERS],
        },
    )
    records = []
    blocks = []
    totals = {a: Counter() for a in QL}
    for i, order in enumerate(ORDERS, 1):
        batch = rows[(i - 1) * 11 : i * 11]
        cases = [c for c, _, _, _ in batch]
        packets = [card_packet(menu(c), pages, omit_stubs=True) for c in cases]
        trials = {}
        for arm in order:
            tag = f"{i}-{arm}"
            anchor = []
            family = "qwen_categories" if arm == "qwen_cards" else "llama_categories"
            for p, (_, _, stages, _) in zip(packets, batch, strict=True):
                (stage,) = planned(p, arm)
                if stage != stages[family]:
                    raise ValueError("caller differs from the archived card prompt")
                anchor.append(decode(prior[key(stage[0])], stage))
            if fresh:
                measure(
                    directory,
                    tag,
                    arm,
                    packets,
                    campaign,
                    flags=["--strategy", arm, "--batch-order", "packet"],
                )
            record, answers, stats = audit(
                directory, tag, arm, cases, packets, campaign, route=(arm, "packet")
            )
            if records and records[-1]["finished_unix_ns"] > record["started_unix_ns"]:
                raise ValueError("overlapping trial intervals")
            stats["changed_answers"] = sum(
                a != b for a, b in zip(answers, anchor, strict=True)
            )
            totals[arm].update(stats)
            trials[arm] = {
                **stats,
                "before": record["before"],
                "after": record["after"],
                "journal_sha256": record["journal_sha256"],
            }
            records.append(record)
        blocks.append({"order": order, "trials": trials})
    checksum = digest(records)
    if (
        expected is not None
        and checksum != expected
        or seal.is_file()
        and json.loads(seal.read_bytes()) != checksum
    ):
        raise ValueError("timing checksum mismatch")
    if mode == "acquire" and not seal.exists():
        write_once(seal, checksum)
    return {
        "campaign": campaign,
        "measurement_sha256": checksum,
        "blocks": blocks,
        "totals": totals,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "replay"))
    parser.add_argument("cache", type=Path)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--expect-sha256")
    a = parser.parse_args()
    print(
        json.dumps(
            run(a.cache, a.directory, a.mode, a.expect_sha256), sort_keys=True, indent=2
        )
    )
