"""Emit the first bundled jq filter that matches the source query on every supplied document."""

import argparse
import copy
import hashlib
import json
import urllib.request
from pathlib import Path

import jmespath
from compiler_edit import apply_edits
from compiler_library import emit_filters
from delivery_probes import probes
from draws import program
from field_lookup import field_filter, projection_filter
from format_sensitivity import span
from grade import HERE, execute, passes
from resolve_edits import apply_resolved


def digest(source):
    return hashlib.sha256(source.encode()).hexdigest() if source is not None else None


def build_pool(library, edits, resolved=None):
    sources = {}
    for label, record in library.items():
        text = record["source"]
        if digest(text) != record["sourceSha256"]:
            raise ValueError("compiler artifact digest differs")
        sources[label] = text
    if library["qwen"]["request"] != edits["parent"]["request"]:
        raise ValueError("compiler edits target another parent")
    pool = [sources["qwen"]]
    for name in ("qwen", "llama"):
        record = edits["edits"][name]
        if record["accepted"]:
            patched = apply_edits(sources["qwen"], record["replacements"])
            if patched is None or digest(patched) != record["sourceSha256"]:
                raise ValueError("invalid compiled edit")
            pool.append(patched)
    if resolved is not None:
        if (
            resolved["parentRequest"] != library["qwen"]["request"]
            or resolved["editSeal"] != edits["seal"]
        ):
            raise ValueError("resolved edits target different receipts")
        pool.extend(
            apply_resolved(sources["qwen"], resolved["variants"][name])
            for name in ("qwen", "llama")
        )
    pool.extend((sources["repeat"], sources["recovered"]))
    return list(dict.fromkeys(source for source in pool if source is not None))


def local_qwen(task):
    from informed_direct import informed_request
    from local_receipts import ENDPOINT, JUDGE, check_installed

    req = informed_request(task)
    check_installed([JUDGE])
    call = urllib.request.Request(
        ENDPOINT + "/api/chat",
        data=json.dumps(req).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(call, timeout=900) as response:
        data = json.load(response)
    check_installed([JUDGE])
    if data.get("done") is not True or data.get("model") != JUDGE:
        raise ValueError("unexpected local response")
    message = data["message"]
    return program(
        {
            "stop": data.get("done_reason"),
            "message_role": message.get("role"),
            "answer": message["content"],
        }
    )


def verified_filter(cache, candidates, cases):
    filters = list(dict.fromkeys(v for v in candidates if v is not None))
    if filters:
        outcomes = execute(cache, [(code, cases) for code in filters])
        for code, outputs in zip(filters, outcomes, strict=True):
            if all(
                passes(value, case) for value, case in zip(outputs, cases, strict=True)
            ):
                return code
    return None


def migrate(
    cache,
    expression,
    documents,
    sources,
    *,
    fallback=None,
    stress=False,
    lookup_first=False,
    projection_first=False,
):
    if jmespath.__version__ != "1.1.0":
        raise ValueError("expected jmespath.py 1.1.0")
    if not isinstance(documents, list) or not documents:
        raise ValueError("provide a nonempty JSON array of public documents")
    tree = jmespath.compile(expression)
    cases = [{"input": doc, "expected": tree.search(doc)} for doc in documents]
    if stress:
        cases.extend(probes(tree, documents[0]))
    candidate = field_filter(tree.parsed) if lookup_first else None
    if candidate is None and projection_first:
        candidate = projection_filter(tree.parsed)
    if candidate is not None and verified_filter(cache, [candidate], cases) is not None:
        return candidate
    compiled = emit_filters(sources, [tree.parsed])
    result = verified_filter(cache, (row[0] for row in compiled), cases)
    if result is not None or fallback is None:
        return result
    raw = fallback({"expression": expression, "public": copy.deepcopy(cases[:1])})
    return verified_filter(cache, [raw, span(raw)], cases)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path, help="directory containing the pinned jq binary")
    p.add_argument("expression")
    p.add_argument(
        "--examples",
        required=True,
        type=Path,
        help="JSON array of representative input documents",
    )
    p.add_argument(
        "--local-fallback",
        action="store_true",
        help="on a miss, send the query and its first example to the pinned local Qwen model and verify its filter on every document",
    )
    p.add_argument(
        "--stress",
        action="store_true",
        help="also verify native behavior on generated variations of the first supplied document",
    )
    p.add_argument(
        "--lookup-first",
        action="store_true",
        help="try a deterministic, checked jq lookup first for field names and dotted field chains",
    )
    p.add_argument(
        "--projection-first",
        action="store_true",
        help="try a checked jq filter for one-level array projections of field paths before the compiler pool",
    )
    a = p.parse_args()
    pool = build_pool(
        json.loads((HERE / "compiler-library.json").read_bytes()),
        json.loads((HERE / "compiler-edits.json").read_bytes()),
        json.loads((HERE / "compiler-resolved.json").read_bytes()),
    )
    result = migrate(
        a.cache,
        a.expression,
        json.loads(a.examples.read_bytes()),
        pool,
        fallback=local_qwen if a.local_fallback else None,
        stress=a.stress,
        lookup_first=a.lookup_first,
        projection_first=a.projection_first,
    )
    if result is None:
        p.exit(1, "No candidate matched the source query on every supplied example.\n")
    print(result)
