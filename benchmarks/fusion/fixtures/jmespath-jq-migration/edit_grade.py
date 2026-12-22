"""Grade the two revised compilers on the frozen panels without giving any case to an editor."""

import json
import sys
from pathlib import Path

import jmespath

from aws_examples import aws_tasks
from compiler_draws import transfer
from compiler_edit import proposals
from compiler_library import emit_filters
from corpus import frozen, manifest
from grade import HERE, execute, passes


def grades(cache):
    report, edits = proposals(cache)
    if report != json.loads((HERE / "compiler-edits.json").read_bytes()):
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
        "parent": report["parent"]["request"],
        "editSeal": report["seal"],
        "rows": rows,
    }


if __name__ == "__main__":
    print(json.dumps(grades(Path(sys.argv[1])), separators=(",", ":"), sort_keys=True))
