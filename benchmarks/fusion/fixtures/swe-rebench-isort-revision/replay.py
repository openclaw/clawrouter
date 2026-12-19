"""Replay source composition and frontier revision of the isort importer."""

import argparse
import csv
import difflib
import hashlib
import itertools
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent


def load_json(name):
    return json.loads((ROOT / name).read_bytes())


def replay_pool(pool, rows):
    donors = {}
    for module in pool["modules"]:
        seen = {}
        for actor in pool["module_order"]:
            digest = pool["baselines"][actor]["modules"][module]
            seen.setdefault(digest, actor)
        donors[module] = set(seen.values())
    expected = set(itertools.product(*(donors[module] for module in pool["modules"])))
    observed = set()
    counts = [0] * 7
    visible = all_callers = solved = 0
    for row in rows:
        key = (row["parse"], row["output"], row["wrap"])
        mask = row["upstream_assertions"]
        if key in observed or len(mask) != 7 or set(mask) - set("10E"):
            raise ValueError(f"invalid composition row {key}")
        observed.add(key)
        for i, outcome in enumerate(mask):
            counts[i] += outcome == "1"
        solved += mask == "1111111"
        visible += row["original_public"] == "pass"
        all_callers += row["original_public"] == row["original_withheld"] == "pass"
    if observed != expected:
        raise ValueError("composition inventory differs from the distinct source modules")
    return {"programs": len(observed), "public": visible, "all_callers": all_callers,
            "upstream_target": solved, "individual_assertions": counts}


def verified_patch(revision, source):
    edits = revision["edits"]
    modules = revision["before"]
    if set(modules) != set(revision["after"]) or any(e["path"] not in modules for e in edits):
        raise ValueError("unknown module in edit")
    patch = []
    for name, digest in sorted(modules.items()):
        raw = (source / name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError(f"wrong starting source for {name}")
        original = raw.decode().splitlines(keepends=True)
        result = original.copy()
        previous = len(original) + 1
        for e in sorted((e for e in edits if e["path"] == name), key=lambda e: -e["start"]):
            start, end = e["start"], e["end"]
            if not 1 <= start <= end < previous:
                raise ValueError(f"overlap or out-of-bounds edit in {name}")
            replacement = e["replace"]
            if replacement and original[end - 1].endswith("\n") and not replacement.endswith("\n"):
                replacement += "\n"
            result[start - 1:end] = replacement.splitlines(keepends=True)
            previous = start
        if hashlib.sha256("".join(result).encode()).hexdigest() != revision["after"][name]:
            raise ValueError(f"resulting source mismatch in {name}")
        patch.extend(difflib.unified_diff(original, result, "a/" + name, "b/" + name))
    return "".join(patch)


def scores(row, study):
    failed = set(row["failed_nodes"])
    nodes = set(study["preservation"])
    if not failed <= nodes | {study["target"]}:
        raise ValueError("unregistered test result")
    caller = row["callers"]
    return {
        "witness": not caller["shown"],
        "heldout": sum(not failures for name, failures in caller.items() if name != "shown"),
        "target": study["target"] not in failed,
        "preservation": len(nodes - failed),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--patch", metavar="ARM")
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    pool = load_json("pool.json")
    study = load_json("revisions.json")
    if args.patch or args.source:
        if not args.patch or not args.source:
            parser.error("--patch and --source must be supplied together")
        print(verified_patch(study["arms"][args.patch], args.source), end="")
        return
    with (ROOT / "combinations.csv").open(newline="") as src:
        print(json.dumps(replay_pool(pool, csv.DictReader(src))))
    for name, row in study["arms"].items():
        print(name, row["disposition"], json.dumps(scores(row, pool)))


if __name__ == "__main__":
    main()
