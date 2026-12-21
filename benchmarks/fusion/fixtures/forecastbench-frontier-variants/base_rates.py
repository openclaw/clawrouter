"""Test the contribution of dated empirical base rates to a two-model forecast."""
import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import mean

from replay import ARCHIVE, BASE, CAL_FILE, DAY, FILES, HELD_DAY, as_of_training, load_cohort, pinned, source_names

DEC = "2026-12-06"
Q, R = source_names(DEC)
NOV_REV = "d38e4886351dce8ec8368889964e18426b21a231"
NOV_FILE = f"pre-holdout/{NOV_REV}/{HELD_DAY}_resolution_set.json"
RELEASES = {**FILES,
    Q: (f"{BASE}/{Q}", 1518646, "9d30d83102680911f112d51dab272453a6f1f3fe5676ed96785bc4e10d7187f6"),
    R: (f"{BASE}/{R}", 105706, "5dee8821ddb3ae041c4d064d171c3fb54413dbf02757b1ce95b6dfcea21e4317"),
    NOV_FILE: (f"https://raw.githubusercontent.com/forecastingresearch/forecastbench-datasets/{NOV_REV}/datasets/resolution_sets/{HELD_DAY}_resolution_set.json",
               105069, "f331c299fa557159bf08be8a1f2866dc8693a91747f686ffd5da3ea5b726fdd5"),
}
MEDIUM = {"gpt": (3,), "claude": (3,)}


def rates(history):
    yes, counts = Counter(), Counter()
    for _, category, y, _ in history:
        for group in (category, "all"):
            yes[group] += y
            counts[group] += 1
    return {group: (yes[group] + 1) / (n + 2) for group, n in counts.items()}


def examples(cases, base):
    return [(key[0], category, y, (p["gpt", 3], p["claude", 3], base.get(category, base["all"])))
            for key, category, y, p in cases]


def prediction(weights, values):
    return sum(w * p for w, p in zip(weights, values)) / 20


def fit(rows, arms):
    if not rows:
        raise ValueError("empty calibration set")
    candidates = []
    for g in range(21):
        for c in range(21 - g):
            weights = (g, c, 20 - g - c)
            if any(w and name not in arms for w, name in zip(weights, ("gpt", "claude", "rate"))):
                continue
            loss = mean((prediction(weights, p) - y) ** 2 for _, _, y, p in rows)
            candidates.append((loss, weights))
    best = min(loss for loss, _ in candidates)
    tied = [w for loss, w in candidates if loss - best <= 1e-12]
    return min(tied, key=lambda w: (int(w[0] > 0) + int(w[1] > 0), -w[0], -w[1]))


def choose_arms(calibration):
    optimal = {
        "fitAll": fit(calibration, {"gpt", "claude", "rate"}),
        "fitModels": fit(calibration, {"gpt", "claude"}),
        "gptWithRate": fit(calibration, {"gpt", "rate"}),
        "claudeWithRate": fit(calibration, {"claude", "rate"}),
    }
    def loss(name):
        return mean((prediction(optimal[name], p) - y) ** 2 for _, _, y, p in calibration)
    single = min(("gptWithRate", "claudeWithRate"), key=loss)
    return {**optimal, "selectedOneFamily": optimal[single], "gpt": (20, 0, 0), "claude": (0, 20, 0),
            "equalModelMean": (10, 10, 0), "rateOnly": (0, 0, 20)}, single


def evaluate(october, november, december):
    october_rates, updated = rates(october), rates(october + november)
    calibration = examples(november, october_rates)
    arms, single = choose_arms(calibration)
    seen = {r[0][0] for r in october + november}
    final = examples(december, updated)
    groups = {"all": final, "retail": [r for r in final if r[1] == "retail"],
              "flights": [r for r in final if r[1] == "flights"],
              "seen": [r for r in final if r[0] in seen], "unseen": [r for r in final if r[0] not in seen]}
    scores = {}
    for name, rows in groups.items():
        brier = {arm: mean((prediction(w, p) - y) ** 2 for _, _, y, p in rows) for arm, w in arms.items()} if rows else {}
        scores[name] = {"items": len(rows), "yes": sum(y for _, _, y, _ in rows), "brier": brier}
    return {"rateHistory": len(october), "calibration": len(november), "selectedOneFamily": single,
            "calibrationBrier": {m: mean((prediction(w, p) - y) ** 2 for _, _, y, p in calibration) for m, w in arms.items()},
            "weightsTwentieths": arms, "initialRates": october_rates, "updatedRates": updated, "held": scores}


def replay(cache, fetch):
    archive = pinned(cache, ARCHIVE, fetch)
    periods, counts, labels = {}, {}, {}
    for day, snapshot in ((DAY, CAL_FILE), (HELD_DAY, NOV_FILE), (DEC, None)):
        items, rows, dropped, models = load_cohort(cache, archive, day, [7], fetch, variants=MEDIUM, files=RELEASES)
        if labels and models != labels:
            raise ValueError("model configurations changed across origins")
        labels = models
        if snapshot:
            release = json.loads(pinned(cache, snapshot, fetch, RELEASES).read_bytes())
            rows = as_of_training(rows, release, day)
        counts[day] = {"eligible": len(items), "evaluated": len(rows), "dropped": {why: n for (_, why), n in dropped.items()}}
        periods[day] = rows
    return {"systems": labels, "origins": counts, **evaluate(periods[DAY], periods[HELD_DAY], periods[DEC])}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(replay(args.cache, args.fetch), indent=2, sort_keys=True))
