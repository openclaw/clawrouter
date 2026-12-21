"""Compare category-aware large readers on identical adaptive entity shortlists."""

import argparse
import json
import os
from collections import Counter, defaultdict
from functools import partial
from pathlib import Path

from category_evidence import SNAPSHOT, card_packet, category_match, cohort, menu
from contextual_entity import rank
from lexical_handoff_transfer import plans_for, read_source, report
from local_receipts import checked_run, key, receipt_digest
from qampari import FAMILIES, cost
from reader_popularity import audit
from resolve_entity import decode, make_request, resolve
from retrieval_width import paired, validate_cached_reading
from source_maps import unique_object

SNAPSHOT_PIN = "38887e48d462557e31383750bf647833fafe6f7f4d5e624681f2e524a48cc086"
GATES = {
    "cross_categories": ("qwen_titles", "llama_categories"),
    "cross_blank": ("qwen_titles", "llama_blank"),
    "same_categories": ("qwen_titles", "qwen_categories"),
    "evidence_first": ("qwen_categories", "llama_categories"),
    "evidence_first_blank": ("qwen_categories", "llama_blank"),
}


def readings(packet, cards):
    return {
        "qwen_titles": make_request(packet, "qwen", reverse=True, neutral=True),
        "llama_titles": make_request(packet, "llama"),
        "llama_blank": make_request(packet, "llama", reverse=True, cards=True),
        "llama_categories": make_request(cards, "llama", reverse=True, cards=True),
        "qwen_categories": make_request(cards, "qwen", reverse=True, cards=True),
    }


def prepare(cache, *, omit_stubs=False):
    if receipt_digest(SNAPSHOT) != SNAPSHOT_PIN:
        raise ValueError("category snapshot checksum differs")
    pages = json.loads(SNAPSHOT.read_bytes(), object_pairs_hook=unique_object)
    data = []
    seen = set()
    coverage = Counter()
    for case in cohort(cache):
        packet = menu(case)
        cards = card_packet(packet, pages, omit_stubs=omit_stubs)
        stages = readings(packet, cards)
        if stages["llama_titles"] != plans_for(case)["lexical_width"][1][0]:
            raise ValueError("category trial changed the direct reader's request")
        options = cards["candidates"]
        seen.update(v["title"] for v in options)
        coverage.update(
            menu_slots=len(options),
            slots_with_evidence=sum(bool(v["description"]) for v in options),
            gold_on_menu=case.gold in stages["llama_titles"][1].values(),
            gold_with_evidence=any(
                v["id"] == case.gold and v["description"] for v in options
            ),
        )
        category_pick = category_match(cards, rank(case, "semantic_pop")[0])
        data.append((case, packet["preferred"], stages, category_pick))
    if seen != pages.keys():
        raise ValueError("category snapshot differs from menu title set")
    coverage.update(
        unique_titles=len(seen), exact_pages=sum(v is not None for v in pages.values())
    )
    return data, coverage


def inventory(rows):
    return {key(req): req for _, _, stages, _ in rows for req, _ in stages.values()}


def evaluate(data, journal, *, prior=None):
    rows, coverage = data
    expected = inventory(rows)
    prior = prior or {}
    missing = {k: r for k, r in expected.items() if k not in prior}
    if not journal.done.keys() <= missing.keys():
        raise ValueError("foreign or previously measured category trial request")
    receipts_by_key = {k: prior[k] for k in expected.keys() & prior.keys()}
    for k, r in (receipts_by_key | journal.done).items():
        validate_cached_reading(r, expected[k]["model"])
    for k, req in sorted(missing.items(), key=lambda item: item[1]["model"]):
        receipts_by_key[k] = journal.ask(req)
    decisions = defaultdict(list)
    metrics = defaultdict(Counter)
    by_kind = defaultdict(Counter)
    disagreements = Counter()
    for case, preferred, stages, category_pick in rows:
        values = {"retrieval": (preferred, []), "category_overlap": (category_pick, [])}
        for name, stage in stages.items():
            receipt = receipts_by_key[key(stage[0])]
            values[name] = (decode(receipt, stage), [receipt])
        for first_name in ("qwen_titles", "qwen_categories", "llama_titles"):
            disagreements[first_name] += values[first_name][0] != preferred
        for name, (source, challenger) in GATES.items():
            lead, first = values[source]
            second, receipts = values[challenger]
            values[name] = (
                (second, first + receipts) if lead != preferred else (lead, first)
            )
        for name, challenger in (
            ("cross_cards", "qwen_categories"),
            ("same_cards", "llama_categories"),
        ):
            values[name] = resolve(
                {"preferred": preferred},
                name,
                (stages["llama_titles"], stages[challenger]),
                lambda req: receipts_by_key[key(req)],
            )
        by_kind[case.kind]["cases"] += 1
        for name, (value, receipts) in values.items():
            by_kind[case.kind][name] += value == case.gold
            decisions[name].append(value)
            metrics[name].update(cost(receipts))
            metrics[name].update(
                correct=value == case.gold,
                invalid=value is None,
                dense_reads=sum(r["model"] == FAMILIES["llama"] for r in receipts),
            )
            for receipt in receipts:
                family = "llama" if receipt["model"] == FAMILIES["llama"] else "qwen"
                metrics[name][family + "_input"] += receipt["prompt_tokens"]
                metrics[name][family + "_output"] += receipt["output_tokens"]
    cases = [case for case, _, _, _ in rows]
    comparisons = [
        ("cross_categories", control)
        for control in (
            "cross_blank",
            "same_categories",
            "llama_categories",
            "llama_titles",
            "qwen_titles",
        )
    ] + [("llama_categories", "llama_blank"), ("llama_categories", "llama_titles")]
    comparisons.extend(
        ("evidence_first", control)
        for control in (
            "evidence_first_blank",
            "cross_categories",
            "llama_categories",
            "llama_blank",
            "llama_titles",
            "qwen_categories",
        )
    )
    comparisons.extend(
        ("cross_cards", control)
        for control in ("same_cards", "llama_titles", "llama_categories")
    )
    popularity = {
        arm: audit(
            [
                (case, list(stages[arm][1].values()), answer)
                for (case, _, stages, _), answer in zip(
                    rows, decisions[arm], strict=True
                )
            ]
        )
        for arm in ("llama_titles", "llama_categories")
    }
    extra = {}
    if "qwen_blank" in decisions:
        comparisons.append(("qwen_categories", "qwen_blank"))
        comparisons.append(("qwen_categories", "llama_titles"))
        extra["category_readers_both_wrong"] = sum(
            q != c.gold and l != c.gold
            for c, q, l in zip(
                cases,
                decisions["qwen_categories"],
                decisions["llama_categories"],
                strict=True,
            )
        )
    return {
        **extra,
        "snapshot_sha256": SNAPSHOT_PIN,
        "cases": len(cases),
        "names": len({c.name for c in cases}),
        "coverage": coverage,
        "disputes": disagreements,
        "popularity": popularity,
        "reused_requests": len(expected) - len(missing),
        "routes": metrics,
        "correct_by_kind": by_kind,
        "paired": {
            a + "_vs_" + b: paired(cases, decisions[b], decisions[a])
            for a, b in comparisons
        },
        "acquisition": cost(list(journal.done.values())),
    }


def bind_overlay(journal, source_pin, binding):
    # checked_run holds the supplement journal's lock throughout this callback.
    if binding.is_file():
        if binding.read_text(encoding="ascii").strip() != source_pin:
            raise ValueError("supplement was started with another original journal")
    elif journal.live and not journal.done:
        with binding.open("x", encoding="ascii") as out:
            out.write(source_pin + "\n")
            out.flush()
            os.fsync(out.fileno())
    else:
        raise ValueError("supplement is missing its original journal binding")


def evaluate_overlay(data, journal, *, prior, source_pin, binding):
    bind_overlay(journal, source_pin, binding)
    return evaluate(data, journal, prior=prior)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "replay"))
    parser.add_argument("cache", type=Path)
    parser.add_argument("journal", type=Path)
    parser.add_argument("--expect-sha256")
    parser.add_argument(
        "--without-stubs",
        type=Path,
        metavar="ORIGINAL_JOURNAL",
        help="omit topical stub categories and reuse matching original requests",
    )
    parser.add_argument("--original-sha256", help="pin an independent original journal")
    args = parser.parse_args()
    if args.original_sha256 and not args.without_stubs:
        parser.error("--original-sha256 requires --without-stubs")
    prior = {}
    original_pin = None
    score = evaluate
    if args.without_stubs:
        if args.journal.resolve() == args.without_stubs.resolve():
            parser.error("base and supplement journals must be distinct")
        original_pin = (
            args.original_sha256 or report("category-handoff")["journal_sha256"]
        )
        prior = read_source(args.without_stubs, original_pin)
        original, _ = prepare(args.cache)
        if prior.keys() != inventory(original).keys():
            raise ValueError("original category trial inventory differs")
        score = partial(
            evaluate_overlay,
            prior=prior,
            source_pin=original_pin,
            binding=args.journal.with_name(args.journal.name + ".original.sha256"),
        )
    result = checked_run(
        prepare(args.cache, omit_stubs=bool(args.without_stubs)),
        args.journal,
        args.mode,
        args.expect_sha256,
        evaluate=score,
        models=FAMILIES.values(),
    )
    if original_pin:
        result["original_journal_sha256"] = original_pin
    print(json.dumps(result, sort_keys=True, indent=2))
