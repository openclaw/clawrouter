"""Replay accepted initial candidates; never issue inference requests."""

import hashlib
import json
import os
from pathlib import Path


def main():
    trial = json.loads(Path(os.environ["SWARM_TRIAL"]).read_text())
    params = trial["candidate"]["params"]
    name = params["report"]
    if Path(name).name != name or not name.startswith("full-file-"):
        raise ValueError("Expected a report beside this script")
    raw = Path(__file__).with_name(name).read_bytes()
    if hashlib.sha256(raw).hexdigest() != params["sha256"]:
        raise ValueError("Report changed after campaign configuration")
    report = json.loads(raw)
    arm = params["arm"]
    if arm not in ("luna", "strong") or report["schema"] != 1:
        raise ValueError("Unsupported initial candidate")
    official = report["official"][arm]
    if not official["accepted"] or official["pass"] != official["testCount"] or official["fail"] or official["skip"]:
        raise ValueError("Candidate did not pass official checks")
    phases = [row for row in report["verification"] if row["phase"] == arm + "-initial"]
    if len(phases) != 1 or set(phases[0]["checks"]) != {"compiler", "original", "public"}:
        raise ValueError("Missing initial verification")
    for check in phases[0]["checks"].values():
        if check["exitCode"] or check["fail"] or check["skip"] or check["pass"] != check["testCount"]:
            raise ValueError("Candidate did not pass visible checks")
    cost = report["costs"][arm + "CostMicros"]
    if type(cost) is not int or cost <= 0:
        raise ValueError("Expected a settled positive cost estimate")
    Path(os.environ["SWARM_METRICS"]).write_text(json.dumps({"historical_cost_micros": cost}))
    print(json.dumps({"mode": "receipt-replay-only", "new_inference_calls": 0, "historical_cost_micros": cost}))


if __name__ == "__main__":
    main()
