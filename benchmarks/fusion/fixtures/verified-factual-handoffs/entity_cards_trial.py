"""Replay a description-grounded entity resolver on 41 independent names."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from contextual_entity import parse, rank
from qampari import FAMILIES, cost, hashed
from resolve_entity import planned, resolve
from shadowlink import select, title
from synthesize import checked_run, key, receipt_digest

TRIAL_ARMS = (
    "lead",
    "cards",
    "same_titles",
    "cross_titles",
    "same_ranked",
    "cross_ranked",
    "same_cards",
    "cross_cards",
)
CARDS_SHA = "e2aec8b98bbf6f13c4f941150c305da2d794b4059d97139fe608782079bdfdda"


def packet(case, cards):
    order, _ = rank(case, "semantic_pop")
    return {
        "before": case.before,
        "mention": case.mention,
        "after": case.after,
        "preferred": order[0],
        "ranking": order,
        "candidates": [
            {
                "id": uri,
                "title": title(uri),
                "description": (cards[uri] or {}).get("description", ""),
            }
            for uri in case.options
        ],
    }


def evaluate(data, journal):
    pairs, cards = data
    cases = [c for pair in pairs for c in pair]
    inputs = [packet(c, cards) for c in cases]
    stages = {
        (i, arm): planned(p, arm) for i, p in enumerate(inputs) for arm in TRIAL_ARMS
    }
    possible = {key(req) for route in stages.values() for req, _ in route}
    if not set(journal.done) <= possible:
        raise ValueError("unexpected card trial receipt")
    leads = {key(stages[i, "lead"][0][0]) for i in range(len(cases))}
    recorded = set(journal.done)
    if recorded - leads and not leads <= recorded:
        raise ValueError("second readings require the complete lead batch")
    escalation = set()
    needed = {}
    for i, p in enumerate(inputs):
        req, labels = stages[i, "lead"][0]
        r = journal.ask(req)
        if parse(r, labels) != p["preferred"]:
            escalation.add(i)
        for arm in TRIAL_ARMS:
            route = stages[i, arm] if i in escalation else stages[i, arm][:1]
            for req, _ in route:
                needed[key(req)] = req
    if not set(journal.done) <= needed.keys():
        raise ValueError("journal contains unneeded escalation")
    for req in sorted(needed.values(), key=lambda r: r["model"]):
        journal.ask(req)
    metrics = defaultdict(Counter)
    contrasts = defaultdict(Counter)
    groups = defaultdict(Counter)
    conditional = defaultdict(lambda: defaultdict(Counter))
    for i, c in enumerate(cases):
        answers = {"archive": inputs[i]["preferred"]}
        for arm in TRIAL_ARMS:
            answers[arm], charged = resolve(
                inputs[i], arm, stages[i, arm], lambda r: journal.done[key(r)]
            )
            m = metrics[arm]
            m.update(cost(charged))
            invalid = [
                parse(receipt, labels) is None
                for receipt, (_, labels) in zip(charged, stages[i, arm])
            ]
            m["invalid_first_reads"] += invalid[0]
            m["invalid_second_reads"] += len(invalid) == 2 and invalid[1]
            m["both_invalid_used_upstream"] += len(invalid) == 2 and all(invalid)
        correct = {a: pred == c.gold for a, pred in answers.items()}
        for arm, pred in answers.items():
            m = metrics[arm]
            m["cases"] += 1
            m["correct"] += correct[arm]
            m[c.kind.lower() + "_correct"] += correct[arm]
            m["invalid"] += pred is None
            groups[arm][c.name] += correct[arm]
            bucket = conditional[
                "lead_disagreed" if i in escalation else "lead_agreed"
            ][arm]
            bucket["cases"] += 1
            bucket["correct"] += correct[arm]
        for arm, bases in {
            "cross_cards": (
                "same_cards",
                "cards",
                "lead",
                "cross_titles",
                "cross_ranked",
            ),
            "cross_ranked": ("same_ranked", "lead", "archive"),
            "same_cards": ("same_titles", "lead", "cards"),
            "cards": ("lead", "archive"),
        }.items():
            for base in bases:
                summary = contrasts[f"{arm}_vs_{base}"]
                summary["wins"] += correct[arm] and not correct[base]
                summary["losses"] += correct[base] and not correct[arm]
    for arm, group in groups.items():
        metrics[arm]["both_contexts_correct"] = sum(c == 2 for c in group.values())
    return {
        "source_cards_sha256": CARDS_SHA,
        "groups": [hashed("group", p[0].name) for p in pairs],
        "escalations": len(escalation),
        "metrics": metrics,
        "by_escalation": conditional,
        "name_delta_counts": {
            base: dict(
                Counter(
                    score - groups[arm][name]
                    for name, score in groups["cross_ranked"].items()
                )
            )
            for base, arm in (
                ("lead", "lead"),
                ("same", "same_ranked"),
                ("archive", "archive"),
            )
        },
        "paired": contrasts,
        "acquisition": cost(list(journal.done.values())),
    }


def sources(cache):
    path = Path(__file__).with_name("entity-card-snapshot.json")
    if receipt_digest(path) != CARDS_SHA:
        raise ValueError("candidate description snapshot mismatch")
    cards = json.loads(path.read_bytes())
    pairs = select(cache)[0][145:]
    if len(pairs) != 41 or {u for pair in pairs for u in pair[0].options} != set(cards):
        raise ValueError("candidate set differs from frozen snapshot")
    return pairs, cards


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    pairs, cards = sources(a.cache)
    print(
        json.dumps(
            checked_run(
                (pairs, cards),
                a.journal,
                a.mode,
                a.expect_sha256,
                evaluate=evaluate,
                models=FAMILIES.values(),
            ),
            sort_keys=True,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
