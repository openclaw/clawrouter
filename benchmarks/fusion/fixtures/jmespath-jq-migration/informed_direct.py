"""Measure a per-query writer that sees the same semantics as the reusable compiler."""

import argparse
import json
from pathlib import Path

import jmespath

from compiler_draws import BRIEF, transfer
from corpus import manifest
from draws import capture, messages, program, request, stamp, wire
from format_sensitivity import span
from grade import HERE, execute, passes

INSTRUCTIONS = """Translate one JMESPath expression to a complete jq 1.8 filter for a JSON pipeline. Return exactly one equivalent JSON value per input. Reply with only the jq filter. You may define jq helpers. The AST vocabulary and language semantics follow."""


def requests(cache):
    tasks = transfer(cache)
    if manifest(tasks) != json.loads((HERE / "compiler-panel.json").read_bytes()):
        raise ValueError("transfer cases differ")
    semantics = BRIEF.split("\n\n", maxsplit=1)[1].split(
        " Do not inspect any external files", maxsplit=1
    )[0]
    jobs = {}
    for task in tasks:
        tree = wire(jmespath.compile(task["expression"]).parsed)
        msg = "\n\n".join(
            [
                INSTRUCTIONS,
                semantics,
                messages(task)[1]["content"],
                "Parsed AST:\n" + tree,
            ]
        )
        req = request("qwen", 37, [{"role": "user", "content": msg}])
        req["options"].update(num_ctx=12288, num_predict=4096)
        jobs[task["id"]] = req
    return tasks, jobs


def grade(cache, mode):
    tasks, jobs = requests(cache)
    seal, draws = capture(cache, "compiler-informed", jobs, mode, timeout_seconds=900)
    rows = []
    for start in range(0, len(tasks), 8):
        batch, targets = [], []
        for t in tasks[start : start + 8]:
            rid, receipt = draws[t["id"]]
            row = {"id": t["id"], **stamp(rid, receipt), "scores": {}}
            raw = program(receipt)
            for name, code in [("raw", raw), ("span", span(raw))]:
                if name == "span" and code is None:
                    continue
                batch.append((code, t["public"] + t["held"]))
                targets.append((row, name, code is not None, len(t["public"])))
            rows.append(row)
        for (row, name, available, cut), (_, cases), out in zip(
            targets, batch, execute(cache, batch), strict=True
        ):
            check = [passes(o, c) for o, c in zip(out, cases, strict=True)]
            row["scores"][name] = {
                "available": available,
                "public": check[:cut],
                "held": check[cut:],
            }
    return {"seal": seal, "rows": rows}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--acquire", action="store_true")
    a = p.parse_args()
    print(
        json.dumps(
            grade(a.cache, "acquire" if a.acquire else "replay"),
            sort_keys=True,
            separators=(",", ":"),
        )
    )
