"""Measure cross-family disagreement as a reason to defer an entity link."""

import argparse
import json
import random
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from contextual_entity import FAMILIES, fallback_to_archive, parse, rank, request
from contextual_entity import evaluate as evaluate_calibration
from qampari import cost, hashed
from shadowlink import select
from synthesize import checked_run, key

ARMS = ("archive_support", "same", "cross")
RATES = (50, 75, 90, 100)
NAMES = 96


@dataclass(frozen=True)
class Decision:
    tie: str
    valid: bool
    rank: int
    same: bool
    cross: bool
    correct: bool


def priority(row, arm):
    agrees = False if arm == "archive_support" else getattr(row, arm)
    return not row.valid, not agrees, row.rank, row.tie


def answered(rows, arm, percent):
    order = sorted(range(len(rows)), key=lambda i: priority(rows[i], arm))
    return set(order[: len(rows) * percent // 100])


def counts(rows, accepted):
    invalid = sum(not rows[i].valid for i in accepted)
    invalid_withheld = sum(not row.valid for row in rows) - invalid
    correct = sum(rows[i].correct for i in accepted)
    withheld = len(rows) - len(accepted)
    correct_withheld = sum(r.correct for r in rows) - correct
    return {
        "selected_slots": len(accepted),
        "answered": len(accepted) - invalid,
        "invalid_selected": invalid,
        "invalid_withheld": invalid_withheld,
        "correct": correct,
        "wrong": len(accepted) - correct - invalid,
        "deferred": withheld,
        "correct_withheld": correct_withheld,
        "wrong_withheld": withheld - correct_withheld - invalid_withheld,
    }


def bootstrap(rows, iterations=2000):
    """Resample whole name pairs, recomputing the 75% cut for both arms."""
    if not rows or len(rows) % 2:
        raise ValueError("expected nonempty name pairs")
    rng = random.Random(718)
    groups = len(rows) // 2
    n = len(rows) * 75 // 100
    deltas = []
    for _ in range(iterations):
        sample = []
        for _ in range(groups):
            j = 2 * rng.randrange(groups)
            sample.extend(rows[j : j + 2])
        cross = sum(sample[i].correct for i in answered(sample, "cross", 75))
        same = sum(sample[i].correct for i in answered(sample, "same", 75))
        deltas.append(100 * (cross - same) / n)
    deltas.sort()
    return [round(deltas[int((iterations - 1) * p)], 3) for p in (0.025, 0.975)]


def summarize(rows):
    fixed = {}
    for rate in RATES:
        accepted = {arm: answered(rows, arm, rate) for arm in ARMS}
        shared = accepted["cross"] & accepted["same"]
        only_cross = accepted["cross"] - shared
        only_same = accepted["same"] - shared
        deltas = [0] * (len(rows) // 2)
        for i in only_cross:
            deltas[i // 2] += rows[i].correct
        for i in only_same:
            deltas[i // 2] -= rows[i].correct
        fixed[rate] = {
            "names": {
                "cross_gains": sum(d > 0 for d in deltas),
                "cross_losses": sum(d < 0 for d in deltas),
                "ties": deltas.count(0),
            },
            "arms": {arm: counts(rows, ids) for arm, ids in accepted.items()},
            "matched_sets": {
                "shared": len(shared),
                "only_cross": len(only_cross),
                "only_cross_correct": sum(rows[i].correct for i in only_cross),
                "only_same": len(only_same),
                "only_same_correct": sum(rows[i].correct for i in only_same),
            },
        }
    agreement = {
        arm: counts(
            rows, {i for i, r in enumerate(rows) if r.valid and getattr(r, arm)}
        )
        for arm in ("same", "cross")
    }
    return {
        "fixed_quota": fixed,
        "accept_on_agreement": agreement,
        "primary_precision_delta_pp_cluster_interval": bootstrap(rows),
    }


def transfer(cases, batch, tags, method):
    metrics = {arm: Counter() for arm in ("lead", "same", "cross", "archive")}
    paired = {arm: Counter(wins=0, losses=0) for arm in ("lead", "same", "archive")}
    groups = {arm: Counter() for arm in metrics}
    failures = {arm: Counter() for arm in ("same", "cross")}
    for i, c in enumerate(cases):
        order, _ = rank(c, method)
        first, r = batch[tags[0], i]
        choices = {"lead": first, "archive": order[0]}
        metrics["lead"].update(cost([r]))
        for arm, tag in zip(("same", "cross"), tags[1:], strict=True):
            second, read = batch[tag, i]
            if first == order[0]:
                choices[arm] = first
                metrics[arm].update(cost([r]))
            else:
                choices[arm] = fallback_to_archive(first, second, order)
                metrics[arm].update(cost([r, read]))
            if choices[arm] != c.gold:
                if first == order[0]:
                    failures[arm]["lead_and_archive_agreed_wrong"] += 1
                elif c.gold in (first, second):
                    failures[arm]["ranked_the_correct_proposal_lower"] += 1
                else:
                    failures[arm]["neither_reader_proposed_gold"] += 1
        correct = {arm: x == c.gold for arm, x in choices.items()}
        for arm, ok in correct.items():
            metrics[arm]["correct"] += ok
            groups[arm][c.name] += ok
        for base, n in paired.items():
            n["wins"] += correct["cross"] and not correct[base]
            n["losses"] += correct[base] and not correct["cross"]
    group_deltas = {}
    for base, n in paired.items():
        ds = [score - groups[base][name] for name, score in groups["cross"].items()]
        group_deltas[base] = dict(Counter(ds))
        n.update(
            names_gained=sum(d > 0 for d in ds),
            names_lost=sum(d < 0 for d in ds),
            names_tied=ds.count(0),
        )
    return {
        "cases": len(cases),
        "metrics": metrics,
        "cross_vs": paired,
        "failure_counts": failures,
        "name_delta_counts": group_deltas,
    }


def evaluate(data, journal):
    pairs, lead, method = data
    other = next(f for f in FAMILIES if f != lead)
    chosen = pairs[48 : 48 + NAMES]
    if len(chosen) != NAMES:
        raise ValueError("incomplete fresh cohort")
    cases = [c for pair in chosen for c in pair]
    tags = [(lead, False), (lead, True), (other, True)]
    plan = {(tag, i): request(c, *tag) for tag in tags for i, c in enumerate(cases)}
    expected = {key(req) for req, _ in plan.values()}
    if len(expected) != len(plan) or not set(journal.done) <= expected:
        raise ValueError("duplicate or unexpected selective-answer request")
    batch = {}
    for k, (req, labels) in plan.items():
        receipt = journal.ask(req)
        batch[k] = parse(receipt, labels), receipt
    rows = []
    usage = {arm: Counter() for arm in ARMS}
    for i, c in enumerate(cases):
        first, r = batch[tags[0], i]
        order, _ = rank(c, method)
        valid = first is not None
        rows.append(
            Decision(
                hashed("entity-deferral", c.before + c.mention + c.after),
                valid,
                order.index(first) if valid else len(order),
                valid and first == batch[tags[1], i][0],
                valid and first == batch[tags[2], i][0],
                first == c.gold,
            )
        )
        for arm, tag in zip(ARMS, (None, tags[1], tags[2]), strict=True):
            second = [batch[tag, i][1]] if valid and tag is not None else []
            usage[arm].update(cost([r, *second]))
    return {
        "groups": [hashed("group", pair[0].name) for pair in chosen],
        "ranked_proposal_transfer": transfer(cases, batch, tags, method),
        "lead": lead,
        "archive_ranker": method,
        "usage": usage,
        "acquisition": cost(list(journal.done.values())),
        **summarize(rows),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for name in ("cache", "calibration_journal", "journal"):
        p.add_argument(name, type=Path)
    p.add_argument("--calibration-sha256", required=True)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    data = select(a.cache)
    calibration = checked_run(
        data,
        a.calibration_journal,
        "replay",
        a.calibration_sha256,
        evaluate=evaluate_calibration,
    )
    result = checked_run(
        (data[0], calibration["selected_lead"], calibration["selected_ranker"]),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=FAMILIES.values(),
    )
    print(
        json.dumps(
            {"calibration_journal_sha256": a.calibration_sha256, **result},
            indent=2,
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
