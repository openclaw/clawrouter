"""Freeze real SDK expressions, their response-shape examples and matched controls."""

import argparse
import copy
import gzip
import hashlib
import json
from collections import defaultdict, deque
from functools import lru_cache
from pathlib import Path

import jmespath

from corpus import digest, encode
from delivery_probes import probes
from inputs import HERE

STRATA = ("field", "chain", "projection", "other")
LIMITS = dict(zip(STRATA, (128, 80, 80, 80), strict=True))
PANEL = HERE / "sdk-panel.json"


def rank(*items):
    return hashlib.sha256(encode(["sdk-migration-v1", *items]).encode()).hexdigest()


def walk(node):
    yield node
    for child in node["children"]:
        yield from walk(child)


def field_path(tree):
    if tree["type"] == "field":
        return [tree["value"]]
    if tree["type"] == "subexpression" and all(
        c["type"] == "field" for c in tree["children"]
    ):
        return [c["value"] for c in tree["children"]]
    return None


def stratum(tree):
    path = field_path(tree)
    if path:
        return "field" if len(path) == 1 else "chain"
    if any(
        n["type"] in ("projection", "filter_projection", "value_projection")
        for n in walk(tree)
    ):
        return "projection"
    return "other"


def expressions(version):
    path = version / "waiters-2.json"
    if path.exists():
        for w in json.loads(path.read_bytes())["waiters"].values():
            for a in w["acceptors"]:
                if a["matcher"] in ("path", "pathAny", "pathAll"):
                    yield "waiter", w["operation"], a["argument"]
    path = version / "paginators-1.json"
    if path.exists():
        for op, config in json.loads(path.read_bytes()).get("pagination", {}).items():
            for key in ("result_key", "output_token", "more_results"):
                value = config.get(key, [])
                for expr in value if isinstance(value, list) else [value]:
                    if isinstance(expr, str) and expr:
                        yield "paginator", op, expr


@lru_cache(maxsize=8)
def model(version):
    with gzip.open(version / "service-2.json.gz", "rt") as f:
        return json.load(f)


@lru_cache(maxsize=8)
def official_examples(version):
    path = version / "examples-1.json"
    return json.loads(path.read_bytes()).get("examples", {}) if path.exists() else {}


def response(shapes, root, names, seed):
    def build(name, path):
        s = shapes[name]
        kind = s["type"]
        token = int(rank(seed, path)[:8], 16)
        if kind == "structure":
            members = s.get("members", {})
            wanted = sorted(names.intersection(members))
            rest = sorted(set(members) - names, key=lambda k: rank(seed, path, k))
            if len(path) >= 7:
                return {}
            return {
                k: build(members[k]["shape"], (*path, k))
                for k in (wanted + rest[:1])
                if not (seed >= 4 and k in wanted and token % 11 == 0)
            }
        if kind == "list":
            size = 0 if len(path) >= 7 else (1 + token % 2 if seed < 4 else token % 4)
            return [build(s["member"]["shape"], (*path, i)) for i in range(size)]
        if kind == "map":
            return (
                {}
                if len(path) >= 7
                else {"entry": build(s["value"]["shape"], (*path, "entry"))}
            )
        if kind == "boolean":
            return bool(token % 2)
        if kind in ("byte", "short", "integer", "long", "float", "double"):
            return token % 101
        if kind == "timestamp":
            return f"2024-01-{1 + token % 28:02d}T00:00:00Z"
        if kind == "blob":
            return "ZXhhbXBsZQ=="
        values = s.get("enum", [])
        return values[token % len(values)] if values else f"value-{token % 10000}"

    return build(root, ())


def documents(version, op, tree):
    data = model(version)
    root = data["operations"].get(op, {}).get("output", {}).get("shape")
    if not root:
        return None
    names = {n["value"] for n in walk(tree.parsed) if n["type"] == "field"}
    seen = set()
    ans = {k: [] for k in ("public", "shape", "drift", "official")}

    def add(group, doc):
        key = encode(doc)
        if key in seen or len(key) > 6000:
            return
        try:
            expected = tree.search(copy.deepcopy(doc))
        except jmespath.exceptions.JMESPathError:
            return
        seen.add(key)
        ans[group].append({"input": doc, "expected": expected})

    for seed in range(48):
        group = "public" if len(ans["public"]) < 4 else "shape"
        add(group, response(data["shapes"], root, names, seed))
        if len(ans["public"]) == 4 and group == "public":
            seen.update(
                encode(x["input"]) for x in probes(tree, ans["public"][0]["input"])
            )
        if len(ans["shape"]) == 6:
            break
    if len(ans["shape"]) < 3:
        return None

    source = ans["public"][0]["input"]
    if not isinstance(source, dict):
        return None
    for field in sorted(source, key=lambda k: (k not in names, k)):
        for replacement in (None, False, {}, [], [None, {}], {"unexpected": [0]}):
            add("drift", {**source, field: replacement})
        if len(ans["drift"]) >= 6:
            break
    if len(ans["drift"]) < 4:
        return None
    ans["drift"] = ans["drift"][:6]
    if (
        len(
            {
                encode(c["expected"])
                for g in ("public", "shape", "drift")
                for c in ans[g]
            }
        )
        < 2
    ):
        return None
    for entry in official_examples(version).get(op, []):
        if "output" in entry:
            add("official", entry["output"])
        if len(ans["official"]) == 4:
            break
    return ans


def round_robin(groups):
    queues = deque(
        deque(sorted(set(groups[k]), key=lambda v: rank(*v)))
        for k in sorted(groups, key=lambda k: rank(k))
    )
    while queues:
        q = queues.popleft()
        yield q.popleft()
        if q:
            queues.append(q)


def build(sdk):
    if jmespath.__version__ != "1.1.0":
        raise ValueError("use jmespath 1.1.0")
    excluded = set()
    for p in ("panel.json", "compiler-panel.json", "compiler-aws-panel.json"):
        for item in json.loads((HERE / p).read_bytes()):
            excluded.add(encode(jmespath.compile(item["expression"]).parsed))
    sources = {s: defaultdict(list) for s in STRATA}
    for service in sorted(sdk.iterdir()):
        versions = sorted(service.glob("*/service-2.json.gz"))
        if not versions:
            continue
        version = versions[-1].parent
        for owner, op, exp in expressions(version):
            tree = jmespath.compile(exp).parsed
            if encode(tree) not in excluded:
                sources[stratum(tree)][service.name].append(
                    (service.name, version.name, owner, op, exp)
                )
    rows = []
    for s in STRATA:
        count = 0
        for service, ver, owner, op, exp in round_robin(sources[s]):
            tree = jmespath.compile(exp)
            syntax = encode(tree.parsed)
            if syntax in excluded:
                continue
            docs = documents(sdk / service / ver, op, tree)
            if not docs:
                continue
            excluded.add(syntax)
            rows.append(
                {
                    "id": rank(syntax)[:16],
                    "stratum": s,
                    "service": service,
                    "version": ver,
                    "source": owner,
                    "operation": op,
                    "expression": exp,
                    "split": "A"
                    if int(rank("split", service)[:8], 16) % 2 == 0
                    else "B",
                    **docs,
                }
            )
            count += 1
            if count == LIMITS[s]:
                break
    buckets = {
        s: sorted(
            [r["id"] for r in rows if r["stratum"] == s],
            key=lambda i: rank("direct", i),
        )
        for s in STRATA
    }
    control = set()
    while len(control) < min(128, len(rows)):
        for s in STRATA:
            if buckets[s] and len(control) < 128:
                control.add(buckets[s].pop())
    for r in rows:
        r["control"] = r["id"] in control
    return rows


def manifest(rows):
    return [
        {
            **{
                k: v
                for k, v in r.items()
                if k not in ("public", "shape", "drift", "official")
            },
            "cases": {k: len(r[k]) for k in ("public", "shape", "drift", "official")},
            "digest": digest(r),
        }
        for r in rows
    ]


def frozen(sdk):
    rows = build(sdk)
    if manifest(rows) != json.loads(PANEL.read_bytes()):
        raise ValueError("SDK panel differs from freeze; use the pinned wheel")
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("sdk", type=Path)
    args = p.parse_args()
    print(json.dumps(manifest(build(args.sdk)), indent=2))
