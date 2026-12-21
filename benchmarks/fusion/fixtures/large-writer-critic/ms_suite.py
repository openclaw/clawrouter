"""Run vercel/ms' upstream test bodies on every selected parser-study patch."""

import argparse
import json
from pathlib import Path

from parser_feedback import STRATEGIES
from study import MODELS, apply, encode, sha
from tasks import HERE, read_pinned
from verify import summarize_suite, tap_suite

BINDINGS = """if (typeof require !== 'undefined') {
  expect = require('expect.js');
  ms = require('./');
}"""
ADAPTER = """import assert from 'node:assert/strict';
import { test } from 'node:test';
import ms from './index.js';
let group;
const describe = (name, register) => { group = name; register(); };
const it = (name, body) => test(group + ' ' + name, body);
const expect = value => ({to: {
  be: expected => assert.strictEqual(value, expected),
  throwError: () => assert.throws(value),
  not: {throwError: () => assert.doesNotThrow(value)},
}});"""


def run_suite(source, suite):
    if source is None:
        return {}
    module = (
        "const module = { exports: {} };\n(function(module, exports){\n"
        + source
        + "\n})(module,module.exports);\nexport default module.exports;"
    )
    return tap_suite(module, suite)


def verify(cache, fetch=False):
    item = next(
        r for r in json.loads((HERE / "sources.json").read_bytes()) if r["id"] == "ms"
    )
    parent, fixed, suite = [
        read_pinned(cache, item, k, fetch) for k in ("parent", "fixed", "suite")
    ]
    if suite.count(BINDINGS) != 1:
        raise ValueError("unknown upstream dependency bindings")
    suite = suite.replace(BINDINGS, ADAPTER)
    reference = run_suite(fixed, suite)
    before = run_suite(parent, suite)
    if (
        len(reference) != 47
        or not all(reference.values())
        or before.keys() != reference.keys()
        or all(before.values())
    ):
        raise ValueError("upstream controls differ")
    primary = json.loads((HERE / "results.json").read_bytes())
    study = json.loads((HERE / "parser-results.json").read_bytes())
    patches = {**primary["edits"], **study["edits"]}
    roots = {
        b["root"]: b["arms"]["draft"]["edit"]
        for b in primary["blocks"]
        if b["task"] == "ms"
    }
    measured, rows = {}, {}
    for block in study["blocks"]:
        if block["task"] != "ms":
            continue
        root = block["root"]
        if root in rows or set(block["arms"]) != set(STRATEGIES):
            raise ValueError("duplicate writer or incomplete strategy set")
        rows[root] = {}
        for name, row in block["arms"].items():
            ident = roots[root] if row["retained_draft"] else row["edit"]
            if ident not in measured:
                patch = patches[ident] if ident else None
                if patch is not None and sha(encode(patch).encode()) != ident:
                    raise ValueError("edit digest differs")
                measured[ident] = summarize_suite(
                    run_suite(apply(parent, patch), suite), reference
                )
            rows[root][name] = measured[ident]
    if set(rows) != set(MODELS):
        raise ValueError("incomplete writer cohort")
    return {
        "source_sha256": item["suite"]["sha256"],
        "parent": summarize_suite(before, reference),
        "parent_failures": [k for k, v in before.items() if not v],
        "fixed": summarize_suite(reference, reference),
        "selected": rows,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--fetch", action="store_true")
    a = p.parse_args()
    print(json.dumps(verify(a.cache, a.fetch), sort_keys=True, indent=2))
