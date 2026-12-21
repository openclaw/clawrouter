"""Measure the value of checking the alternate on exactly the same dispatched calls."""

import json
import math
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent


def sign_probability(wins, losses):
    n = wins + losses
    return min(
        1.0, 2 * sum(math.comb(n, k) for k in range(min(wins, losses) + 1)) / 2**n
    )


def evaluate(panel):
    guarded = panel["policies"]["4o/turbo"]
    calls = 0
    counts = Counter(
        {
            "held_tasks": 0,
            "full_tasks": 0,
            "guard_rescues_vs_unconditional": 0,
            "guard_harms_vs_unconditional": 0,
        }
    )
    for row in panel["rows"]:
        scores = row["scores"]
        trigger = not scores["4o"]["public"]
        calls += 1 + trigger
        plain = scores["turbo" if trigger else "4o"]
        delivered = scores[guarded["selected"][str(row["id"])]]
        plain_held = all(plain["held"])
        selected_held = all(delivered["held"])
        counts["held_tasks"] += plain_held
        counts["full_tasks"] += plain["full"]
        counts["guard_rescues_vs_unconditional"] += selected_held and not plain_held
        counts["guard_harms_vs_unconditional"] += plain_held and not selected_held
    if calls != guarded["reads"]:
        raise ValueError("counterfactual dispatch budget differs")
    return {
        **counts,
        "reads": calls,
        "guarded_vs_anchor_origin_sign_p": sign_probability(
            guarded["origin_wins"], guarded["origin_losses"]
        ),
    }


if __name__ == "__main__":
    data = {
        name: evaluate(json.loads((HERE / file).read_bytes()))
        for name, file in (
            ("groupby", "results.json"),
            ("origin-transfer", "origin-transfer.json"),
        )
    }
    print(json.dumps(data, sort_keys=True, indent=2))
