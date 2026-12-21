"""Pin, qualify and execute the eight public QuixBugs repair tasks."""

import argparse
import ast
import hashlib
import itertools
import json
import subprocess
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
PINS = json.loads((HERE / "sources.json").read_bytes())
IMAGE = "python@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db"
BRIEFS = {
    "bucketsort": "Sort the input integers using a count for each of the k possible values 0 through k-1. Return the sorted list with all occurrences.",
    "find_first_in_sorted": "Find the first index of x in the nondecreasing input list, or -1 when it is absent. Use binary search.",
    "is_valid_parenthesization": "Return whether the input string of opening and closing parentheses is balanced.",
    "kth": "Return the zero-indexed kth smallest integer in a nonempty list, using a partition-based selection algorithm. Values may repeat.",
    "lcs_length": "Return the length of the longest common contiguous substring of two strings.",
    "lis": "Return the length of the longest strictly increasing subsequence of the input integers.",
    "max_sublist_sum": "Return the maximum sum of a contiguous sublist of the input integers. The empty sublist is allowed.",
    "next_permutation": "Return the lexicographically next permutation of the distinct input integers, or None when the input is already last.",
}


def encode(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def pinned(cache, path, fetch=False):
    target = cache / path
    if not target.exists() and fetch:
        url = f"https://raw.githubusercontent.com/{PINS['repository']}/{PINS['commit']}/{path}"
        with urllib.request.urlopen(url, timeout=20) as stream:
            content = stream.read()
        if digest(content) != PINS["files"][path]:
            raise ValueError("download digest differs: " + path)
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as out:
            out.write(content)
    content = target.read_bytes()
    if digest(content) != PINS["files"][path]:
        raise ValueError("source digest differs: " + path)
    return content.decode()


def implementation(text):
    statements = [
        n
        for n in ast.parse(text).body
        if not (
            isinstance(n, ast.Expr)
            and isinstance(n.value, ast.Constant)
            and isinstance(n.value.value, str)
        )
    ]
    lines = text.splitlines(keepends=True)
    return "".join("".join(lines[n.lineno - 1 : n.end_lineno]) for n in statements)


def extra_inputs(task, upstream):
    arrays = [
        list(xs) for n in range(5) for xs in itertools.product((-2, 0, 3), repeat=n)
    ]
    if task == "bucketsort":
        pool = [[[(x + 2) % k for x in xs], k] for xs in arrays for k in (2, 4, 6)]
    elif task == "find_first_in_sorted":
        pool = [[sorted(xs), x] for xs in arrays for x in (-3, -2, 0, 1, 3, 4)]
    elif task == "is_valid_parenthesization":
        pool = [
            ["".join(xs)] for n in range(8) for xs in itertools.product("()", repeat=n)
        ]
    elif task == "kth":
        pool = [[xs, i] for xs in arrays for i in range(len(xs))]
    elif task == "lcs_length":
        strings = [
            "".join(xs) for n in range(4) for xs in itertools.product("ab", repeat=n)
        ]
        pool = [[a, b] for a in strings for b in strings]
    elif task == "next_permutation":
        pool = [
            [list(xs)] for n in range(1, 6) for xs in itertools.permutations(range(n))
        ]
    else:
        pool = [[xs] for xs in arrays]
    exclude = {encode(args) for args, _ in upstream}
    unique = {encode(args): args for args in pool if encode(args) not in exclude}
    selected = sorted(unique, key=lambda key: digest((task + "/" + key).encode()))[:64]
    if len(selected) != 64:
        raise ValueError("too few transfer inputs")
    return [unique[k] for k in selected]


HARNESS = """
import contextlib, json, os, signal, sys
source, name, inputs = json.load(sys.stdin)
def expired(*unused):
    raise TimeoutError()
signal.signal(signal.SIGALRM, expired)
try:
    code = compile(source, '<candidate>', 'exec')
except (SyntaxError, ValueError, OverflowError):
    code = None
results = []
with open(os.devnull, 'w') as sink:
    for args in inputs:
        try:
            signal.setitimer(signal.ITIMER_REAL, 0.1)
            with contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
                ns = {}
                exec(code, ns)
                value = ns[name](*args)
                value = json.dumps(value, allow_nan=False)
                if len(value) > 8192:
                    raise ValueError()
            results.append({'value':json.loads(value)})
        except BaseException:
            results.append({'error':True})
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0)
print(json.dumps(results, allow_nan=False))
"""


def execute(task, source, args):
    if source is None:
        return [{"error": True} for _ in args]
    cmd = [
        "docker",
        "run",
        "--rm",
        "--pull=never",
        "--network=none",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--pids-limit=24",
        "--memory=128m",
        "--cpus=1",
        "--user=65534:65534",
        "-i",
        "--entrypoint=/usr/bin/timeout",
        IMAGE,
        "20",
        "python3",
        "-I",
        "-S",
        "-c",
        HARNESS,
    ]
    result = subprocess.run(
        cmd,
        check=False,
        input=encode([source, task, args]),
        capture_output=True,
        text=True,
        timeout=45,
    )
    if result.returncode == 124:
        return [{"error": True} for _ in args]
    result.check_returncode()
    values = json.loads(result.stdout)
    if not isinstance(values, list) or len(values) != len(args):
        raise ValueError("sandbox grading response shape differs")
    return values


def context(cache, task, fetch=False):
    parent = implementation(pinned(cache, "python_programs/" + task + ".py", fetch))
    fixed = implementation(
        pinned(cache, "correct_python_programs/" + task + ".py", fetch)
    )
    tests = [
        json.loads(line)
        for line in pinned(
            cache, "json_testcases/" + task + ".json", fetch
        ).splitlines()
        if line.strip()
    ]
    inputs = [args for args, _ in tests] + extra_inputs(task, tests)
    expected = execute(task, fixed, inputs)
    if any(set(r) != {"value"} for r in expected) or any(
        encode(r["value"]) != encode(want)
        for r, (_, want) in zip(expected[: len(tests)], tests, strict=True)
    ):
        raise ValueError("upstream reference disagrees with published test: " + task)
    observed = execute(task, parent, inputs)
    passes = [encode(r) == encode(e) for r, e in zip(observed, expected, strict=True)]
    failures = [i for i in range(len(tests)) if not passes[i]]
    good = [i for i in range(len(tests)) if passes[i]]
    if not failures:
        raise ValueError("parent passes upstream suite: " + task)
    public = [failures[0], (good or failures[1:])[0]]
    return {
        "parent": parent,
        "inputs": inputs,
        "expected": expected,
        "public": public,
        "upstream": len(tests),
        "parent_passes": passes,
    }


def qualification(ctx):
    return {
        "upstream": ctx["upstream"],
        "transfer": len(ctx["inputs"]) - ctx["upstream"],
        "public_indices": ctx["public"],
        "parent_upstream": sum(ctx["parent_passes"][: ctx["upstream"]]),
        "parent_transfer": sum(ctx["parent_passes"][ctx["upstream"] :]),
        "inputs_sha256": digest(encode(ctx["inputs"]).encode()),
        "expected_sha256": digest(encode(ctx["expected"]).encode()),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    print(
        json.dumps(
            {t: qualification(context(args.cache, t, args.fetch)) for t in BRIEFS},
            sort_keys=True,
            indent=2,
        )
    )
