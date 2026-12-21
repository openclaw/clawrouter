"""Freeze the parent trace before model acquisition; keep grading material independent."""

import argparse
import ast
import hashlib
import json
from pathlib import Path

from library import (
    HERE,
    METHODS,
    PUBLIC,
    definition,
    encode,
    execute,
    observed,
    pinned,
    replace,
    runner,
    transfer,
    upstream,
)


def public_view(cache, task):
    parent = pinned(cache, task, "parent")
    cls, name = METHODS[task]
    sample = PUBLIC[task][0]
    target = definition(parent, task)
    attrs = sorted(
        {
            n.attr
            for n in ast.walk(ast.parse(target))
            if isinstance(n, ast.Attribute)
            and isinstance(n.value, ast.Name)
            and n.value.id == "self"
        }
    )
    traced = runner(parent, task) + "\n" + (HERE / "trace_runtime.py").read_text()
    traced += f"\ndef _traced(case): return trace_call({cls}.{name}, {attrs!r}, _observe, case)\n"
    raw = execute("_traced", traced, [[sample]])[0]
    if "value" not in raw or not raw["value"]["events"]:
        raise ValueError("trace unavailable")
    current = observed(parent, task, PUBLIC[task])
    if raw["value"]["outcome"] != current[0].get("value"):
        raise ValueError("instrumentation changed execution")
    return current, raw["value"]


def qualify(cache):
    out = {}
    for task in METHODS:
        current, trace = public_view(cache, task)
        fixed = pinned(cache, task, "fixed")
        parent = pinned(cache, task, "parent")
        if replace(parent, task, definition(fixed, task)) != fixed:
            raise ValueError("upstream repair exceeds the target method: " + task)
        public = observed(fixed, task, PUBLIC[task])
        if (
            current[0] == public[0]
            or current[1] != public[1]
            or any("returned" not in v.get("value", {}) for v in public)
        ):
            raise ValueError("public cases fail to qualify " + task)
        original, correct = (upstream(cache, src, task) for src in (parent, fixed))
        xs = transfer(task)
        gold = observed(fixed, task, xs)
        if (
            not all(correct.values())
            or all(original.values())
            or any("returned" not in v.get("value", {}) for v in gold)
        ):
            raise ValueError(
                f"control failed {task}: {[k for k, v in correct.items() if not v]}"
            )
        out[task] = {
            "public_expected": public,
            "public_before": current,
            "trace": trace,
            "upstream_groups": len(correct),
            "parent_failed_groups": [k for k, v in original.items() if not v],
            "transfer_cases": len(xs),
            "parent_transfer_passed": sum(
                a == b for a, b in zip(observed(parent, task, xs), gold, strict=True)
            ),
            "transfer_sha256": hashlib.sha256(encode([xs, gold]).encode()).hexdigest(),
        }
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--fetch", action="store_true")
    a = p.parse_args()
    if a.fetch:
        for name in METHODS:
            for kind in ("parent", "fixed", "test", "license"):
                pinned(a.cache, name, kind, True)
    print(json.dumps(qualify(a.cache), indent=2, sort_keys=True))
