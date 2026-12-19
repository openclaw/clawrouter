"""Replay the two model-authored isort repair stages and emit their incremental edits."""

import argparse
import hashlib
import json
from pathlib import Path

from replay import load_json, verified_patch
from transfer import adaptation_results


MODULE = "isort/comments.py"
STAGES = {
    "configured": ("parentPlain", "parentTrace", "borrowedPlain", "borrowedTrace"),
    "roundtrip": ("parentTrace", "borrowedPlain", "borrowedTrace"),
}


def replay(data, pool, transfer):
    arms = data["arms"]
    if set(arms) != {f"{stage}-{name}" for stage, names in STAGES.items() for name in names}:
        raise ValueError("incomplete writer comparison")
    helpers = data["helpers"]
    if set(helpers) != {arm["after"] for arm in arms.values()}:
        raise ValueError("unbound graded helper")
    gates = data["public_gate"]
    seal = data["gate_seal"]
    encoded = json.dumps(gates, sort_keys=True, indent=2).encode()
    if hashlib.sha256(encoded).hexdigest() != seal["sha256"] or set(gates) != set(STAGES["roundtrip"]):
        raise ValueError("public gate differs from its sealed inventory")
    if (seal["primary"] != "borrowedTrace" or data["primary"] != "roundtrip-borrowedTrace"
            or seal["promoted"] != gates[seal["primary"]]["accepted"]):
        raise ValueError("primary decision differs from the seal")
    summaries = {}
    for stage, names in STAGES.items():
        for name in names:
            key = f"{stage}-{name}"
            arm = arms[key]
            source = "pristine"
            if name.startswith("borrowed"):
                source = "astraB" if stage == "configured" else "configured-borrowedTrace"
            starts = {
                "pristine": transfer["original_helper_sha256"],
                "astraB": transfer["authors"]["astraB"]["sha256"],
                "configured-borrowedTrace": arms["configured-borrowedTrace"]["after"],
            }
            if arm["start"] != source or arm["before"] != starts[source]:
                raise ValueError(f"wrong donor for {key}")
            result = helpers[arm["after"]]
            if set(result) != set(pool["module_order"]):
                raise ValueError(f"incomplete transfer matrix for {key}")
            if stage == "roundtrip":
                gate = gates[name]
                if (gate["sha256"] != arm["after"] or gate["accepted"] != all(
                    gate[k] for k in ("applied", "boundaries", "idempotent", "ordinary")
                )):
                    raise ValueError(f"gate refers to a different decision for {key}")
            primary = result["O0"]
            summaries[key] = {
                **adaptation_results({"results": result}, transfer, pool),
                "public_gate": gates[name]["accepted"] if stage == "roundtrip" else None,
                "prefix_failures_on_O0": primary["prefix_failed"],
                "caller_failures_on_O0": primary["new_failed"],
                "tariff_micros": arm["tariff_micros"],
            }
    return summaries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    data = load_json("writers.json")
    parser.add_argument("--patch", choices=sorted(data["arms"]))
    parser.add_argument("--source", type=Path, help="checkout containing the arm's exact input helper")
    args = parser.parse_args()
    summary = replay(data, load_json("pool.json"), load_json("transfer.json"))
    if args.patch or args.source:
        if not args.patch or not args.source:
            parser.error("--patch and --source must be supplied together")
        arm = data["arms"][args.patch]
        revision = {"before": {MODULE: arm["before"]}, "after": {MODULE: arm["after"]}, "edits": arm["edits"]}
        print(verified_patch(revision, args.source), end="")
    else:
        print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
