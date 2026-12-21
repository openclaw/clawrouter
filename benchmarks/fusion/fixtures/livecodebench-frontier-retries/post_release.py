"""Replay date-separated submissions against the original public input/output pairs."""

import argparse
import hashlib
import json
import urllib.request
from pathlib import Path

from archive import LARGER, MODELS, REV
from grade_examples import grade_records

HERE = Path(__file__).resolve().parent


def tasks(cache):
    metadata = json.loads((HERE.parents[1] / "replay/livecodebench.json").read_bytes())[
        "dataset"
    ]
    path = cache / metadata["file"]
    with path.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != metadata["sha256"]:
            raise ValueError("dataset checksum differs")
        source.seek(0)
        rows = {}
        for line in source:
            row = json.loads(line)
            if row["platform"] == "leetcode" and row["contest_date"].startswith(
                "2025-03"
            ):
                ident = row["question_id"]
                if ident in rows:
                    raise ValueError("duplicate task")
                rows[ident] = row
    if len(rows) != 27:
        raise ValueError("March task inventory changed")
    return rows


def examples(record):
    method = json.loads(record["metadata"])["func_name"]
    result = []
    for ex in json.loads(record["public_test_cases"]):
        if ex["testtype"] != "functional" or not method.isidentifier():
            raise ValueError("expected public method arguments")
        result.append(
            {
                "method": method,
                "args": [json.loads(arg) for arg in ex["input"].splitlines()],
                "expected": json.loads(ex["output"]),
            }
        )
    return result


def archive(cache, family, window, fetch):
    spec = (MODELS | LARGER)[family]
    path = cache / f"post-release-{family}-{REV[:7]}.jsonpart"
    if path.exists():
        data = path.read_bytes()
    elif fetch:
        first, length = window["start"], window["length"]
        last = first + length - 1
        url = f"https://raw.githubusercontent.com/LiveCodeBench/submissions/{REV}/{spec.name}/Scenario.codegeneration_10_{spec.temperature}_eval_all.json"
        request = urllib.request.Request(
            url,
            headers={"Range": f"bytes={first}-{last}", "Accept-Encoding": "identity"},
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            if (
                response.status != 206
                or response.headers["Content-Range"]
                != f"bytes {first}-{last}/{spec.size}"
            ):
                raise ValueError("submission server did not return the requested range")
            data = response.read(length + 1)
    else:
        raise FileNotFoundError(path)
    if (
        len(data) != window["length"]
        or hashlib.sha256(data).hexdigest() != window["sha256"]
    ):
        raise ValueError("submission range checksum differs")
    if not path.exists():
        with path.open("xb") as out:
            out.write(data)
    return json.loads(b"[" + data + b"]")


def grade(cache, fetch):
    baseline = tasks(cache)
    sources = {}
    for family, window in json.loads(
        (HERE / "post-release-ranges.json").read_bytes()
    ).items():
        records = {}
        for row in archive(cache, family, window, fetch):
            ident = row["question_id"]
            if ident not in baseline:
                continue
            codes, flags = row["code_list"], row["graded_list"]
            if (
                ident in records
                or row["contest_date"] != baseline[ident]["contest_date"]
                or len(codes) not in (0, 10)
                or len(row["output_list"]) != len(codes)
                or len(flags) != 10
                or not all(type(v) is bool for v in flags)
            ):
                raise ValueError("invalid submission inventory")
            # The source provides ten verdict slots even when both response arrays are empty.
            # Such slots cannot stand in for executable draws.
            records[ident] = row if codes else {**row, "graded_list": []}
        if records.keys() != baseline.keys():
            raise ValueError("missing submission records")
        sources[family] = records
    if {
        f: sum(bool(r["code_list"]) for r in rows.values())
        for f, rows in sources.items()
    } != {"gpt4o": 27, "claude": 27, "v3": 11}:
        raise ValueError("submission coverage changed")
    return grade_records(
        cache, sources, baseline, sorted(baseline), "post-release", examples
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument(
        "--fetch", action="store_true", help="fetch missing verified submission ranges"
    )
    args = parser.parse_args()
    for row in grade(args.cache, args.fetch):
        print(json.dumps(row, separators=(",", ":")))
