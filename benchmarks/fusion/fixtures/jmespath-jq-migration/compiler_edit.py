"""Collect two literal patch proposals for a verified bug in a reusable compiler."""

import argparse
import ast
import hashlib
import json
import re
from pathlib import Path

import jmespath

from compiler_draws import jobs
from compiler_library import emit_filters, source_code
from draws import capture, key, request, stamp, wire
from grade import HERE, execute, passes

EXPR = "inventory[?ready].label"
INPUTS = [
    {
        "inventory": [
            {"ready": True, "label": "alpha"},
            {"ready": False, "label": "beta"},
        ]
    },
    {"inventory": []},
    {},
    {"inventory": [{"ready": True}]},
]


def parent(cache):
    planned, _ = jobs(cache)
    selected = {k: planned[k] for k in ("qwen", "repeat")}
    _, draws = capture(cache, "compiler-qwen", selected, "replay")
    rid, receipt = draws["qwen"]
    source = source_code(receipt)
    if source is None:
        raise ValueError("missing source compiler")
    return source, stamp(rid, receipt)


def diagnostic(cache, source):
    expr = jmespath.compile(EXPR)
    cases = [{"input": doc, "expected": expr.search(doc)} for doc in INPUTS]
    [[code]] = emit_filters([source], [expr.parsed])
    [out] = execute(cache, [(code, cases)])
    checks = [passes(o, c) for o, c in zip(out, cases, strict=True)]
    if (
        checks[1]
        or out[1] != {"status": "ok", "value": None}
        or cases[1]["expected"] != []
    ):
        raise ValueError("registered empty-projection failure changed")
    return code, cases, out, checks


def edit_request(family, source, code, case, output):
    user = (
        "Repair the reusable Python function below. It compiles JMESPath ASTs into jq filters. "
        "Fix the root cause shown by the public case while preserving other queries' correct behavior. "
        'Reply only with JSON of the form {"edits":[{"old":"exact source text","new":"replacement","count":1}]}. '
        "Each old string must occur exactly count times; all its occurrences are replaced. "
        "Use at most four small replacements. No prose or full rewrite.\n"
        + "Source compiler:\n"
        + source
        + "\nQuery: "
        + EXPR
        + "\nEmitted jq filter: "
        + code
        + "\nInput: "
        + wire(case["input"])
        + "\nExpected JSON: "
        + wire(case["expected"])
        + "\nActual JSON: "
        + wire(output["value"])
    )
    req = request(family, 241, [{"role": "user", "content": user}])
    req["options"].update(num_ctx=12288, num_predict=896)
    return req


def unique_fields(items):
    fields = dict(items)
    if len(fields) != len(items):
        raise ValueError("duplicate field in editor response")
    return fields


def replacements(receipt):
    if receipt["stop"] != "stop" or receipt["message_role"] != "assistant":
        return None
    text = receipt["answer"].strip()
    fence = re.fullmatch(r"```(?:json)?[ \t]*\n(.*?)\n```", text, re.DOTALL)
    try:
        obj = json.loads(fence[1] if fence else text, object_pairs_hook=unique_fields)
    except ValueError:
        return None
    return obj["edits"] if isinstance(obj, dict) and set(obj) == {"edits"} else None


def apply_edits(source, edits):
    if not isinstance(edits, list) or not 1 <= len(edits) <= 4:
        return None
    revised = source
    for e in edits:
        if not isinstance(e, dict) or set(e) != {"old", "new", "count"}:
            return None
        old, new, count = e["old"], e["new"], e["count"]
        if (
            not isinstance(old, str)
            or not old
            or not isinstance(new, str)
            or type(count) is not int
            or not 1 <= count <= 16
        ):
            return None
        if len(old) > 4096 or len(new) > 4096 or revised.count(old) != count:
            return None
        revised = revised.replace(old, new)
    if revised == source:
        return None
    try:
        ast.parse(revised)
    except (ValueError, SyntaxError):
        return None
    return revised


def proposals(cache, acquire=False):
    source, original = parent(cache)
    code, cases, observed, checks = diagnostic(cache, source)
    reqs = {
        name: edit_request(name, source, code, cases[1], observed[1])
        for name in ("qwen", "llama")
    }
    protocol = {
        "parent": original["request"],
        "compilerSourceSha256": hashlib.sha256(source.encode()).hexdigest(),
        "emittedFilterSha256": hashlib.sha256(code.encode()).hexdigest(),
        "parentChecks": checks,
        "publicCase": cases[1],
        "actual": observed[1],
        "requests": {k: key(v) for k, v in reqs.items()},
    }
    if protocol != json.loads((HERE / "compiler-edit-protocol.json").read_bytes()):
        raise ValueError("editor prompt or observed source failure changed")
    seal, records = capture(
        cache, "compiler-patches", reqs, "acquire" if acquire else "replay"
    )
    patches = {k: replacements(v[1]) for k, v in records.items()}
    edited = {k: apply_edits(source, patch) for k, patch in patches.items()}
    filters = emit_filters(list(edited.values()), [jmespath.compile(EXPR).parsed])
    outcomes = execute(cache, [(x[0], cases) for x in filters])
    report = {}
    for (name, revision), out in zip(edited.items(), outcomes, strict=True):
        verdicts = [passes(o, c) for o, c in zip(out, cases, strict=True)]
        accepted = (
            revision is not None
            and verdicts[1]
            and all(
                (not before) or after
                for before, after in zip(checks, verdicts, strict=True)
            )
        )
        report[name] = {
            **stamp(*records[name]),
            "sourceSha256": hashlib.sha256(revision.encode()).hexdigest()
            if revision is not None
            else None,
            "checks": verdicts,
            "accepted": accepted,
            "replacements": patches[name] if revision is not None else None,
        }
    return {
        "seal": seal,
        "parent": original,
        "parentChecks": checks,
        "edits": report,
    }, edited


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--acquire", action="store_true")
    args = p.parse_args()
    print(
        json.dumps(
            proposals(args.cache, args.acquire)[0],
            sort_keys=True,
            separators=(",", ":"),
        )
    )
