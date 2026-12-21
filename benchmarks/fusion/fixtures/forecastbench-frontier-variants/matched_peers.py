"""Compare low-effort peers from the same and another frontier family at two forecast origins."""

import argparse
import json
from pathlib import Path
from statistics import mean

from base_rates import DEC, NOV_FILE, RELEASES
from replay import ARCHIVE, CAL_FILE, DAY, EFFORT, HELD_DAY, load_cohort, pinned

FAMILIES = ("claude", "gpt")
VARIANTS = {f: (EFFORT[f]["medium"], EFFORT[f]["low"]) for f in FAMILIES}


def predictions(row, family):
    p = row[3]
    peer = next(f for f in FAMILIES if f != family)
    return {
        "anchor": p[family, EFFORT[family]["medium"]],
        "same": p[family, EFFORT[family]["low"]],
        "cross": p[peer, EFFORT[peer]["low"]],
    }


def loss(row, family, arm, weight):
    values = predictions(row, family)
    p = values["anchor"] + weight / 20 * (values[arm] - values["anchor"])
    return (p - row[2]) ** 2


def fit(history, family, arm):
    if not history:
        raise ValueError("empty peer calibration cohort")
    losses = [mean(loss(r, family, arm, w) for r in history) for w in range(11)]
    return next(w for w, l in enumerate(losses) if l <= min(losses) + 1e-12)


def forward(history, held, family):
    weights = {arm: fit(history, family, arm) for arm in ("same", "cross")}
    choices = {
        "anchor": ("anchor", 0),
        **{f"low_{a}": (a, 20) for a in weights},
        **{f"equal_{a}": (a, 10) for a in weights},
        **{f"fit_{a}": (a, w) for a, w in weights.items()},
    }
    items = []
    for r in held:
        values = {n: loss(r, family, arm, w) for n, (arm, w) in choices.items()}
        calls = {n: 1 + (0 < w < 20) for n, (_, w) in choices.items()}
        items.append((values, calls))
    return weights, items


def summarize(items):
    if not items:
        raise ValueError("empty peer scoring cohort")
    paired = {}
    for arm, control in (
        ("fit_cross", "anchor"),
        ("fit_cross", "fit_same"),
        ("fit_same", "anchor"),
        ("equal_cross", "equal_same"),
    ):
        ds = [losses[control] - losses[arm] for losses, _ in items]
        paired[f"{arm}_vs_{control}"] = {
            "improvement": mean(ds),
            "wins": sum(d > 1e-12 for d in ds),
            "losses": sum(d < -1e-12 for d in ds),
            "ties": sum(abs(d) <= 1e-12 for d in ds),
        }
    return {
        "items": len(items),
        "brier": {
            name: mean(losses[name] for losses, _ in items) for name in items[0][0]
        },
        "logical_forecasts": {
            name: sum(calls[name] for _, calls in items) for name in items[0][1]
        },
        "paired": paired,
    }


def evaluate(periods):
    report = {}
    for f in FAMILIES:
        combined, panel = [], {}
        for train, held in ((DAY, HELD_DAY), (HELD_DAY, DEC)):
            weights, items = forward(periods[train], periods[held], f)
            panel[held] = {
                "trained_on": train,
                "peer_weight_twentieths": weights,
                **summarize(items),
            }
            combined.extend(items)
        report[f] = {**panel, "combined_forward": summarize(combined)}
    return report


def replay(cache):
    archive = pinned(cache, ARCHIVE, False)
    periods, origins, labels = {}, {}, None
    for day, snapshot in ((DAY, CAL_FILE), (HELD_DAY, NOV_FILE), (DEC, None)):
        eligible, rows, dropped, models = load_cohort(
            cache,
            archive,
            day,
            [7],
            False,
            variants=VARIANTS,
            files=RELEASES,
            source="yfinance",
            snapshot=snapshot,
        )
        if labels is not None and models != labels:
            raise ValueError("forecast configuration drift")
        labels = models
        periods[day] = rows
        origins[day] = {
            "eligible": len(eligible),
            "scored": len(rows),
            "dropped": {reason: n for (_, reason), n in dropped.items()},
        }
    return {"systems": labels, "origins": origins, "anchor_families": evaluate(periods)}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(json.dumps(replay(p.parse_args().cache), indent=2, sort_keys=True))
