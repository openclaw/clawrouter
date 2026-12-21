"""Measure the full-solve ceiling of selecting any one submitted patch."""

import argparse
import json
from pathlib import Path

import run
from anchor_drafts import summarize
from corpus import HERE


def audit(cache):
    study = json.loads((HERE / "results.json").read_bytes())
    rows = {}
    for task, ctx in run.qualify(cache).items():
        candidates = {}
        for family, path in study["cases"][task].items():
            edits = {
                k: study["edits"].get(path[k]) for k in ("draft", "revision", "final")
            }
            parent = ctx["parent"]
            choice, current = run.starting_file(
                parent, edits["draft"], edits["revision"], task, ctx["checks"]["public"]
            )
            if choice != path["selected"]:
                raise ValueError("wrong base for final edit")
            for stage, position, base in (
                ("draft", 0, parent),
                ("revision", 2, parent),
                ("final", 3, current),
            ):
                ident = path["ids"][position]
                code = run.apply(base, edits[stage])
                digest = run.sha(code.encode()) if code is not None else None
                if ident not in candidates:
                    candidates[ident] = {
                        **summarize(task, code, ctx),
                        "source_sha256": digest,
                        "model": study["usage"][ident]["model"],
                        "stop": study["usage"][ident]["stop"],
                        "paths": [],
                    }
                if candidates[ident]["source_sha256"] != digest:
                    raise ValueError("shared request resolved to different artifacts")
                candidates[ident]["paths"].append([family, stage])
        if len(candidates) != 8:
            raise ValueError(
                "expected two drafts, three revisions and three final edits"
            )
        rows[task] = {
            "has_complete_candidate": any(v["solved"] for v in candidates.values()),
            "candidates": candidates,
        }
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(json.dumps(audit(p.parse_args().cache), sort_keys=True, indent=2))
