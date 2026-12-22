"""Grade the two revised compilers on the frozen panels without giving any case to an editor."""

import argparse
import json
from pathlib import Path

import jmespath

from aws_examples import aws_tasks
from compiler_draws import transfer
from compiler_edit import proposals
from compiler_library import emit_filters
from corpus import frozen, manifest
from grade import HERE, execute, passes
from resolve_edits import resolve


def grades(cache, resolved=False):
    if resolved:
        report, edits = resolve(cache)
        path = HERE / "compiler-resolved.json"
        parent, seal = report["parentRequest"], report["editSeal"]
    else:
        report, edits = proposals(cache)
        path = HERE / "compiler-edits.json"
        parent, seal = report["parent"]["request"], report["seal"]
    if report != json.loads(path.read_bytes()):
        raise ValueError("recorded edits changed")
    rows = []
    for label, tasks, filename in [
        ("original", frozen(cache), "panel.json"),
        ("transfer", transfer(cache), "compiler-panel.json"),
        ("aws", aws_tasks(cache), "compiler-aws-panel.json"),
    ]:
        if manifest(tasks) != json.loads((HERE / filename).read_bytes()):
            raise ValueError("frozen queries changed")
        compiled = emit_filters(
            list(edits.values()),
            [jmespath.compile(t["expression"]).parsed for t in tasks],
        )
        for start in range(0, len(tasks), 8):
            batch, targets = [], []
            for i, t in enumerate(tasks[start : start + 8], start=start):
                row = {"panel": label, "id": t["id"], "scores": {}}
                for name, programs in zip(edits, compiled, strict=True):
                    code = programs[i]
                    batch.append((code, t["public"] + t["held"]))
                    targets.append((row, name, code is not None, len(t["public"])))
                rows.append(row)
            for (row, name, available, cut), (_, cases), out in zip(
                targets, batch, execute(cache, batch), strict=True
            ):
                bit = [passes(o, c) for o, c in zip(out, cases, strict=True)]
                row["scores"][name] = {
                    "available": available,
                    "public": bit[:cut],
                    "held": bit[cut:],
                }
    return {
        "parent": parent,
        "editSeal": seal,
        "rows": rows,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--resolved", action="store_true")
    args = p.parse_args()
    print(
        json.dumps(
            grades(args.cache, args.resolved), separators=(",", ":"), sort_keys=True
        )
    )
