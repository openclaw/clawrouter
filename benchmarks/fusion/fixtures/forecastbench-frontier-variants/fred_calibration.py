"""Compare a calibrated two-frontier probability pool with equally calibrated singletons."""

import argparse
import json
from pathlib import Path
from statistics import mean

from base_rates import DEC, MEDIUM, NOV_FILE, RELEASES, rates
from replay import ARCHIVE, CAL_FILE, DAY, HELD_DAY, load_cohort, pinned

ARMS = ("gpt", "claude", "mean")


def forecasts(row):
    _, _, _, p = row
    gpt, claude = p["gpt", 3], p["claude", 3]
    return {"gpt": gpt, "claude": claude, "mean": (gpt + claude) / 2}


def shrink(p, rate, weight):
    return rate + weight / 20 * (p - rate)


def fit_weights(rows, rate):
    if not rows:
        raise ValueError("no calibration forecasts")
    weights = {}
    for arm in ARMS:
        losses = [
            mean((shrink(forecasts(r)[arm], rate, w) - r[2]) ** 2 for r in rows)
            for w in range(21)
        ]
        weights[arm] = next(
            w for w, loss in enumerate(losses) if loss <= min(losses) + 1e-12
        )
    return weights


def scores(rows, weights, rate):
    if not rows:
        return {"items": 0}
    losses = []
    spread = []
    for r in rows:
        p = forecasts(r)
        estimates = {
            **p,
            "rate": rate,
            **{f"cal_{arm}": shrink(p[arm], rate, weights[arm]) for arm in ARMS},
        }
        losses.append({a: (value - r[2]) ** 2 for a, value in estimates.items()})
        spread.append((p["gpt"] - p["claude"]) ** 2 / 4)
    brier = {a: mean(item[a] for item in losses) for a in losses[0]}
    paired = {}
    for arm in ("cal_gpt", "cal_claude", "rate"):
        deltas = [item[arm] - item["cal_mean"] for item in losses]
        paired[arm] = {
            "improvement": mean(deltas),
            "wins": sum(d > 1e-12 for d in deltas),
            "losses": sum(d < -1e-12 for d in deltas),
            "ties": sum(abs(d) <= 1e-12 for d in deltas),
        }
    return {
        "items": len(rows),
        "positive": sum(r[2] for r in rows),
        "brier": brier,
        "mean_squared_spread_over_four": mean(spread),
        "calibrated_mean_vs": paired,
        "logical_model_forecasts": {
            "rate": 0,
            **{a: len(rows) * (1 + (a == "mean")) for a in ARMS},
            **{
                f"cal_{a}": len(rows) * (1 + (a == "mean")) * (weights[a] > 0)
                for a in ARMS
            },
        },
    }


def evaluate(october, november, held):
    if not october or not held:
        raise ValueError("missing history or holdout")
    first = rates(october)["all"]
    rate = rates(october + november)["all"]
    weights = fit_weights(november, first)
    seen = {row[0][0] for row in october + november}
    return {
        "october_rate": first,
        "updated_rate": rate,
        "model_weight_twentieths": weights,
        "november_calibration": scores(november, weights, first),
        "december": scores(held, weights, rate),
        "december_new_series": scores(
            [r for r in held if r[0][0] not in seen], weights, rate
        ),
    }


def replay(cache):
    archive = pinned(cache, ARCHIVE, False)
    periods, counts, labels = [], {}, None
    for day, snapshot in ((DAY, CAL_FILE), (HELD_DAY, NOV_FILE), (DEC, None)):
        items, rows, dropped, models = load_cohort(
            cache,
            archive,
            day,
            [7],
            False,
            variants=MEDIUM,
            files=RELEASES,
            source="fred",
            snapshot=snapshot,
        )
        if labels is not None and models != labels:
            raise ValueError("model configurations changed across origins")
        labels = models
        periods.append(rows)
        counts[day] = {
            "questions": len(items),
            "scored": len(rows),
            "dropped": {reason: n for (_, reason), n in dropped.items()},
        }
    return {"systems": labels, "origins": counts, **evaluate(*periods)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(replay(parser.parse_args().cache), indent=2, sort_keys=True))
