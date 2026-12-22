"""Load frozen compiler implementations as data and run them only in the offline interpreter."""

import argparse
import hashlib
import json
import re
from pathlib import Path

from grade import HERE, run_native


def emit_filters(sources, trees):
    rows = run_native(
        {"sources": sources, "trees": trees}, (HERE / "compiler_runner.py").read_text()
    )
    if len(rows) != len(sources) or any(len(row) != len(trees) for row in rows):
        raise ValueError("incomplete emitted filters")
    if any(
        code is not None and not isinstance(code, str) for row in rows for code in row
    ):
        raise ValueError("invalid emitted filter")
    return rows


def source_code(receipt):
    if (
        receipt is None
        or receipt["stop"] != "stop"
        or receipt["message_role"] != "assistant"
    ):
        return None
    text = receipt["answer"].strip()
    match = re.fullmatch(r"```(?:python|py)?[ \t]*\n(.*?)\n```", text, re.DOTALL)
    return match[1].strip() if match else text or None


def export_library(cache):
    from compiler_draws import compiler_records

    _, writers = compiler_records(cache)
    result = {}
    for label, (request, record) in writers.items():
        source = source_code(record)
        result[label] = {
            "request": request,
            "sourceSha256": hashlib.sha256(source.encode()).hexdigest()
            if source is not None
            else None,
            "source": source,
        }
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    a = p.parse_args()
    print(json.dumps(export_library(a.cache), indent=2))
