"""Public contract checks and independent upstream test registration."""

import base64
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "large-writer-critic"))
from checks import execute

PINS = json.loads((HERE / "sources.json").read_bytes())
BRIEFS = {
    "count": "Count values convertible to numbers, excluding null, undefined and NaN. Preserve support for iterables and the optional accessor.",
    "cross": "The Cartesian product should be empty if there are no dimensions or any dimension has zero length. Preserve iteration order, iterable inputs and the optional reducer.",
    "ticks": "On finite nondegenerate domains, try to return at least one nice tick for requested counts from 0.5 to 1 when the original increment leaves no tick. Preserve reversing, decimal precision, ordinary counts, bounds and named exports.",
}

# Each assertion is written against the issue contract. The upstream test
# file remains unavailable to the policy, including for ties on public checks.
PROBES = {
    "count": [
        'eq(d.default(["pear", "8"]), 1)',
        "eq(d.default([2, null, 0]), 2)",
        'eq(d.default([{v:"pear"}, {v:"7"}], x => x.v), 1)',
        'eq(d.default(new Set(["0", "nan", 4])), 2)',
        'const xs = ["0", "bad"]; eq(d.default(xs, (v,i,a) => a === xs && i === 1 ? 3 : null), 1)',
    ],
    "cross": [
        'eq(d.default({length:0, get 0(){throw Error("unexpected read")}}, [4]), [])',
        'eq(d.default([4,5], ["z"]), [[4,"z"],[5,"z"]])',
        'eq(d.default([9], {length:0, get 0(){throw Error("unexpected read")}}, () => 1), [])',
        "eq(d.default(new Set([4,2]), [7], (a,b) => a-b), [-3,-5])",
        "eq(d.default([3], [2,4], [8]), [[3,2,8],[3,4,8]])",
    ],
    "ticks": [
        "eq(d.default(2, 370, 1), [200])",
        "eq(d.default(0, 4, 2), [0,2,4])",
        "eq(d.default(0.370, 0.002, 0.5), [0.2])",
        "eq(d.default(2, 370, 0.25), [])",
        "eq(d.tickIncrement(2, 370, 1), 200); eq(d.tickStep(370, 2, 1), -200)",
    ],
}


def source(cache, name, kind, fetch=False):
    pin = PINS[name][kind]
    path = cache / name / kind
    if fetch and not path.exists():
        url = f"https://raw.githubusercontent.com/d3/d3-array/{pin['commit']}/{pin['path']}"
        with urllib.request.urlopen(url, timeout=20) as r:
            data = r.read()
        if hashlib.sha256(data).hexdigest() != pin["sha256"]:
            raise ValueError("upstream file changed")
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as out:
            out.write(data)
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != pin["sha256"]:
        raise ValueError("upstream file changed")
    return data.decode()


def registered(source_text, name, tests):
    url = (
        "data:text/javascript;base64," + base64.b64encode(source_text.encode()).decode()
    )
    header = (
        "import assert from 'node:assert/strict';\n"
        f"const d = await import({json.dumps(url)});\n"
        "const eq = assert.deepStrictEqual.bind(assert);\n"
        "const groups = []; const it = (label, fn) => groups.push(fn);\n"
        "const tape = (label, fn) => groups.push(() => fn({deepEqual:eq,end(){}}));\n"
    )
    first = re.search(r"^(?:tape|it)\(", tests, re.MULTILINE)
    if first is None:
        raise ValueError("no upstream test blocks")
    bind = f"const arrays = {{{name}:d.default}}; const {name} = d.default;\n"
    public = "\n".join(f"groups.push(() => {{{s}}});" for s in PROBES[name])
    return (
        header
        + bind
        + public
        + "\n"
        + tests[first.start() :]
        + "\nexport default function(i){groups[i]();return true}"
    )


def execute_cases(module, inputs):
    """Keep outcomes from other inputs when a bounded process fails on one case."""
    if module is None or not inputs:
        return [None] * len(inputs)

    def split(batch):
        out = execute(module, batch, "esm")
        if out is not None:
            return out
        if len(batch) == 1:
            return [None]
        mid = len(batch) // 2
        return split(batch[:mid]) + split(batch[mid:])

    return split(inputs)


def grade(code, name, tests):
    group_names = re.findall(r'^(?:tape|it)\("([^"]+)"', tests, re.MULTILINE)
    if not group_names:
        raise ValueError("empty upstream group list")
    n = len(PROBES[name])
    module = registered(code, name, tests) if code else None

    results = execute_cases(module, [[i] for i in range(n + len(group_names))])
    checks = [r == {"value": True} for r in results]
    return {
        "public": checks[:n],
        "upstream": dict(zip(group_names, checks[n:], strict=True)),
    }
