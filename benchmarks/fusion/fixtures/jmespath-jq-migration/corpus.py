"""Build public and held query migration cases from frozen upstream documents."""

import argparse
import copy
import hashlib
import json
from pathlib import Path

import jmespath

from inputs import HERE, prepare

CATEGORIES = (
    "filters",
    "functions",
    "indices",
    "multiselect",
    "pipe",
    "slice",
    "wildcard",
    "boolean",
)


def normalized(value):
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, list):
        return [normalized(v) for v in value]
    if isinstance(value, dict):
        return {k: normalized(v) for k, v in value.items()}
    return value


def encode(value):
    return json.dumps(
        normalized(value),
        sort_keys=True,
        ensure_ascii=True,
        separators=(",", ":"),
        allow_nan=False,
    )


def digest(value):
    return hashlib.sha256(encode(value).encode()).hexdigest()


def vary(value, operation):
    if isinstance(value, list):
        children = [vary(v, operation) for v in value]
        if operation == "reverse":
            return children[::-1]
        if operation == "duplicate-last":
            return children + children[-1:]
        if operation == "rotate":
            return children[1:] + children[:1]
        if operation == "even":
            return children[::2]
        if operation == "drop-last":
            return children[:-1]
        if operation == "duplicate-first":
            return children[:1] + children
        return children
    if isinstance(value, dict):
        keys = sorted(value)
        if operation == "remove-first-field":
            keys = keys[1:]
        elif operation == "remove-last-field":
            keys = keys[:-1]
        return {k: vary(value[k], operation) for k in keys}
    if operation in ("shift", "contrast"):
        if type(value) is bool:
            return not value if operation == "shift" else None
        if isinstance(value, (int, float)):
            return value + 2 if operation == "shift" else -value - 1
        if isinstance(value, str):
            return value + "!" if operation == "shift" else value[::-1]
    return value


def cases(expression, source, groups):
    compiled = jmespath.compile(expression)
    used = set()

    def take(document, label, result):
        token = encode(document)
        if token in used:
            return
        try:
            expected = compiled.search(copy.deepcopy(document))
        except jmespath.exceptions.JMESPathError:
            return
        used.add(token)
        result.append({"from": label, "input": document, "expected": expected})

    public, held = [], []
    take(source, "upstream", public)
    for op in ("reverse", "remove-first-field", "duplicate-last", "shift"):
        if len(public) == 4:
            break
        take(vary(source, op), op, public)
    for op in (
        "rotate",
        "even",
        "drop-last",
        "duplicate-first",
        "contrast",
        "remove-last-field",
    ):
        take(vary(source, op), op, held)
    original_count = len(held)
    for i, group in enumerate(groups):
        if len(held) - original_count == 4:
            break
        take(group["given"], f"upstream-group-{i}", held)
    return public, held


def build(cache, *, exclude_syntax=()):
    prepare(cache)
    if jmespath.__version__ != "1.1.0":
        raise ValueError("expected jmespath.py 1.1.0")
    package = Path(jmespath.__file__).resolve().parent
    tree = hashlib.sha256()
    for f in sorted(package.rglob("*.py")):
        tree.update(
            f.relative_to(package.parent).as_posix().encode()
            + b"\0"
            + hashlib.sha256(f.read_bytes()).digest()
        )
    if (
        tree.hexdigest()
        != "b942697cd9e7404ee0c5e934df30fe60c5fa27e0c1be80efbfde68e32110f170"
    ):
        raise ValueError("reference package differs")
    rows, taken = [], set(exclude_syntax)
    for category in CATEGORIES:
        groups = json.loads((cache / (category + ".json")).read_bytes())
        examples = {}
        for group in groups:
            for item in group["cases"]:
                if "result" in item:
                    examples.setdefault(
                        item["expression"], (group["given"], item["result"])
                    )
        count = 0
        for expr in sorted(
            examples,
            key=lambda e: hashlib.sha256(("query-migration-v1/" + e).encode()).digest(),
        ):
            syntax = encode(jmespath.compile(expr).parsed)
            if syntax in taken:
                continue
            given, expected = examples[expr]
            public, held = cases(expr, given, groups)
            if (
                not public
                or public[0]["from"] != "upstream"
                or encode(public[0]["expected"]) != encode(expected)
            ):
                raise ValueError(
                    f"reference disagrees with upstream: {category}/{expr}"
                )
            if (
                len(public) < 4
                or len(held) < 4
                or len({encode(c["expected"]) for c in public + held}) < 2
            ):
                continue
            rows.append(
                {
                    "id": f"{category}-{count + 1}",
                    "split": ("A", "B")[count % 2],
                    "expression": expr,
                    "public": public,
                    "held": held,
                }
            )
            taken.add(syntax)
            count += 1
            if count == 6:
                break
    return rows


def manifest(rows):
    return [
        {
            "id": r["id"],
            "split": r["split"],
            "expression": r["expression"],
            "public": len(r["public"]),
            "held": len(r["held"]),
            "caseSha256": digest(r),
        }
        for r in rows
    ]


def frozen(cache):
    rows = build(cache)
    if manifest(rows) != json.loads((HERE / "panel.json").read_bytes()):
        raise ValueError("frozen cases changed")
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(json.dumps(manifest(build(p.parse_args().cache)), indent=2))
