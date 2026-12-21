"""Regrade frozen selected edits on new input types and formatting conditions."""

import argparse
import base64
import json
from pathlib import Path

import run
from corpus import HERE, callable_source, compact, read_pinned


def inputs(task):
    if task == "indent-string":
        return [
            [text, count, {"includeEmptyLines": empty, "indent": indent}]
            for text in (
                "Hello\r\n\n\u2028there",
                "\r\u2029\n  \r\nEnd",
                "  \rStart\u2028\u2029\t\n",
            )
            for count in (0, 1, 3)
            for empty in (False, True)
            for indent in ("\t", "· ")
        ]
    if task == "round-to":
        return [
            ["roundTo", sign * n, precision, {"roundingRule": rule}]
            for n, precision in [
                (298.125, 2),
                (97350, -2),
                (396712321.995, 2),
                (0.0075, 3),
            ]
            for sign in (1, -1)
            for rule in (
                "up",
                "down",
                "towardZero",
                "awayFromZero",
                "toNearestOrEven",
                "toNearestOrAwayFromZero",
            )
        ]
    if task == "parse-ms":
        return [
            [str(sign * (magnitude + offset))]
            for magnitude in (86_400_000, 2**53, 10**23, 10**60)
            for offset in (-1, 1, 12345)
            for sign in (1, -1)
        ]
    raise ValueError("unknown task")


def module(task, source):
    if task != "parse-ms" or source is None:
        return callable_source(task, source)
    url = "data:text/javascript;base64," + base64.b64encode(source.encode()).decode()
    return f"""import parse from "{url}";
export default n => Object.fromEntries(Object.entries(parse(BigInt(n))).map(
  ([unit, value]) => [unit, [typeof value, String(value)]]));"""


def resolve_edit(study, row, stage):
    ident = row[stage]
    if ident is None:
        return None
    obj = study["edits"][ident]
    if run.sha(run.encode(obj).encode()) != ident:
        raise ValueError("edit mismatch")
    return obj


def scored(task, source, check):
    return compact(run.grade(module(task, source), check))


def supplemental_check(cache, item, ctx):
    task = item["id"]
    probes = inputs(task)
    primary = {run.encode(x) for g in ctx["checks"].values() for x in g["inputs"]}
    extra = set(map(run.encode, probes))
    if extra & primary or len(probes) != len(extra):
        raise ValueError("supplemental inputs overlap")
    reference = run.execute(
        module(task, read_pinned(cache, item, "fixed")), probes, "esm"
    )
    if reference is None or any(
        set(x) != {"value"} or x["value"] is None for x in reference
    ):
        raise ValueError("reference failed")
    return {"inputs": probes, "expected": reference, "format": "esm"}


def audit(cache, study):
    ctxs = run.qualify(cache)
    entries = json.loads((HERE / "sources.json").read_bytes())
    out = {}
    for item in entries:
        task = item["id"]
        ctx = ctxs[task]
        check = supplemental_check(cache, item, ctx)

        paths = {}
        for policy, row in study["cases"][task].items():
            origin, current = run.starting_file(
                ctx["parent"],
                resolve_edit(study, row, "draft"),
                resolve_edit(study, row, "revision"),
                task,
                ctx["checks"]["public"],
            )
            if origin != row["selected"]:
                raise ValueError("incorrect initial artifact")
            final = run.apply(current, resolve_edit(study, row, "final"))
            accepted = run.guard(task, current, final, ctx["checks"])
            paths[policy] = {
                "raw": scored(task, final, check),
                "guarded": scored(task, final if accepted else current, check),
            }
        out[task] = {"parent": scored(task, ctx["parent"], check), "paths": paths}
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(
        json.dumps(
            audit(
                p.parse_args().cache, json.loads((HERE / "results.json").read_bytes())
            ),
            indent=2,
            sort_keys=True,
        )
    )
