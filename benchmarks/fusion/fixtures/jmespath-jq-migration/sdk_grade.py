"""Execute each distinct filter against the same bounded native inputs."""

import argparse
import json
import sys
import time
from pathlib import Path

import jmespath

from compiler_library import emit_filters
from corpus import digest, encode
from delivery_probes import probes
from draws import program, stamp
from format_sensitivity import span
from grade import HERE, execute, passes
from migrate import build_pool
from resolve_edits import apply_resolved
from sdk_direct import controls
from sdk_panel import field_path, frozen, manifest

GROUPS = ("public", "probes", "shape", "drift", "official")


def read(name):
    return json.loads((HERE / name).read_bytes())


def simple_filter(tree):
    path = field_path(tree)
    if path is None:
        return None
    return " | ".join(
        f'if type == "object" then .[{json.dumps(k)}] else null end' for k in path
    )


def library_sources():
    library, edits, resolved = (
        read(n)
        for n in (
            "compiler-library.json",
            "compiler-edits.json",
            "compiler-resolved.json",
        )
    )
    parent = library["qwen"]["source"]
    sources = {
        "parent": parent,
        "edit": apply_resolved(parent, resolved["variants"]["llama"]),
        "recovered": library["recovered"]["source"],
    }
    if list(sources.values()) != build_pool(library, edits, resolved):
        raise ValueError("frozen shipped compiler order changed")
    return sources


def library_programs(rows):
    trees = [jmespath.compile(r["expression"]).parsed for r in rows]
    sources = library_sources()
    filters = emit_filters(list(sources.values()), trees)
    return [
        {
            "lookup": simple_filter(t),
            **{label: col[i] for label, col in zip(sources, filters, strict=True)},
        }
        for i, t in enumerate(trees)
    ]


def case_groups(row):
    extras = probes(jmespath.compile(row["expression"]), row["public"][0]["input"])
    groups = [extras if group == "probes" else row[group] for group in GROUPS]
    if {encode(c["input"]) for c in extras} & {
        encode(c["input"]) for group in groups[2:] for c in group
    }:
        raise ValueError("a supplemental input occurs in held evaluation")
    return groups


def evaluate(cache, rows, programs):
    report = []
    for start in range(0, len(rows), 8):
        jobs, targets = [], []
        for row, proposed in zip(
            rows[start : start + 8], programs[start : start + 8], strict=True
        ):
            groups = case_groups(row)
            cases = [c for group in groups for c in group]
            entry = {
                "id": row["id"],
                "sizes": [len(g) for g in groups],
                "grades": dict.fromkeys(proposed),
            }
            report.append(entry)
            for code in dict.fromkeys(c for c in proposed.values() if c is not None):
                jobs.append((code, cases))
                targets.append((entry, [k for k, v in proposed.items() if v == code]))
        outcomes = execute(cache, jobs) if jobs else []
        for (entry, labels), (_, cases), out in zip(
            targets, jobs, outcomes, strict=True
        ):
            bits = "".join(
                "1" if passes(v, c) else "0" for c, v in zip(cases, out, strict=True)
            )
            offset, parts = 0, []
            for n in entry["sizes"]:
                parts.append(bits[offset : offset + n])
                offset += n
            for label in labels:
                entry["grades"][label] = parts
    return report


def grade(cache, sdk, direct):
    tasks = frozen(sdk)
    result = {"panel": digest(manifest(tasks)), "groups": GROUPS}
    if direct:
        seal, records = controls(cache, tasks, "replay")
        tasks = [r for r in tasks if r["control"]]
        result["seal"] = seal
        result["receipts"] = {i: stamp(*pair) for i, pair in records.items()}
        programs = []
        for t in tasks:
            raw = program(records[t["id"]][1])
            programs.append({"raw": raw, "span": span(raw)})
    else:
        programs = library_programs(tasks)
    result["rows"] = evaluate(cache, tasks, programs)
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("sdk", type=Path)
    p.add_argument("--direct", action="store_true")
    a = p.parse_args()
    start = time.monotonic()
    print(json.dumps(grade(a.cache, a.sdk, a.direct), separators=(",", ":")))
    print(f"elapsed wall seconds {time.monotonic() - start:.3f}", file=sys.stderr)
