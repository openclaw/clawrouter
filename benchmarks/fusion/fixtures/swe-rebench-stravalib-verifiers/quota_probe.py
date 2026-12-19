"""Exercise the real Stravalib header handler with deterministic clocks and recorded sleeps."""
import argparse
import itertools
import json
import logging
import math
import sys
from pathlib import Path
from unittest.mock import patch

PRIORITIES = ("low", "medium", "high")
SHORT_USED = (0, 50, 99, 100)
DAY_USED = (100, 499, 500, 501, 999, 1000)
CLOCKS = {"near_midnight": (60, 60), "one_quarter": (60, 960),
          "morning": (60, 43260), "quarter_start": (900, 44100)}
METHODS = ("GET", "POST")
BASE3 = (("low", 99, 100, "near_midnight"), ("medium", 50, 499, "morning"),
         ("high", 100, 1000, "morning"))
BASE6 = (*BASE3, ("low", 0, 999, "morning"), ("medium", 0, 500, "one_quarter"),
         ("high", 50, 501, "quarter_start"))


def cases():
    return itertools.product(PRIORITIES, SHORT_USED, DAY_USED, CLOCKS)


def case_id(case):
    return "/".join(str(x) for x in case)


def expected(case):
    priority, short, day, clock = case
    short_seconds, day_seconds = CLOCKS[clock]
    if day == 1000:
        return day_seconds
    if short == 100:
        return short_seconds
    if priority == "high":
        return 0.0
    short_pace = short_seconds / (100 - short)
    if priority == "medium" and day < 500:
        return short_pace
    return max(short_pace, day_seconds / (1000 - day))


def measure(limiter, case, method):
    priority, short, day, clock = case
    # Both header sets are present on GET, with different generic values.
    headers = {"X-RateLimit-Usage": f"{short},{day}", "X-RateLimit-Limit": "100,1000"}
    if method == "GET":
        headers.update({"X-ReadRateLimit-Usage": headers["X-RateLimit-Usage"],
                        "X-ReadRateLimit-Limit": "100,1000", "X-RateLimit-Usage": "0,100"})
    delays = []
    short_seconds, day_seconds = CLOCKS[clock]
    with (patch.object(limiter, "get_seconds_until_next_quarter", return_value=short_seconds),
          patch.object(limiter, "get_seconds_until_next_day", return_value=day_seconds),
          patch.object(limiter.time, "sleep", side_effect=delays.append)):
        limiter.SleepingRateLimitRule(priority)(headers, method)
    if len(delays) != 1 or type(delays[0]) not in (int, float) or not math.isfinite(delays[0]):
        raise ValueError("expected one finite cooldown")
    return delays[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--gate", action="store_true")
    args = parser.parse_args()
    root = args.checkout.resolve() / "src"
    sys.path.insert(0, str(root))
    from stravalib.util import limiter
    if Path(limiter.__file__).resolve() != root / "stravalib/util/limiter.py":
        raise RuntimeError("unexpected Stravalib import")
    logging.disable(logging.WARNING)
    selected = [BASE3[0], ("high", 50, 100, "near_midnight")] if args.gate else cases()
    out = {case_id(case): {method: measure(limiter, case, method) for method in METHODS}
           for case in selected}
    print(json.dumps(out, sort_keys=True, allow_nan=False))


if __name__ == "__main__":
    main()
