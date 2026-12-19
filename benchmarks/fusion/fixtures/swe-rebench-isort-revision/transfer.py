"""Replay a local repair to a shared helper on an unchanged source or an archived draft."""

import argparse
from collections import Counter
import json
from pathlib import Path

from replay import load_json, verified_patch


def replay(data, pool):
    authors = data["authors"]
    entries = data["entries"]
    programs = data["programs"]
    baselines = pool["baselines"]
    if set(entries) != set(pool["module_order"]) or any(set(row) != set(authors) for row in entries.values()):
        raise ValueError("incomplete donor matrix")
    if set(programs) != {key for row in entries.values() for key in row.values()}:
        raise ValueError("unbound source program")
    results = {}
    for author, info in authors.items():
        alone = programs[entries["parent"][author]]
        recovered = []
        preserved = []
        selected = []
        totals = Counter()
        for actor in pool["module_order"]:
            if actor == "parent":
                continue
            row = programs[entries[actor][author]]
            failures = set(row["failed_nodes"])
            base_failures = set(baselines[actor]["failed_nodes"])
            base = data["originals"][actor]
            gate = not info["failed_helper_controls"] and not any(
                name.startswith("shown/") for name in row["new_failed"]
            )
            if gate:
                selected.append(actor)
            if not failures and base_failures and alone["failed_nodes"]:
                recovered.append(actor)
            if (failures <= base_failures
                    and set(row["new_failed"]) <= set(base["new_failed"])
                    and set(row["old_failed"]) <= set(base["old_failed"])):
                preserved.append(actor)
            totals["upstream_solves"] += not failures
            totals["all_new_callers"] += not row["new_failed"]
        results[author] = {
            "standalone_solve": not alone["failed_nodes"],
            "joint_solves": recovered,
            "preserved_source_checks": preserved,
            "accepted_by_shown_case_and_helper_controls": selected,
            **totals,
        }
    return results


def adaptation_results(adapted, data, pool):
    original = data["originals"]
    standalone = adapted["results"]["parent"]
    joint = []
    controls_lost = {}
    for actor in pool["module_order"]:
        if actor == "parent":
            continue
        result = adapted["results"][actor]
        if not result["failed_nodes"] and standalone["failed_nodes"] and pool["baselines"][actor]["failed_nodes"]:
            joint.append(actor)
        losses = {
            "registered": sorted(set(result["failed_nodes"]) - set(pool["baselines"][actor]["failed_nodes"])),
            "earlier_callers": sorted(set(result["old_failed"]) - set(original[actor]["old_failed"])),
            "new_callers": sorted(set(result["new_failed"]) - set(original[actor]["new_failed"])),
        }
        if any(losses.values()):
            controls_lost[actor] = losses
    return {"joint_solves": joint, "lost_observations": controls_lost}


def helper_patch(data, source, author, adapted=None):
    if author == "adapted":
        row = {"sha256": adapted["helper_sha256"], "edits": adapted["edits_from_pristine"]}
    else:
        row = data["authors"][author]
    name = "isort/comments.py"
    return verified_patch({
        "before": {name: data["original_helper_sha256"]},
        "after": {name: row["sha256"]},
        "edits": row["edits"],
    }, source)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--patch", choices=["astraA", "astraB", "deepseek", "adapted"])
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    data = load_json("transfer.json")
    adapted = load_json("adaptation.json")
    if args.patch or args.source:
        if not args.patch or not args.source:
            parser.error("--patch and --source must be supplied together")
        print(helper_patch(data, args.source, args.patch, adapted), end="")
        return
    pool = load_json("pool.json")
    print(json.dumps({"authors": replay(data, pool), "adapted": adaptation_results(adapted, data, pool)}, indent=2))


if __name__ == "__main__":
    main()
