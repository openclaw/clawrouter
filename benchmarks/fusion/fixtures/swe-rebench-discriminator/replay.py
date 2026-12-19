"""Score sealed revisions on native caller observations and registered tests separately."""

import argparse
import json
from pathlib import Path

from cases import CASES, EXPLORATORY, HELD, WITNESS, matched_types

HERE = Path(__file__).resolve().parent
NAMES = frozenset(case for case, *_ in CASES)
STAGES = {
    "handoff": ("O0", ("directA", "directB", "evidence", "mixed", "same"), ("original", "keep-string", WITNESS)),
    "retrieval": ("handoff/directA", ("limited", "expandedA", "expandedB", "mixed"),
                  ("original", "keep-string", WITNESS, "integer-in-allOf-subschema")),
}


def choices(observations):
    decisions = {}
    for stage, (anchor, arms, gate) in STAGES.items():
        candidates = {}
        for arm in arms:
            name = f"{stage}/{arm}"
            passed = observations[name]
            if len(set(passed)) != len(passed) or not set(passed) <= NAMES:
                raise ValueError(f"invalid case list for {name}")
            candidates[arm] = name if set(gate) <= set(passed) else anchor
        retry = ("directA", "directB") if stage == "handoff" else ("expandedA", "expandedB")
        candidates["twoDraws"] = next((candidates[a] for a in retry if candidates[a] != anchor), anchor)
        decisions[stage] = candidates
    return decisions


def score(observations, grades, matched, registered, audit):
    if observations.keys() != grades.keys() or grades.keys() != matched.keys():
        raise ValueError("caller, matched and registered observations cover different patches")
    type_cases = {case for case, _, _ in matched_types()}
    unambiguous = set(audit["caller"]["unambiguous"])
    overlapping = set(audit["caller"]["overlapping"])
    if (unambiguous | overlapping != NAMES or unambiguous & overlapping or
            set(audit["matched"]["unambiguous"]) != type_cases or audit["matched"]["overlapping"]):
        raise ValueError("invalid schema audit coverage")
    styles = {case.split("/")[0] for case in type_cases}
    target_ids, controls_ids = set(registered["target"]), set(registered["preservation"])
    if (len(target_ids), len(controls_ids)) != (4, 309) or target_ids & controls_ids:
        raise ValueError("invalid registered node IDs")
    results = {}
    for name, cases in observations.items():
        passed = set(cases)
        if not passed <= NAMES or len(passed) != len(cases):
            raise ValueError(f"invalid case list for {name}")
        row = grades[name]
        targets, controls = row["targets"], row["preservation"]
        failed = set(row["failed"])
        if (len(failed) != len(row["failed"]) or not failed <= target_ids | controls_ids or
                targets != len(target_ids - failed) or controls != len(controls_ids - failed)):
            raise ValueError(f"incomplete registered grade for {name}")
        typed = set(matched[name])
        if not typed <= type_cases or len(typed) != len(matched[name]):
            raise ValueError(f"invalid matched cases for {name}")
        results[name] = {
            "caller": len(passed),
            "held": len(passed & HELD),
            "unambiguousCaller": len(passed & unambiguous),
            "unambiguousHeld": len(passed & unambiguous & HELD),
            "exploratory": len(passed & EXPLORATORY),
            "matchedPairs": sum({style + "/integer", style + "/string"} <= typed for style in styles),
            "target": targets,
            "preservation": controls,
            "partialMappingGeneratorExit": row["partialMappingGeneratorExit"],
            "officialSolved": targets == 4 and controls == 309,
        }
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--choices", action="store_true", help="return the public gate without reading grades")
    args = parser.parse_args()
    observations = json.loads((HERE / "observations.json").read_bytes())
    decisions = choices(observations)
    if args.choices:
        print(json.dumps(decisions, indent=2))
    else:
        grades = json.loads((HERE / "grades.json").read_bytes())
        matched = json.loads((HERE / "matched.json").read_bytes())
        registered = json.loads((HERE / "registered.json").read_bytes())
        pairs = json.loads((HERE / "compositions.json").read_bytes())
        audit = json.loads((HERE / "schema-audit.json").read_bytes())
        print(json.dumps({"choices": decisions, "scores": score(observations, grades, matched, registered, audit),
                          "compositions": pairs}, indent=2))
