"""Measure the cost and coverage of a second reader after actual top-eight retrieval."""

import argparse
import json
from collections import Counter, defaultdict
from dataclasses import dataclass, replace
from pathlib import Path

from contextual_entity import parse, rank, request
from qampari import FAMILIES, cost, hashed
from shadowlink import select
from synthesize import checked_run, key

CALIBRATION_SHA = "febacba727924ffd6e8e0bfd9999fb16caf8672d0093013221b4bd41d3684f8c"
FAMILIES_IN_ORDER = ("llama", "qwen")


def shortlist(case):
    order, _ = rank(case, "semantic_pop")
    included = set(order[:8])
    return replace(
        case,
        options=tuple(u for u in case.options if u in included),
        scores={u: case.scores[u] for u in included},
    )


@dataclass(frozen=True)
class Ballots:
    archive: str
    margin: float
    llama: str | None
    qwen: str | None


def agree(a, b):
    return a if a == b else None


def quorum(archive, first, second):
    if archive in (first, second):
        return archive
    return agree(first, second)


def shortcut(b, threshold):
    return threshold is not None and b.qwen == b.archive and b.margin >= threshold


def calibration(examples, journal):
    rows = []
    for c in examples:
        predictions = {}
        for family in FAMILIES_IN_ORDER:
            req, labels = request(c, family, family == "qwen")
            predictions[family] = parse(journal.ask(req), labels)
        order, gap = rank(c, "semantic_pop")
        rows.append((Ballots(order[0], gap, **predictions), c.gold))
    candidates = {b.margin for b, _ in rows if b.qwen == b.archive}
    best = None
    saved = 0
    for threshold in sorted(candidates, reverse=True):
        skips = [(b, gold) for b, gold in rows if shortcut(b, threshold)]
        if len(skips) > saved and all(
            b.qwen == b.llama or b.qwen == gold for b, gold in skips
        ):
            best = threshold
            saved = len(skips)
    return {"cases": len(rows), "minimum_margin": best, "llama_calls_saved": saved}


def routes(b, threshold):
    consensus = agree(b.llama, b.qwen)
    both = ("llama", "qwen")
    reverse = both[::-1]
    quorum_id = quorum(b.archive, b.llama, b.qwen)
    skip = shortcut(b, threshold)
    return {
        "archive": (b.archive, ()),
        "llama": (b.llama, ("llama",)),
        "qwen": (b.qwen, ("qwen",)),
        "llama_archive": (agree(b.llama, b.archive), ("llama",)),
        "qwen_archive": (agree(b.qwen, b.archive), ("qwen",)),
        "full_agreement": (consensus, both if b.llama is not None else ("llama",)),
        "qwen_first_agreement": (
            consensus,
            reverse if b.qwen is not None else ("qwen",),
        ),
        "calibrated": (
            b.qwen if skip else consensus,
            ("qwen",) if skip or b.qwen is None else reverse,
        ),
        "quorum_eager": (quorum_id, both),
        "quorum_llama_first": (b.archive, ("llama",))
        if b.llama == b.archive
        else (quorum(b.archive, b.llama, b.qwen), both),
        "quorum_qwen_first": (b.archive, ("qwen",))
        if b.qwen == b.archive
        else (quorum(b.archive, b.qwen, b.llama), reverse),
    }


def evaluate(data, journal):
    pairs, fit = data
    cases = [shortlist(c) for pair in pairs for c in pair]
    plan = {
        (i, f): request(c, f, f == "qwen")
        for f in FAMILIES_IN_ORDER
        for i, c in enumerate(cases)
    }
    expected = {key(req) for req, _ in plan.values()}
    if len(expected) != len(plan) or not set(journal.done) <= expected:
        raise ValueError("duplicate or foreign shortlist request")
    receipts = {}
    reads = {}
    for tag, (req, labels) in plan.items():
        r = receipts[tag] = journal.ask(req)
        reads[tag] = parse(r, labels)
    metrics = defaultdict(Counter)
    paired = defaultdict(Counter)
    ceiling = Counter()
    for i, c in enumerate(cases):
        retained = c.gold in c.options
        ceiling[c.kind] += retained
        order, gap = rank(c, "semantic_pop")
        b = Ballots(order[0], gap, reads[i, "llama"], reads[i, "qwen"])
        outcomes = routes(b, fit["minimum_margin"])
        baseline = outcomes["full_agreement"][0]
        for arm, (answer, charged) in outcomes.items():
            m = metrics[arm]
            m["cases"] += 1
            m["returned"] += answer is not None
            m["correct"] += answer == c.gold
            m["wrong"] += answer is not None and answer != c.gold
            m["deferred"] += answer is None
            m["returned_on_missing_gold"] += answer is not None and not retained
            for family in FAMILIES_IN_ORDER:
                m[family + "_calls"] += family in charged
            m.update(cost([receipts[i, f] for f in charged]))
            d = paired[arm]
            if answer != baseline:
                d["added_correct"] += answer == c.gold
                d["lost_correct"] += baseline == c.gold
                d["added_wrong"] += answer is not None and answer != c.gold
                d["removed_wrong"] += baseline is not None and baseline != c.gold
        if any(
            outcomes[arm][0] != outcomes["quorum_eager"][0]
            for arm in ("quorum_llama_first", "quorum_qwen_first")
        ):
            raise ValueError("quorum order changed the decision")
    return {
        "calibration": fit,
        "groups": [hashed("group", pair[0].name) for pair in pairs],
        "gold_in_shortlist": ceiling,
        "metrics": metrics,
        "changes_from_full_agreement": paired,
        "acquisition": cost(list(journal.done.values())),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for field in ("cache", "calibration_journal", "journal"):
        p.add_argument(field, type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    prior, _ = select(a.cache)
    pairs, inventory = select(a.cache, sizes=range(13, 31), exclude=prior)
    fit = checked_run(
        [c for pair in prior[48:144] for c in pair],
        a.calibration_journal,
        "replay",
        CALIBRATION_SHA,
        evaluate=calibration,
    )
    result = checked_run(
        (pairs[:48], fit),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=FAMILIES.values(),
    )
    print(
        json.dumps({"source_inventory": inventory, **result}, sort_keys=True, indent=2)
    )


if __name__ == "__main__":
    main()
