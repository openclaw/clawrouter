"""Acquire or replay the preselected large-model SDK transfer controls."""

import argparse
import json
from pathlib import Path

from draws import capture
from informed_direct import informed_request
from sdk_panel import frozen


def controls(cache, rows, mode):
    jobs = {r["id"]: informed_request(r) for r in rows if r["control"]}
    return capture(cache, "sdk-transfer-v1", jobs, mode, timeout_seconds=900)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("sdk", type=Path)
    p.add_argument("--acquire", action="store_true")
    a = p.parse_args()
    seal, records = controls(
        a.cache, frozen(a.sdk), "acquire" if a.acquire else "replay"
    )
    print(json.dumps({"seal": seal, "calls": len(records)}))
