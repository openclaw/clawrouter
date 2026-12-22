"""Native evaluation of three reusable compilers and two direct transfer controls."""

import argparse
import hashlib
import json
from pathlib import Path

import jmespath

from aws_examples import aws_tasks
from compiler_draws import compiler_records, jobs, transfer
from compiler_library import emit_filters, source_code
from corpus import frozen, manifest
from draws import capture, program, stamp
from format_sensitivity import span
from grade import HERE, execute, passes


def evaluate(cache, sources, controls):
    old, new = frozen(cache), transfer(cache)
    if manifest(new) != json.loads((HERE / "compiler-panel.json").read_bytes()):
        raise ValueError("transfer cases differ")
    aws = aws_tasks(cache)
    if manifest(aws) != json.loads((HERE / "compiler-aws-panel.json").read_bytes()):
        raise ValueError("external cases differ")
    cases = old + new + aws
    panels = ["original"] * len(old) + ["transfer"] * len(new) + ["aws"] * len(aws)
    labels = list(sources)
    trees = [jmespath.compile(t["expression"]).parsed for t in cases]
    rendered = emit_filters(list(sources.values()), trees)
    rows = []
    for start in range(0, len(cases), 8):
        batch, refs = [], []
        for i, t in enumerate(cases[start : start + 8], start=start):
            outputs = {k: rendered[n][i] for n, k in enumerate(labels)}
            for family in ("qwen", "llama"):
                control = controls.get((t["id"], family))
                if control:
                    direct = program(control[1])
                    outputs["direct-" + family] = direct
                    alternate = span(direct)
                    if alternate is not None:
                        outputs["span-" + family] = alternate
            row = {
                "id": t["id"],
                "panel": panels[i],
                "scores": {},
            }
            for name, code in outputs.items():
                refs.append((row, name, code is not None, len(t["public"])))
                batch.append((code, t["public"] + t["held"]))
            rows.append(row)
        for (row, name, available, cut), (_, checks), answers in zip(
            refs, batch, execute(cache, batch), strict=True
        ):
            status = [
                passes(out, case) for out, case in zip(answers, checks, strict=True)
            ]
            row["scores"][name] = {
                "available": available,
                "public": status[:cut],
                "held": status[cut:],
            }
    return rows


def check_bundle(cache):
    library = json.loads((HERE / "compiler-library.json").read_bytes())
    archived = json.loads((HERE / "compiler-grades.json").read_bytes())
    if set(library) != set(archived["compilers"]):
        raise ValueError("bundled compiler inventory differs")
    sources = {}
    for label, artifact in library.items():
        source = artifact["source"]
        digest = (
            hashlib.sha256(source.encode()).hexdigest() if source is not None else None
        )
        if (
            digest != artifact["sourceSha256"]
            or artifact["request"] != archived["compilers"][label]["request"]
        ):
            raise ValueError("bundled compiler differs from recorded artifact")
        sources[label] = source
    rows = evaluate(cache, sources, {})
    for row, old in zip(rows, archived["rows"], strict=True):
        expected = {**old, "scores": {k: old["scores"][k] for k in sources}}
        if row != expected:
            raise ValueError("bundled regrade differs on " + row["id"])
    return {
        "queries": len(rows),
        "compilerAttempts": len(sources),
        "caseVectors": sum(len(r["scores"]) for r in rows),
    }


def grades(cache):
    _, prompts = jobs(cache)
    seal, compilers = compiler_records(cache)
    controls_seal, controls = capture(cache, "reusable-controls", prompts, "replay")
    sources = {k: source_code(v[1]) for k, v in compilers.items()}
    rows = evaluate(cache, sources, controls)
    return {
        "compilerSeal": seal,
        "directSeal": controls_seal,
        "compilers": {
            k: stamp(*v)
            if v[1] is not None
            else {"request": v[0], "status": "read-timeout"}
            for k, v in compilers.items()
        },
        "controls": [
            {"id": ident, "family": m, **stamp(*v)}
            for (ident, m), v in controls.items()
        ],
        "rows": rows,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument(
        "--check-bundle",
        action="store_true",
        help="verify every bundled compiler on each case without model receipts or weights",
    )
    a = p.parse_args()
    print(
        json.dumps(
            check_bundle(a.cache) if a.check_bundle else grades(a.cache),
            separators=(",", ":"),
            sort_keys=True,
        )
    )
