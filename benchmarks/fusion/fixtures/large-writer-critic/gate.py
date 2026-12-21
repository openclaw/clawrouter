"""Evaluate the submitted draft's public examples and independent behavior checks."""

import argparse
import json
from pathlib import Path

from checks import grade
from relations import check_relations, relations
from study import apply, encode, sha
from tasks import PUBLIC, hidden, read_pinned

HERE = Path(__file__).resolve().parent


def qualify_relations(cache):
    items = json.loads((HERE / "sources.json").read_bytes())
    out = {}
    for item in items:
        task = item["id"]
        baseline = {encode(x) for x in [*PUBLIC[task], *hidden(task)]}
        pairs = {encode(x) for _, a, b in relations(task) for x in (a, b)}
        if pairs & baseline:
            raise ValueError("relation shares a grading input: " + task)
        results = {
            kind: check_relations(task, read_pinned(cache, item, kind))
            for kind in ("parent", "fixed")
        }
        if (
            results["fixed"]["passed"] != results["fixed"]["total"]
            or results["parent"]["passed"] >= results["parent"]["total"]
        ):
            raise ValueError(
                "relations do not distinguish the published repair: " + task
            )
        results["distinct_inputs"] = len(pairs)
        out[task] = results
    return out


def draft_checks(cache, study):
    items = json.loads((HERE / "sources.json").read_bytes())
    parents = {item["id"]: read_pinned(cache, item, "parent") for item in items}
    expected = json.loads((HERE / "public-expectations.json").read_bytes())
    blocks = []
    for block in study["blocks"]:
        task = block["task"]
        ident = block["arms"]["draft"]["edit"]
        edits = study["edits"][ident] if ident is not None else None
        if ident is not None and sha(encode(edits).encode()) != ident:
            raise ValueError("draft edits differ")
        source = apply(parents[task], edits)
        public = grade(
            source,
            {
                "inputs": PUBLIC[task],
                "expected": expected[task],
                "format": "commonjs" if task == "ms" else "esm",
            },
        )
        ok = public["executable"] and public["passed"] == public["total"]
        # A public failure already requires the critic in both selective policies.
        extra = check_relations(task, source) if ok else None
        blocks.append(
            {
                "task": task,
                "root": block["root"],
                "edit": ident,
                "compilerPassed": public["executable"],
                "runtimePassed": ok,
                "public_passed": public["passed"],
                "relations": extra,
            }
        )
    return blocks


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--study", type=Path, default=HERE / "results.json")
    p.add_argument(
        "--qualify",
        action="store_true",
        help="verify relation inputs against the source revisions",
    )
    args = p.parse_args()
    result = (
        qualify_relations(args.cache)
        if args.qualify
        else draft_checks(args.cache, json.loads(args.study.read_bytes()))
    )
    print(json.dumps(result, indent=2, sort_keys=True))
