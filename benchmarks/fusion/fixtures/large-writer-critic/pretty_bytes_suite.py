"""Run the upstream pretty-bytes assertions against the published writer/critic edits."""

import argparse
import json
from pathlib import Path

from study import ARMS, MODELS, apply, encode, sha
from tasks import HERE, read_pinned
from verify import tap_suite

# The suite has only a default test registrar and two synchronous AVA assertions.
# Replace its test import; preserve the JavaScript cases, fixtures and assertions.
AVA_IMPORT = "import test from 'ava';"
ADAPTER = """import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
const test = (name, body) => nodeTest(name, () => body({
  is: assert.strictEqual,
  throws(fn, expected = {}) {
    for (const key of Object.keys(expected)) {
      assert.ok(['instanceOf', 'message'].includes(key), 'unsupported AVA expectation');
    }
    assert.throws(fn, error => error instanceof Error
      && (!Object.hasOwn(expected, 'instanceOf') || error instanceof expected.instanceOf)
      && (!Object.hasOwn(expected, 'message') || error.message === expected.message));
  },
}));"""


def adapt(suite):
    first, newline, remainder = suite.partition("\n")
    if first != AVA_IMPORT or not newline:
        raise ValueError("unexpected upstream test import")
    return ADAPTER + "\n" + remainder


def outcome(actual, reference):
    complete = reference.keys() == actual.keys()
    return {
        "complete": complete,
        "passed": sum(actual.values()) if complete else 0,
        "total": len(reference),
        "failed_cases": [name for name in reference if not actual[name]]
        if complete
        else None,
    }


def audit(cache, fetch=False):
    record = next(
        x
        for x in json.loads((HERE / "sources.json").read_bytes())
        if x["id"] == "bytes"
    )
    parent, fixed, suite = (
        read_pinned(cache, record, which, fetch)
        for which in ("parent", "fixed", "suite")
    )
    suite = adapt(suite)
    reference = tap_suite(fixed, suite)
    if len(reference) != 19 or not all(reference.values()):
        raise ValueError("fixed revision disagrees with the upstream suite")
    baseline = outcome(tap_suite(parent, suite), reference)
    if not baseline["complete"] or not baseline["failed_cases"]:
        raise ValueError("parent does not reproduce the upstream failure")
    primary = (HERE / "results.json").read_bytes()
    study = json.loads(primary)
    blocks = [b for b in study["blocks"] if b["task"] == "bytes"]
    if sorted(b["root"] for b in blocks) != sorted(MODELS):
        raise ValueError("unexpected writer cohort")
    measured, arms = {}, {}
    for block in blocks:
        scores = {}
        draft = block["arms"]["draft"]
        if set(block["arms"]) != set(ARMS):
            raise ValueError("unexpected arm inventory")
        for arm in ARMS:
            row = block["arms"][arm]
            ident = draft["edit"] if row["retained_draft"] else row["edit"]
            if ident not in measured:
                edit = study["edits"][ident] if ident is not None else None
                if edit is not None and sha(encode(edit).encode()) != ident:
                    raise ValueError("edit digest differs")
                measured[ident] = outcome(
                    tap_suite(apply(parent, edit), suite), reference
                )
            scores[arm] = {"selected_edit": ident, **measured[ident]}
        arms[block["root"]] = scores
    return {
        "test_source_sha256": record["suite"]["sha256"],
        "primary_sha256": sha(primary),
        "fixed": outcome(reference, reference),
        "parent": baseline,
        "selected": arms,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    print(json.dumps(audit(args.cache, args.fetch), indent=2, sort_keys=True))
