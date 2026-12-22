"""Resolve model-proposed literal edits using only the four public inventory checks."""

import argparse
import ast
import hashlib
import json
from pathlib import Path

import jmespath

from compiler_edit import EXPR, diagnostic, edit_request, parent, replacements
from compiler_library import emit_filters
from draws import capture, key
from grade import HERE, execute, passes


def candidates(source, edits):
    seen = set()
    if not isinstance(edits, list) or not 1 <= len(edits) <= 4:
        return
    for edit in edits:
        if not isinstance(edit, dict) or set(edit) not in (
            {"old", "new"},
            {"old", "new", "count"},
        ):
            continue
        old, new = edit["old"], edit["new"]
        if (
            not isinstance(old, str)
            or not isinstance(new, str)
            or not old
            or old == new
            or max(len(old), len(new)) > 4096
        ):
            continue
        count = source.count(old)
        if not 1 <= count <= 4:
            continue
        offset = 0
        for _ in range(count):
            start = source.index(old, offset)
            offset = start + len(old)
            updated = source[:start] + new + source[offset:]
            if updated in seen:
                continue
            seen.add(updated)
            try:
                ast.parse(updated)
            except (ValueError, SyntaxError):
                continue
            yield {"old": old, "new": new, "start": start}, updated


def resolve(cache):
    source, receipt = parent(cache)
    code, cases, actual, old_checks = diagnostic(cache, source)
    reqs = {
        n: edit_request(n, source, code, cases[1], actual[1]) for n in ("qwen", "llama")
    }
    protocol = json.loads((HERE / "compiler-edit-protocol.json").read_bytes())
    if {n: key(req) for n, req in reqs.items()} != protocol["requests"]:
        raise ValueError("editor requests changed")
    seal, records = capture(cache, "compiler-patches", reqs, "replay")
    strict = json.loads((HERE / "compiler-edits.json").read_bytes())
    if seal != strict["seal"]:
        raise ValueError("editor receipts differ")
    result = {}
    sources = {}
    for name, (_, r) in records.items():
        options = list(candidates(source, replacements(r)))
        picked = None
        summary = []
        if options:
            filters = emit_filters(
                [s for _, s in options], [jmespath.compile(EXPR).parsed]
            )
            outcomes = execute(cache, [(f[0], cases) for f in filters])
            for i, ((where, revision), out) in enumerate(
                zip(options, outcomes, strict=True)
            ):
                checks = [passes(o, c) for o, c in zip(out, cases, strict=True)]
                summary.append(
                    {
                        "sourceSha256": hashlib.sha256(revision.encode()).hexdigest(),
                        "checks": checks,
                    }
                )
                valid = checks[1] and all(
                    not before or after
                    for before, after in zip(old_checks, checks, strict=True)
                )
                if valid and (
                    picked is None or sum(checks) > sum(summary[picked]["checks"])
                ):
                    picked = i
        sources[name] = options[picked][1] if picked is not None else None
        result[name] = {
            "candidates": summary,
            "selected": picked,
            "replacement": options[picked][0] if picked is not None else None,
        }
    return {
        "parentRequest": receipt["request"],
        "editSeal": seal,
        "variants": result,
    }, sources


def apply_resolved(source, record):
    selected = record["selected"]
    if selected is None:
        return None
    patch = record["replacement"]
    old, new, start = patch["old"], patch["new"], patch["start"]
    if type(start) is not int or start < 0 or source[start : start + len(old)] != old:
        raise ValueError("resolved edit location changed")
    result = source[:start] + new + source[start + len(old) :]
    if (
        hashlib.sha256(result.encode()).hexdigest()
        != record["candidates"][selected]["sourceSha256"]
    ):
        raise ValueError("resolved compiler digest differs")
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(
        json.dumps(
            resolve(p.parse_args().cache)[0], sort_keys=True, separators=(",", ":")
        )
    )
