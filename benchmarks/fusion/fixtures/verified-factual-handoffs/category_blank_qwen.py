"""Isolate Qwen category content with a matched blank-card control."""

import argparse
import json
from functools import partial
from pathlib import Path

from category_evidence import menu
from category_handoff import evaluate_overlay, inventory, prepare
from lexical_handoff_transfer import read_source, report
from local_receipts import checked_run
from qampari import FAMILIES
from resolve_entity import make_request
from serving_crossover import digest


def sources(cache, original, corrected, pins):
    original_pin, corrected_pin = pins
    if (
        corrected.with_name(corrected.name + ".original.sha256").read_text().strip()
        != original_pin
    ):
        raise ValueError("corrected journal references a different original")
    old = read_source(original, original_pin)
    original_rows, _ = prepare(cache)
    if old.keys() != inventory(original_rows).keys():
        raise ValueError("incomplete original inventory")
    extra = read_source(corrected, corrected_pin)
    rows, coverage = prepare(cache, omit_stubs=True)
    if extra.keys() != inventory(rows).keys() - old.keys():
        raise ValueError("incorrect corrected supplement")
    for case, _, stages, _ in rows:
        stages["qwen_blank"] = make_request(
            menu(case), "qwen", reverse=True, cards=True
        )
    return (rows, coverage), old | extra


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "replay"))
    for name in ("cache", "original", "corrected", "journal"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--expect-sha256")
    parser.add_argument(
        "--source-pins", nargs=2, metavar=("ORIGINAL_SHA256", "CORRECTED_SHA256")
    )
    args = parser.parse_args()
    if len({p.resolve() for p in (args.original, args.corrected, args.journal)}) != 3:
        parser.error("supply three distinct journals")
    pins = args.source_pins or [
        report(k)["journal_sha256"]
        for k in ("category-handoff", "category-handoff-no-stubs")
    ]
    data, prior = sources(args.cache, args.original, args.corrected, pins)
    result = checked_run(
        data,
        args.journal,
        args.mode,
        args.expect_sha256,
        evaluate=partial(
            evaluate_overlay,
            prior=prior,
            source_pin=digest(pins),
            binding=args.journal.with_name(args.journal.name + ".sources.sha256"),
        ),
        models=[FAMILIES["qwen"]],
    )
    print(json.dumps({"source_journals": pins, **result}, sort_keys=True, indent=2))
