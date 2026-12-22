"""Collect three workload-wide compilers and paired direct controls on a fresh panel."""

import argparse
import hashlib
import json
from pathlib import Path

import jmespath

from corpus import build, encode, frozen, manifest
from draws import capture, key, messages, request
from inputs import HERE

BRIEF = """Write a reusable Python function emit(node) returning a string containing one complete jq 1.8 filter implementing the JMESPath expression represented by node. Use only the Python standard library. A downstream JSON pipeline executes the resulting filter on one arbitrary JSON value and needs exactly one equivalent JSON result. Return the entire Python implementation only, possibly in a python code fence; no tests or prose.

The input is the jmespath.py AST: a dictionary with type, children (ordered list), sometimes value. Syntax vocabulary: field(value=key), index(value=integer), slice(children=[start,stop,step] with Python None defaults), literal(value=JSON), identity, current, subexpression/pipe/index_expression(children composed left to right), flatten(one child), projection(lhs,rhs), value_projection(lhs,rhs), filter_projection(lhs,rhs,condition), multi_select_list(children), multi_select_dict(children are key_val_pair value=key with one expression child), comparator(value=eq/ne/lt/lte/gt/gte, two children), not_expression, and_expression, or_expression, function_expression(value=name, argument children), expref. Use generic recursion and emit grouping parentheses around embedded filters. You may emit shared jq helper definitions before the final filter. Use JSON string escaping for keys and literals. The function is called with a new AST each time.

JMESPath field access on a non-object gives null. Array indexing and slicing on non-arrays give null; negative indexing and slicing follow Python. Flatten one array level only; non-array yields null. A list projection runs its right side separately on each element of an array, omits only null results and returns null on a non-array. Object projections operate on values in object insertion order and otherwise yield null. A filter tests its condition on each array element before projecting and skipping nulls. Multi-select lists and dicts preserve null members, but applied to a null input return null. Logical false values: false, null, empty array, empty object, empty string; zero is true. The logical operators yield operands. Comparisons for ordering use numbers; equality is structural with boolean distinct from number. Common functions include length, sum, avg, abs, floor, ceil, contains, starts_with, ends_with, sort, max, min, keys, values, reverse, to_array, to_number, to_string, type, not_null, join, map, sort_by, max_by and min_by. The source inputs used for equivalence have a defined JMESPath value. Do not inspect any external files, invoke commands or require additional software. Implement as much of the language as the budget permits."""


def transfer(cache):
    original = frozen(cache)
    excluded = {encode(jmespath.compile(t["expression"]).parsed) for t in original}
    another = build(cache, exclude_syntax=excluded)
    for t in another:
        t["id"] = "transfer-" + t["id"]
    return another


def jobs(cache):
    tasks = transfer(cache)
    if manifest(tasks) != json.loads((HERE / "compiler-panel.json").read_bytes()):
        raise ValueError("compiler transfer panel changed")
    compilers = {}
    for label, family, seed in (
        ("qwen", "qwen", 37),
        ("repeat", "qwen", 113),
        ("llama", "llama", 113),
    ):
        req = request(family, seed, [{"role": "user", "content": BRIEF}])
        req["options"].update(num_ctx=12288, num_predict=4096)
        compilers[label] = req
    controls = {
        (t["id"], model): request(model, seed, messages(t))
        for t in tasks
        for model, seed in (("qwen", 37), ("llama", 113))
    }
    return compilers, controls


TIMEOUT_DIGEST = "aee92896bd4b60a8381c093042ff5690625e3be8be7c3ffe642144c4ed01b3ab"


def verify_timeout(cache, req):
    original = cache / "migration-reusable-compilers.jsonl"
    payload = original.read_bytes()
    event = {"event": "start", "model": req["model"], "key": key(req)}
    if (
        hashlib.sha256(payload).hexdigest() != TIMEOUT_DIGEST
        or json.loads(payload) != event
    ):
        raise ValueError("unrecognized compiler journal; do not retry its requests")
    return key(req)


def compiler_records(cache, mode="replay"):
    planned, _ = jobs(cache)
    missing = verify_timeout(cache, planned["llama"])
    q = {k: planned[k] for k in ("qwen", "repeat")}
    seal, completed = capture(cache, "compiler-qwen", q, mode, timeout_seconds=900)
    recovered = request("llama", 241, planned["llama"]["messages"])
    recovered["options"].update(num_ctx=12288, num_predict=4096)
    other, peer = capture(
        cache, "compiler-llama-241", {"recovered": recovered}, mode, timeout_seconds=900
    )
    return {"qwen": seal, "recovered": other, "timeout": TIMEOUT_DIGEST}, {
        **completed,
        "llama": (missing, None),
        **peer,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["panel", "compilers", "controls"])
    p.add_argument("cache", type=Path)
    p.add_argument("--acquire", action="store_true")
    a = p.parse_args()
    if a.action == "panel":
        print(json.dumps(manifest(transfer(a.cache)), indent=2))
    elif a.action == "compilers":
        seal, records = compiler_records(a.cache, "acquire" if a.acquire else "replay")
        print(json.dumps({"requests": len(records), "seals": seal}))
    else:
        _, controls = jobs(a.cache)
        seal, draws = capture(
            a.cache, "reusable-controls", controls, "acquire" if a.acquire else "replay"
        )
        print(json.dumps({"requests": len(draws), "seal": seal}))
