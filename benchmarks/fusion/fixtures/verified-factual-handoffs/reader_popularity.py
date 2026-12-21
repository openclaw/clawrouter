"""Check the archived popularity of wrong entity choices on the reader's actual menu."""

import argparse
import json
from collections import Counter
from fractions import Fraction
from pathlib import Path

from lexical_handoff_transfer import plans_for
from local_receipts import key
from margin_replication import prepare
from resolve_entity import decode


def count_errors(observations):
    counts = Counter()
    expected = Fraction()
    for case, menu, choice in observations:
        if (
            len(menu) < 2
            or len(set(menu)) != len(menu)
            or not set(menu) <= case.scores.keys()
        ):
            raise ValueError("invalid candidate menu")
        if choice is not None and choice not in menu:
            raise ValueError("reader choice outside actual menu")
        counts["cases"] += 1
        if choice == case.gold:
            counts["correct"] += 1
            continue
        counts["misses"] += 1
        if case.gold not in menu:
            counts["gold_absent"] += 1
            continue
        if choice is None:
            counts["invalid_on_menu"] += 1
            continue
        gold_prior = case.scores[case.gold][3]
        difference = case.scores[choice][3] - gold_prior
        counts["valid_on_menu_misses"] += 1
        counts["higher"] += difference > 0
        counts["lower"] += difference < 0
        counts["tied"] += difference == 0
        more_popular = sum(
            case.scores[u][3] > gold_prior for u in menu if u != case.gold
        )
        expected += Fraction(more_popular, len(menu) - 1)
    fields = (
        "cases",
        "correct",
        "misses",
        "gold_absent",
        "invalid_on_menu",
        "valid_on_menu_misses",
        "higher",
        "tied",
        "lower",
    )
    return {
        **{k: counts[k] for k in fields},
        "uniform_expected_higher": float(expected),
        "uniform_expected_higher_fraction": str(expected),
    }


def audit(observations):
    return {
        "all": count_errors(observations),
        "by_kind": {
            kind: count_errors([r for r in observations if r[0].kind == kind])
            for kind in sorted({r[0].kind for r in observations})
        },
    }


def evaluate(cache):
    groups, _, held, _, _ = prepare(cache)
    observations = []
    panels = {}
    for name, rows in (("fresh_transfer", held), *groups.items()):
        panel = []
        for row in rows:
            case = row["case"]
            stage = plans_for(case)["lexical_width"][1][0]
            receipt = row["direct"]
            if (
                key(stage[0]) != receipt["key"]
                or decode(receipt, stage) != row["direct_value"]
            ):
                raise ValueError(
                    "archived direct choice differs from its source request"
                )
            panel.append((case, list(stage[1].values()), row["direct_value"]))
        observations.extend(panel)
        panels[name] = count_errors(panel)
    return {**audit(observations), "panels": panels}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(evaluate(parser.parse_args().cache), indent=2, sort_keys=True))
