"""Emit the first bundled jq filter that matches the source query on every supplied document."""

import argparse
import hashlib
import json
from pathlib import Path

import jmespath

from compiler_edit import apply_edits
from compiler_library import emit_filters
from grade import HERE, execute, passes


def digest(source):
    return hashlib.sha256(source.encode()).hexdigest() if source is not None else None


def build_pool(library, edits):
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
    pool.extend((sources["repeat"], sources["recovered"]))
    return list(dict.fromkeys(source for source in pool if source is not None))


def migrate(cache, expression, documents, sources):
    if jmespath.__version__ != "1.1.0":
        raise ValueError("expected jmespath.py 1.1.0")
    if not isinstance(documents, list) or not documents:
        raise ValueError("provide a nonempty JSON array of public documents")
    tree = jmespath.compile(expression)
    cases = [{"input": doc, "expected": tree.search(doc)} for doc in documents]
    compiled = emit_filters(sources, [tree.parsed])
    filters = list(dict.fromkeys(row[0] for row in compiled if row[0] is not None))
    if not filters:
        return None
    outcomes = execute(cache, [(code, cases) for code in filters])
    for code, outputs in zip(filters, outcomes, strict=True):
        if all(passes(value, case) for value, case in zip(outputs, cases, strict=True)):
            return code
    return None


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
    a = p.parse_args()
    pool = build_pool(
        json.loads((HERE / "compiler-library.json").read_bytes()),
        json.loads((HERE / "compiler-edits.json").read_bytes()),
    )
    result = migrate(a.cache, a.expression, json.loads(a.examples.read_bytes()), pool)
    if result is None:
        p.exit(1, "No compiler matched the source query on every supplied example.\n")
    print(result)
