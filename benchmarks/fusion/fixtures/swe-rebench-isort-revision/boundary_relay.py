"""Replay the edit-location comparison on the qualified Opus and Astra composition."""

import argparse
import hashlib
import json
from pathlib import Path

from replay import load_json, verified_patch


def summarize(data):
    gates = data["decisions"]
    if hashlib.sha256(json.dumps(gates, sort_keys=True, indent=2).encode()).hexdigest() != data["gate_sha256"]:
        raise ValueError("decision records differ from the original gate")
    arms = data["arms"]
    if set(arms) != {"baseline", "helperTrace", "boundaryPlain", "boundaryTrace"} or set(gates) != set(arms):
        raise ValueError("incomplete comparison")
    result = {}
    original = data["outcomes"]["baseline"]["extra"]["ordinary"]["output"]
    for name, arm in arms.items():
        gate = gates[name]
        if arm["before"] != gates["baseline"]["after"] or arm["before"] != gate["before"] or arm["after"] != gate["after"]:
            raise ValueError(f"wrong starting or resulting source for {name}")
        accepted = bool(arm["edits"]) and all(all(row.values()) for row in gate["checks"].values())
        if accepted != gate["accepted"] or bool(arm["edits"]) != gate["applied"]:
            raise ValueError(f"wrong gate for {name}")
        row = data["outcomes"][name]
        if set(row["extra"]) != {"reversed", "tabs", "ordinary", "scoped"} or len(row["mypy"]) != 7:
            raise ValueError(f"incomplete caller grades for {name}")
        ordinary_unchanged = row["extra"]["ordinary"]["output"] == original
        extra_passes = sum(
            all(outcome[key] for key in ("stable", "imports", "notes", "diagnostics", "configured"))
            and (case != "ordinary" or ordinary_unchanged)
            for case, outcome in row["extra"].items()
        )
        result[name] = {
            "accepted": accepted, "mypy_callers": sum(not errors for errors in row["mypy"].values()),
            "extra_callers": extra_passes, "registered_failures": row["registered_failed"],
            "broader_failures": row["broader_failed"], "prefix_failures": row["prefix_failed"],
            "ordinary_failures": row["ordinary_failed"], "tariff_micros": arm["tariff_micros"],
        }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    data = load_json("boundary-relay.json")
    parser.add_argument("--patch", choices=tuple(data["arms"]))
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    result = summarize(data)
    if args.patch or args.source:
        if not args.patch or not args.source:
            parser.error("--patch and --source must be supplied together")
        print(verified_patch(data["arms"][args.patch], args.source), end="")
    else:
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
