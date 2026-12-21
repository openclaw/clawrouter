"""Ablate only the description values in the same entity-card prompts."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from entity_cards_trial import evaluate as primary
from entity_cards_trial import packet, sources
from qampari import FAMILIES, cost
from resolve_entity import planned, resolve
from synthesize import checked_run, key

ARMS = ("cards", "same_cards", "cross_cards")


def evaluate(data, journal):
    pairs, cards, prior = data
    inputs = []
    proposed = {}
    for pair in pairs:
        for c in pair:
            p = packet(c, cards)
            blank = {
                **p,
                "candidates": [{**v, "description": ""} for v in p["candidates"]],
            }
            for arm in ARMS:
                full = planned(p, arm)
                empty = planned(blank, arm)
                # Resolve the frozen full route first; draw the identical empty route only as far as it went.
                actual, receipts = resolve(p, arm, full, lambda r: prior[key(r)])
                for req, _ in empty[: len(receipts)]:
                    proposed[key(req)] = req
                inputs.append((c.gold, actual, receipts, blank, arm, empty))
    if not set(journal.done) <= proposed.keys() - prior.keys():
        raise ValueError(
            "blank control contains an unexpected or previously recorded request"
        )
    available = {**prior}
    for digest, req in sorted(proposed.items(), key=lambda item: item[1]["model"]):
        if digest not in available:
            available[digest] = journal.ask(req)
    totals = defaultdict(lambda: defaultdict(Counter))
    paired = defaultdict(Counter)
    for gold, actual, full, blank, arm, empty in inputs:
        predicted, charged = resolve(blank, arm, empty, lambda r: available[key(r)])
        if len(charged) != len(full):
            raise ValueError("description ablation changed the escalation gate")
        for label, value, used in (
            ("full", actual, full),
            ("blank", predicted, charged),
        ):
            m = totals[arm][label]
            m["cases"] += 1
            m["correct"] += value == gold
            m.update(cost(used))
        paired[arm]["full_wins"] += actual == gold and predicted != gold
        paired[arm]["full_losses"] += actual != gold and predicted == gold
    return {
        "metrics": totals,
        "paired": paired,
        "acquisition": cost(list(journal.done.values())),
    }


def prior_receipts(data, journal):
    primary(data, journal)
    return {"receipts": journal.done}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for field in ("cache", "primary_journal", "journal"):
        p.add_argument(field, type=Path)
    p.add_argument("--primary-sha256", required=True)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    data = sources(a.cache)
    prior = checked_run(
        data, a.primary_journal, "replay", a.primary_sha256, evaluate=prior_receipts
    )["receipts"]
    result = checked_run(
        (*data, prior),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=FAMILIES.values(),
    )
    print(
        json.dumps(
            {"primary_journal_sha256": a.primary_sha256, **result},
            sort_keys=True,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
