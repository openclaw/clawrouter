"""Regrade only publicly deliverable filters against independent source-derived documents."""

import argparse
import json
from pathlib import Path

import jmespath

from aws_examples import aws_tasks
from compiler_draws import transfer
from compiler_edit import apply_edits
from compiler_library import emit_filters
from corpus import encode, frozen
from delivery_probes import probes
from draws import capture, program
from format_sensitivity import span
from grade import HERE, execute, passes
from informed_direct import requests
from resolve_edits import apply_resolved


def read(path, name):
    return json.loads((path / name).read_bytes())


def grade(cache, baseline):
    base = read(baseline, "compiler-grades.json")
    library = read(baseline, "compiler-library.json")
    strict = read(HERE, "compiler-edits.json")
    resolved = read(HERE, "compiler-resolved.json")
    edited = read(HERE, "edit-grades.json")
    revised = read(HERE, "resolved-grades.json")
    informed = read(baseline, "compiler-informed.json")
    _, jobs = requests(cache)
    seal, controls = capture(
        cache, "compiler-informed", jobs, "replay", timeout_seconds=900
    )
    if seal != informed["seal"]:
        raise ValueError("informed receipts differ")
    control_grades = {r["id"]: r for r in informed["rows"]}
    tasks = frozen(cache) + transfer(cache) + aws_tasks(cache)
    sources = {
        name: library[name]["source"] for name in ("qwen", "repeat", "recovered")
    }
    parent = sources["qwen"]
    for name in ("qwen", "llama"):
        s = strict["edits"][name]
        if s["accepted"]:
            sources[name + "-edit"] = apply_edits(parent, s["replacements"])
        p = apply_resolved(parent, resolved["variants"][name])
        if p is not None:
            sources[name + "-resolved"] = p
    trees = [jmespath.compile(t["expression"]) for t in tasks]
    compilers = emit_filters(list(sources.values()), [t.parsed for t in trees])
    generated = dict(zip(sources, compilers, strict=True))
    result = []
    jobs = []
    labels = []
    for i, (t, tree, b, e, r) in enumerate(
        zip(tasks, trees, base["rows"], edited["rows"], revised["rows"], strict=True)
    ):
        ident = t["id"]
        if not ident == b["id"] == e["id"] == r["id"]:
            raise ValueError("query alignment changed")
        fresh = probes(tree, t["public"][0]["input"])
        if {encode(c["input"]) for c in fresh} & {
            encode(c["input"]) for c in t["public"] + t["held"]
        }:
            raise ValueError("supplemental probe overlaps an evaluation document")
        filters = {n: col[i] for n, col in generated.items()}
        checks = {
            **b["scores"],
            **{k + "-edit": v for k, v in e["scores"].items()},
            **{k + "-resolved": v for k, v in r["scores"].items()},
        }
        if ident in controls:
            rid, record = controls[ident]
            g = control_grades[ident]
            if rid != g["request"]:
                raise ValueError("wrong direct draw")
            raw = program(record)
            filters["direct-raw"] = raw
            filters["direct-span"] = span(raw)
            checks.update({"direct-" + k: v for k, v in g["scores"].items()})
        row = {"id": ident, "fresh": len(fresh), "checks": {}}
        result.append(row)
        for name, code in filters.items():
            if code is None or not all(checks[name]["public"]):
                continue
            jobs.append((code, fresh))
            labels.append((row, name))
    for i in range(0, len(jobs), 24):
        part = jobs[i : i + 24]
        for (row, name), (_, cases), outputs in zip(
            labels[i : i + 24], part, execute(cache, part), strict=True
        ):
            row["checks"][name] = [
                passes(o, c) for o, c in zip(outputs, cases, strict=True)
            ]
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--baseline", type=Path, default=HERE)
    a = p.parse_args()
    print(json.dumps(grade(a.cache, a.baseline), separators=(",", ":"), sort_keys=True))
