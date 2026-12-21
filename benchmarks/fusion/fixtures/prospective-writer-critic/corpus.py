"""Frozen upstream repairs and disjoint feedback and transfer input panels."""

import base64
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "large-writer-critic"))
from checks import execute, grade
from pretty_bytes_suite import ADAPTER, AVA_IMPORT
from study import encode
from tasks import read_pinned
from verify import summarize_suite, tap_suite

BRIEFS = {
    "indent-string": "Keep CRLF line endings intact when indenting empty lines. Each logical line should get the requested indent without inserting characters between carriage return and line feed. Preserve other existing behavior.",
    "round-to": "Fix incorrect decimal rounding caused by inexact scaling at large magnitudes or extreme precisions. Respect the chosen rounding method and tie rule, preserve already-aligned values, and keep existing validation and ordinary rounding behavior.",
    "parse-ms": "When decomposing a large finite millisecond Number, return exact sub-day units even when division before taking the remainder would lose low digits. Preserve the existing day count, signed and fractional behavior, and BigInt contract.",
}
PUBLIC = {
    "indent-string": [
        ["a\r\nb", 1, {"includeEmptyLines": True}],
        ["x\n\ny", 1],
        ["one", 2],
    ],
    "round-to": [
        ["roundToDown", -273.29, 12],
        ["roundTo", 8.125, 2],
        ["roundToUp", -1.111, 2],
    ],
    "parse-ms": [[1e22], [-168901.75], [1234]],
}


def panel(task, transfer):
    if task == "indent-string":
        words = ("first", "next") if transfer else ("alpha", "beta")
        return [
            [a + sep + b, count, {"indent": indent, "includeEmptyLines": empty}]
            for a, b in [(words[0], words[1]), ("", words[0]), (words[1], "")]
            for sep in ("\r\n", "\r\n\r\n", "\n", "\r")
            for count, indent in ((1, "> "), (2, "."))
            for empty in (True, False)
        ]
    if task == "parse-ms":
        factors = (1.13, 1.29, 2.07) if transfer else (1.01, 1.17, 2.21)
        return [
            [sign * factor * 10**power]
            for sign in (-1, 1)
            for factor in factors
            for power in (1, 6, 15, 17, 19, 21, 26, 31)
        ]
    magnitudes = (
        (23156783.34, 37112961.67, 41133789.29)
        if transfer
        else (38211217.19, 14233219.41, 57356351.49)
    )
    return [
        [method, sign * n, prec]
        for n in magnitudes
        for method in ("roundTo", "roundToUp", "roundToDown")
        for sign in (-1, 1)
        for prec in (2, 5, 9, 12)
    ] + [
        ["roundTo", sign * (1.137 if transfer else 1.443), prec]
        for sign in (-1, 1)
        for prec in (309, 321, -375)
    ]


def callable_source(task, source):
    if task != "round-to" or source is None:
        return source
    url = "data:text/javascript;base64," + base64.b64encode(source.encode()).decode()
    return f'import * as api from "{url}"; export default (method, ...args) => api[method](...args);'


def compact(result):
    return {k: v for k, v in result.items() if k != "first_failure"}


def qualify(cache, fetch=False):
    if fetch:
        cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    entries = json.loads((HERE / "sources.json").read_bytes())
    if len(entries) != len(BRIEFS) or {r["id"] for r in entries} != BRIEFS.keys():
        raise ValueError("incorrect task inventory")
    tasks = {}
    for item in entries:
        name = item["id"]
        parent, fixed, suite = [
            read_pinned(cache, item, k, fetch) for k in ("parent", "fixed", "suite")
        ]
        if name == "parse-ms":
            first, rest = suite.split("\n", 1)
            if first != AVA_IMPORT:
                raise ValueError("unknown AVA import")
            suite = (
                ADAPTER.replace(
                    "is: assert.strictEqual,",
                    "is: assert.strictEqual, deepEqual: assert.deepStrictEqual,",
                )
                + "\n"
                + rest
            )
        reference = tap_suite(fixed, suite)
        before = summarize_suite(tap_suite(parent, suite), reference)
        if (
            not reference
            or not all(reference.values())
            or not before["complete"]
            or before["passed"] >= len(reference)
        ):
            raise ValueError(
                f"invalid upstream controls on {name}: {before}, reference {reference}"
            )
        checks = {}
        seen = set()
        parent_score = {"upstream": before}
        for group, inputs in [
            ("public", PUBLIC[name]),
            ("feedback", panel(name, False)),
            ("transfer", panel(name, True)),
        ]:
            keys = set(map(encode, inputs))
            if keys & seen or len(keys) != len(inputs):
                raise ValueError("overlapping panel " + name)
            seen.update(keys)
            target = execute(callable_source(name, fixed), inputs, "esm")
            if target is None or any(
                set(x) != {"value"} or x["value"] is None for x in target
            ):
                raise ValueError("invalid reference " + name)
            check = {"inputs": inputs, "expected": target, "format": "esm"}
            checks[group] = check
            parent_score[group] = compact(grade(callable_source(name, parent), check))
            if not parent_score[group]["executable"] or parent_score[group][
                "passed"
            ] == len(inputs):
                raise ValueError(f"panel does not distinguish {name} {group}")
        tasks[name] = {
            "parent": parent,
            "checks": checks,
            "suite": suite,
            "reference": reference,
            "parent_score": parent_score,
        }
    return tasks


def score(task, source, context):
    checks = context["checks"]
    metrics = {
        group: compact(grade(callable_source(task, source), check))
        for group, check in checks.items()
    }
    metrics["upstream"] = summarize_suite(
        tap_suite(source, context["suite"]), context["reference"]
    )
    return metrics
