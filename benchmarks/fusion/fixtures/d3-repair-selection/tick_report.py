"""Score the counterexample crossover, including held-back named tick exports."""

import argparse
import itertools
import json
import math
import re
import sys
from pathlib import Path

import drafts
from cases import HERE, execute_cases, grade, source
from tick_feedback import requests_for, wrapped

sys.path.insert(0, str(HERE.parent / "large-writer-critic"))
from checks import same_json


def transfer_inputs():
    values = []
    for (a, b), scale, rev, count in itertools.product(
        ((3, 172), (11, 269), (31, 308)),
        (0.01, 10),
        (False, True),
        (0.25, 0.5, 0.75, 1, 1.25, 2, 7),
    ):
        lo, hi = a * scale, b * scale
        values.append([hi, lo, count] if rev else [lo, hi, count])
    return values


def probe(code, inputs):
    if code is None:
        return [None] * len(inputs)
    module = (
        wrapped(code)
        + """
function observe(fn) {
  try { return {value: fn()}; } catch { return {error: true}; }
}
export default function(start, stop, count) {
  return [observe(() => d.default(start,stop,count)),
          observe(() => d.tickIncrement(Math.min(start,stop),Math.max(start,stop),count)),
          observe(() => d.tickStep(start,stop,count))];
}
"""
    )
    return execute_cases(module, inputs)


def evaluate(cache):
    jobs = requests_for(cache)
    study = json.loads((HERE / "tick-feedback-results.json").read_bytes())
    if (
        study["records"].keys() != jobs.keys()
        or study["models"] != drafts.PINS
        or not re.fullmatch("[0-9a-f]{64}", study["journal_sha256"])
    ):
        raise ValueError("editor inventory differs")
    raw = json.loads((HERE / "drafts.json").read_bytes())
    parent = source(cache, "ticks", "parent")
    fixed = source(cache, "ticks", "fixed")
    tests = source(cache, "ticks", "tests")
    inputs = transfer_inputs()
    expected = probe(fixed, inputs)
    for row in expected:
        values = row["value"] if isinstance(row, dict) else None
        if (
            not isinstance(values, list)
            or len(values) != 3
            or any(not isinstance(v, dict) or "value" not in v for v in values)
        ):
            raise ValueError("upstream fix unavailable")
        ticks, inc, step = (v["value"] for v in values)
        if not isinstance(ticks, list) or not all(
            type(x) in (int, float) and math.isfinite(x) for x in [*ticks, inc, step]
        ):
            raise ValueError("invalid upstream tick values")
    results = {}

    def line(label, code, receipts):
        existing = grade(code, "ticks", tests)
        actual = probe(code, inputs)
        matches = []
        for row, ref in zip(actual, expected, strict=True):
            values = row.get("value") if isinstance(row, dict) else None
            matches.append(
                [same_json(a, b) for a, b in zip(values, ref["value"], strict=True)]
                if isinstance(values, list) and len(values) == 3
                else [False] * 3
            )
        n = sum(all(m) for m in matches)
        results[label] = {
            **existing,
            "transfer": n,
            "by_export": dict(
                zip(
                    ("ticks", "tickIncrement", "tickStep"),
                    map(sum, zip(*matches, strict=True)),
                    strict=True,
                )
            ),
            "failed_transfer_indices": [i for i, m in enumerate(matches) if not all(m)],
            "solved": all(existing["public"])
            and all(existing["upstream"].values())
            and n == len(inputs),
            "calls": len(receipts),
            "input_tokens": sum(r["prompt_tokens"] for r in receipts),
            "output_tokens": sum(r["output_tokens"] for r in receipts),
        }

    line("parent", parent, [])
    line("fixed", fixed, [])
    original_jobs = drafts.requests(cache)
    for k, r in raw["records"].items():
        if k.startswith("ticks/"):
            if r["request"] != drafts.key(original_jobs[k]):
                raise ValueError("wrong blind request")
            code = drafts.materialize(parent, r["patch"])
            if (drafts.sha(code.encode()) if code is not None else None) != r[
                "source_sha256"
            ]:
                raise ValueError("blind source mismatch")
            line("blind/" + k.removeprefix("ticks/"), code, [r])
    for k, r in study["records"].items():
        _, start, editor = k.split("/")
        if r["request"] != drafts.key(jobs[k]) or r["model"] != jobs[k]["model"]:
            raise ValueError("wrong editor request")
        code = drafts.materialize(parent, r["patch"])
        if (drafts.sha(code.encode()) if code is not None else None) != r[
            "source_sha256"
        ] or (code is not None and r["stop"] != "stop"):
            raise ValueError("invalid revision")
        if any(
            type(r[f]) is not int or r[f] < 0
            for f in ("elapsed_ns", "prompt_tokens", "output_tokens")
        ):
            raise ValueError("invalid editor usage")
        prefix = [] if start == "parent" else [raw["records"][f"ticks/first/{start}"]]
        line("feedback/" + start + "/" + editor, code, [*prefix, r])
    if not results["fixed"]["solved"] or results["parent"]["solved"]:
        raise ValueError("source control differs")
    return results


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(json.dumps(evaluate(p.parse_args().cache), sort_keys=True, indent=2))
