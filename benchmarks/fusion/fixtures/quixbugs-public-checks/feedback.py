"""Build paired review requests using public observations and native first draws."""

import argparse
import json
from pathlib import Path

import trial
from corpus import BRIEFS, HERE, encode, execute, implementation, pinned


def requests_for(cache, blind):
    trial.validate(blind, trial.blind_requests(cache))
    qualified = json.loads((HERE / "qualification.json").read_bytes())
    requests = {}
    for task in BRIEFS:
        parent = implementation(pinned(cache, f"python_programs/{task}.py"))
        tests = [
            json.loads(line)
            for line in pinned(cache, f"json_testcases/{task}.json").splitlines()
            if line.strip()
        ]
        public = [tests[i] for i in qualified[task]["public_indices"]]
        args = [xs for xs, _ in public]
        for first in trial.FAMILIES:
            initial_id = blind["rows"][f"{task}/first/{first}"]
            code = blind["records"][initial_id]["source"]
            results = execute(task, code, args)
            observations = [
                {"args": xs, "expected": want, "actual": observed}
                for (xs, want), observed in zip(public, results, strict=True)
            ]
            if all(
                encode(r["actual"]) == encode({"value": r["expected"]})
                for r in observations
            ):
                continue
            context = {"submission": code, "public_checks": observations}
            for editor, model in trial.FAMILIES.items():
                requests[f"{task}/{first}/{editor}"] = trial.request(
                    task, parent, model, repeat=True, feedback=context
                )
    return requests


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["acquire", "replay"])
    p.add_argument("cache", type=Path)
    a = p.parse_args()
    blind = json.loads((HERE / "blind-results.json").read_bytes())
    requests = requests_for(a.cache, blind)
    result = trial.acquire(a.cache, a.mode, "quix-feedback", requests)
    trial.validate(result, requests)
    print(json.dumps(result, sort_keys=True, indent=2))
