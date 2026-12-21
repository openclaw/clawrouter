"""Export the published seven-day high-effort probabilities and separate binary outcomes."""
import argparse
import json
from pathlib import Path

from replay import ARCHIVE, CAL_FILE, DAY, HELD_DAY, HIGH, as_of_training, load_cohort, pinned


def inputs(cache, fetch=False):
    archive = pinned(cache, ARCHIVE, fetch)
    origins, settings = {}, {}
    for day in (DAY, HELD_DAY):
        selected, rows, dropped, labels = load_cohort(
            cache, archive, day, [7], fetch, variants={m: (v,) for m, v in HIGH.items()})
        if day == DAY:
            rows = as_of_training(rows, json.loads(pinned(cache, CAL_FILE, fetch).read_bytes()))
        if settings and labels != settings:
            raise ValueError("high-effort settings changed between origins")
        settings = labels
        origins[day] = {
            "eligible": len(selected), "dropped": {why: n for (_, why), n in dropped.items()},
            "cases": [{"stratum": category, "outcome": y == 1,
                       "forecasts": {m: p[m, v] for m, v in HIGH.items()}}
                      for _, category, y, p in rows],
        }
    return {"models": list(HIGH), "settings": settings, "origins": origins}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    print(json.dumps(inputs(args.cache, args.fetch)))
