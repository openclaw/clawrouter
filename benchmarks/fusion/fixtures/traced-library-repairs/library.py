"""Run source-pinned CPython methods and upstream unittest bodies in the pinned container."""

import ast
import hashlib
import itertools
import json
import sys
import textwrap
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "quixbugs-public-checks"))
from corpus import encode, execute

PINS = json.loads((HERE / "sources.json").read_bytes())
METHODS = {
    "textwrap": ("TextWrapper", "_handle_long_word"),
    "difflib": ("SequenceMatcher", "get_matching_blocks"),
}
BRIEFS = {
    "textwrap": "A full line before a long word retains unwanted trailing whitespace. Preserve wrapping, indentation, hyphenation and configured whitespace behavior.",
    "difflib": "Repeated calls to get_matching_blocks must return a subscriptable list of named matches, including the final sentinel. Preserve normal matching and cache invalidation.",
}
PUBLIC = {
    "textwrap": [["From my desk " + "z" * 18, 13, {}], ["box and lid", 7, {}]],
    "difflib": [
        ["cached-fields", "dabzcd", "dabcd", ""],
        ["cold-values", "abc", "axc", ""],
    ],
}
GROUPS = {
    "textwrap": ("BaseTestCase", "LongWordTestCase", "WrapTestCase"),
    "difflib": ("TestWithAscii", "TestAutojunk", "TestSFbugs"),
}


def pinned(cache, task, kind, fetch=False):
    pin = PINS[task][kind]
    p = cache / task / kind
    if fetch and not p.is_file():
        with urllib.request.urlopen(pin["url"], timeout=20) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != pin["sha256"]:
            raise ValueError("source download differs")
        p.parent.mkdir(parents=True, exist_ok=True)
        with p.open("xb") as f:
            f.write(data)
    data = p.read_bytes()
    if hashlib.sha256(data).hexdigest() != pin["sha256"]:
        raise ValueError("source differs")
    return data.decode()


def method_span(module, task):
    cls, name = METHODS[task]
    c = next(
        x
        for x in ast.parse(module).body
        if isinstance(x, ast.ClassDef) and x.name == cls
    )
    node = next(x for x in c.body if isinstance(x, ast.FunctionDef) and x.name == name)
    if node.decorator_list:
        raise ValueError("unexpected decorated method")
    return node.lineno - 1, node.end_lineno


def definition(module, task):
    a, b = method_span(module, task)
    return textwrap.dedent("".join(module.splitlines(keepends=True)[a:b]))


def replace(module, task, method):
    if method is None:
        return None
    try:
        tree = ast.parse(method)
    except (SyntaxError, ValueError):
        return None
    if (
        len(tree.body) != 1
        or not isinstance(tree.body[0], ast.FunctionDef)
        or tree.body[0].name != METHODS[task][1]
        or tree.body[0].decorator_list
    ):
        return None
    lines = module.splitlines(keepends=True)
    a, b = method_span(module, task)
    return (
        "".join(lines[:a])
        + textwrap.indent(method.rstrip() + "\n", "    ")
        + "".join(lines[b:])
    )


DRIVERS = {
    "textwrap": "return wrap(case[0],width=case[1],**case[2])",
    "difflib": """mode,a,b,c=case
s=SequenceMatcher(None,a,b)
if mode=='cold-values': return list(s.get_matching_blocks())
list(s.get_matching_blocks())
if mode=='reset-fields':
    s.set_seq2(c)
    list(s.get_matching_blocks())
matches=s.get_matching_blocks()
if mode=='indexed': return [matches[0].size,matches[-1].size]
return [[m.a,m.b,m.size] for m in matches]""",
}


def runner(module, task):
    return (
        module
        + "\n\ndef _fixture_call(case):\n"
        + textwrap.indent(DRIVERS[task], "    ")
        + "\n\ndef _observe(case):\n    try: return {'returned':_fixture_call(case)}\n    except Exception as e: return {'raised':type(e).__name__}\n"
    )


def observed(module, task, cases):
    source = runner(module, task) if module is not None else None
    results = []
    for start in range(0, len(cases), 48):
        batch = cases[start : start + 48]
        results.extend(execute("_observe", source, [[case] for case in batch]))
    return results


def test_groups(cache, task):
    tests = pinned(cache, task, "test")
    nodes = {x.name: x for x in ast.parse(tests).body if isinstance(x, ast.ClassDef)}
    blocks = [nodes[n] for n in GROUPS[task]]
    methods = [
        (b.name, m.name)
        for b in blocks
        for m in b.body
        if isinstance(m, ast.FunctionDef) and m.name.startswith("test_")
    ]
    selected = "\n\n".join(ast.get_source_segment(tests, b) for b in blocks)
    return methods, selected


def upstream(cache, module, task):
    groups, classes = test_groups(cache, task)
    bind = (
        ""
        if task == "textwrap"
        else "import types\ndifflib=types.SimpleNamespace(**globals())\n"
    )
    harness = """
def _upstream(cls, method):
    test = globals()[cls](method)
    result = unittest.TestResult()
    test.run(result)
    return result.testsRun == 1 and result.wasSuccessful() and not result.skipped
"""
    code = (
        module + "\nimport unittest\n" + bind + classes + harness
        if module is not None
        else None
    )
    rows = execute("_upstream", code, groups)
    return {
        ".".join(k): v == {"value": True} for k, v in zip(groups, rows, strict=True)
    }


def transfer(task):
    if task == "textwrap":
        cases = []
        for head, word in itertools.product(
            ("a bc ", "ab ", "x-y ", "prefix "),
            ("longword" * 3, "----tail" * 2, "x-" * 9),
        ):
            for options in (
                {},
                {"drop_whitespace": False},
                {"break_long_words": False},
                {"break_on_hyphens": False},
                {"max_lines": 2, "placeholder": "."},
                {"subsequent_indent": " >"},
            ):
                for width in (len(head) - 1, len(head), len(head) + 1):
                    cases.append([head + word + " end", width, options])
    else:
        cases = [
            [mode, a, b, c]
            for mode in ("cached-fields", "indexed", "reset-fields", "cold-values")
            for a, b, c in (
                ("ab", "ba", "aaa"),
                ("", "abc", ""),
                ("abba", "abca", "cbc"),
                ("xyxyxy", "xyy", "xyxyxy"),
                ("teal", "seal", "teal"),
                ("aaaaab", "aaaaac", ""),
                ("bca", "", "a"),
                ("", "", "abc"),
                (list("abac"), list("cab"), list("abac")),
                ("a" * 208 + "b", "a" * 205 + "c", "abc"),
            )
        ]
    if len({encode(c) for c in cases}) != len(cases) or {encode(c) for c in cases} & {
        encode(c) for c in PUBLIC[task]
    }:
        raise ValueError("transfer inputs overlap")
    return cases
