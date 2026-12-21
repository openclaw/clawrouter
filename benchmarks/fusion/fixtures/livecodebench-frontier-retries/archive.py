"""Read immutable submission prefixes and derive the first public example."""

import argparse
import ast
import codecs
import hashlib
import json
import re
import urllib.request
from pathlib import Path

REV = "6ca212e9c2039373f6e5069d37ffa9db66e23736"
BYTES = 4 * 1024 * 1024
MODELS = {
    "gpt4o": (
        "GPT-4O-2024-08-06",
        32778775,
        "e0a59990ed0b62e0ee51eb68c5adf5364cd6d8e8e01df6a3abe68e9145470460",
    ),
    "claude": (
        "Claude-3.5-Sonnet-20241022",
        29896047,
        "74c19ffe27e5e704e892eb5824939ac4ad5806e64972a0d9e9a638e5c65c1cb5",
    ),
}
PILOT = ["1873_A", "1873_B", "1873_D", "1899_C", "2727", "2728"]
TRANSFER = [
    "2755",
    "2756",
    "2777",
    "2779",
    "2785",
    "2786",
    "2800",
    "2816",
    "2817",
    "2819",
    "2825",
    "2828",
    "2832",
    "2833",
    "2834",
    "2839",
    "2847",
    "2854",
    "2855",
    "2856",
    "2866",
    "2868",
    "2869",
    "2870",
    "2872",
    "2877",
    "2881",
    "2884",
    "2886",
    "2887",
    "2888",
    "2892",
    "2902",
    "2917",
    "2920",
    "2954",
    "2977",
    "3150",
    "3194",
    "3206",
]


def source(cache, model, fetch, ids=None):
    name, size, digest = MODELS[model]
    path = cache / f"{model}-submissions-6ca212e-prefix4m"
    if path.exists():
        data = path.read_bytes()
    elif fetch:
        url = f"https://raw.githubusercontent.com/LiveCodeBench/submissions/{REV}/{name}/Scenario.codegeneration_10_0.2_eval_all.json"
        r = urllib.request.Request(
            url,
            headers={"Range": f"bytes=0-{BYTES - 1}", "Accept-Encoding": "identity"},
        )
        with urllib.request.urlopen(r, timeout=30) as resp:
            if (
                resp.status != 206
                or resp.headers["Content-Range"] != f"bytes 0-{BYTES - 1}/{size}"
            ):
                raise ValueError("expected an immutable byte range")
            data = resp.read(BYTES + 1)
    else:
        raise FileNotFoundError(path)
    if len(data) != BYTES or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("submission prefix differs")
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as f:
            f.write(data)
    decoder = json.JSONDecoder()
    s = codecs.getincrementaldecoder("utf-8")().decode(data)
    if not s.lstrip().startswith("["):
        raise ValueError("expected an array")
    s = s.lstrip()[1:].lstrip()
    rows = {}
    wanted = set(PILOT + TRANSFER if ids is None else ids)
    while rows.keys() != wanted:
        row, end = decoder.raw_decode(s)
        s = s[end:].lstrip().removeprefix(",").lstrip()
        ident = row["question_id"]
        if ident in wanted:
            if (
                ident in rows
                or not all(
                    len(row[k]) == 10
                    for k in ("code_list", "output_list", "graded_list")
                )
                or not all(type(v) is bool for v in row["graded_list"])
            ):
                raise ValueError(f"invalid submission inventory: {ident}")
            rows[ident] = row
    return rows


def example(row):
    text = row["question_content"]
    if row["platform"] == "codeforces":
        pattern = r"Sample Input 1:\s*(.*?)\s*Sample Output 1:\s*(.*?)(?:\n\s*\n|$)"
        m = re.search(pattern, text, re.DOTALL | re.IGNORECASE)
        if not m:
            raise ValueError("missing first stdin example")
        return {
            "stdin": "\n".join(s.strip() for s in m[1].splitlines() if s.strip())
            + "\n",
            "expected": m[2].split(),
        }
    if row["platform"] != "leetcode":
        raise ValueError("unknown platform")
    return method_examples(row, first_only=True)[0]


def method_examples(row, *, first_only=False):
    text = row["question_content"]
    pattern = r"\bInput:\s*([^\n]+)\s*\nOutput:\s*([^\n]+)"
    matches = re.findall(pattern, text)
    if first_only:
        matches = matches[:1]
    elif len(matches) != len(re.findall(r"(?im)^\s*Example \d+:", text)):
        raise ValueError(f"unparsed statement example: {row['question_id']}")
    if not matches:
        raise ValueError("missing method examples")
    (cls,) = ast.parse(row["starter_code"] + "\n        pass\n").body
    (method,) = cls.body
    names = [a.arg for a in method.args.args[1:]]
    cases = []
    for arguments, expected in matches:
        call = ast.parse("f(" + arguments + ")", mode="eval").body
        fields = {kw.arg: ast.literal_eval(kw.value) for kw in call.keywords}
        if call.args or set(fields) != set(names) or len(call.keywords) != len(names):
            raise ValueError("example arguments differ from starter")
        case = {
            "method": method.name,
            "args": [fields[k] for k in names],
            "expected": json.loads(expected),
        }
        if not first_only and row["question_id"] in {"3194", "3221"}:
            case["unordered"] = True
        cases.append(case)
    return cases


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    for model in MODELS:
        print(model, len(source(args.cache, model, True)))
