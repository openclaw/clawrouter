"""Replay the same executable trigger on two archived frontier model versions."""

import argparse
import ast
import gzip
import hashlib
import json
import re
import subprocess
import urllib.request
from collections import defaultdict
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
REV = "cddd24520f374c6cdf3497adf058467394f3cf0b"
IMAGE = "python@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db"
PINS = {
    "data/ds1000.jsonl.gz": "ecc827ac1a9d295cd0acf8f765b4c80592d0d749d18871e33030c7dd06d5a10c",
    "data/gpt-4o-2024-08-06-answers.jsonl": "99dfd59e9df3f800c0af5aa2feee5e4590a4a1a4062ea2bc0f3f080ee505877c",
    "data/gpt-4-turbo-2024-04-09-answers.jsonl": "91f01c89a9c9b0d3ab4f716ca10dfd6db6f4d69e2a0e8fa2c1c9f61eb9fa3769",
    "test_ds1000.py": "32ebe279eefa2d3cb1d633a82b43954ea813567e2fca28a9f6d777ce7f04d50c",
}
MODELS = {
    "4o": "data/gpt-4o-2024-08-06-answers.jsonl",
    "turbo": "data/gpt-4-turbo-2024-04-09-answers.jsonl",
}


def pinned(cache, name, fetch):
    path = cache / Path(name).name
    if fetch and not path.exists():
        with urllib.request.urlopen(
            f"https://raw.githubusercontent.com/xlang-ai/DS-1000/{REV}/{name}",
            timeout=20,
        ) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != PINS[name]:
            raise ValueError("download differs")
        cache.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as handle:
            handle.write(data)
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != PINS[name]:
        raise ValueError("cached file differs")
    return data


def cohort(tasks, panel):
    eligible = [
        t
        for t in tasks
        if t["metadata"]["library"] == "Pandas" and t["metadata"]["test_case_cnt"] >= 2
    ]
    groupby = [
        t
        for t in eligible
        if re.search(r"group(?:by| by|-by)", t["prompt"], re.IGNORECASE)
    ]
    if panel == "groupby":
        return groupby
    if panel != "origin-transfer":
        raise ValueError("unknown panel")
    original_ids = {t["metadata"]["perturbation_origin_id"] for t in groupby}
    return [
        t
        for t in eligible
        if t["metadata"]["perturbation_origin_id"] not in original_ids
    ]


def payload(cache, fetch, panel="groupby"):
    tasks = [
        json.loads(line)
        for line in gzip.decompress(
            pinned(cache, "data/ds1000.jsonl.gz", fetch)
        ).splitlines()
    ]
    outputs = {}
    for model, name in MODELS.items():
        records = list(map(json.loads, pinned(cache, name, fetch).splitlines()))
        if [r["id"] for r in records] != list(range(len(tasks))):
            raise ValueError("upstream output indexing differs")
        outputs[model] = records
    result = []
    for item in cohort(tasks, panel):
        m = item["metadata"]
        i = m["problem_id"]
        codes = {"reference": item["reference_code"]}
        for model, records in outputs.items():
            # The release added a case to problem 135 after archiving both answers.
            expected_metadata = {**m, "test_case_cnt": 1} if i == 135 else m
            if records[i]["metadata"] != expected_metadata:
                raise ValueError("candidate and source metadata differ")
            codes[model] = records[i]["code"]
        result.append(
            {
                "id": i,
                "origin": m["perturbation_origin_id"],
                "count": m["test_case_cnt"],
                "context": item["code_context"],
                "codes": codes,
            }
        )
    if (
        len(result),
        len({r["origin"] for r in result}),
        sum(r["count"] - 1 for r in result),
    ) != {"groupby": (40, 17, 44), "origin-transfer": (159, 55, 159)}[panel]:
        raise ValueError("registered cohort changed")
    upstream = pinned(cache, "test_ds1000.py", fetch).decode()
    (func,) = [
        n
        for n in ast.parse(upstream).body
        if isinstance(n, ast.FunctionDef) and n.name == "postprocess"
    ]
    return {
        "postprocessor": ast.get_source_segment(upstream, func),
        "tasks": result,
        "panel": panel,
    }


def grade(cache, data, *, runner="judge.py", extra_packages=()):
    runtime = (cache / "runtime/cpython-3.10.22-linux-aarch64-gnu").resolve(strict=True)
    packages = (cache / "packages").resolve(strict=True)
    mounts = []
    source = (HERE / runner).read_text()
    for package in extra_packages:
        path = package.resolve(strict=True)
        if not path.is_dir() or not path.name.isidentifier():
            raise ValueError("invalid supplemental package directory")
        mounts.extend(
            ["--mount", f"type=bind,src={path},dst=/supplement/{path.name},readonly"]
        )
    if mounts:
        source = "import sys\nsys.path.append('/supplement')\n" + source
    opts = [
        "docker",
        "run",
        "--rm",
        "--pull=never",
        "--network=none",
        "--platform=linux/arm64",
        "--read-only",
        "--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=32m",
        "--pids-limit=24",
        "--memory=384m",
        "--cpus=1",
        "--user=65534:65534",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--env",
        "OPENBLAS_NUM_THREADS=1",
        "--mount",
        f"type=bind,src={runtime},dst=/runtime,readonly",
        "--mount",
        f"type=bind,src={packages},dst=/packages,readonly",
        *mounts,
        "--entrypoint=/usr/bin/timeout",
        "-i",
        IMAGE,
        "900",
        "/runtime/bin/python3",
        "-I",
        "-S",
        "-c",
        source,
    ]
    run = subprocess.run(
        opts,
        input=json.dumps(data),
        text=True,
        capture_output=True,
        check=False,
        timeout=930,
    )
    if run.returncode:
        raise RuntimeError(run.stderr[-2000:])
    return json.loads(run.stdout)


def route(rows):
    public = {
        str(r["id"]): {model: r["scores"][model]["public"] for model in MODELS}
        for r in rows
    }
    process = subprocess.run(
        ["node", HERE / "select.mjs"],
        input=json.dumps(public),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(process.stdout)


def summary(rows):
    plans = route(rows)
    policies = {}
    for anchor, peer in (("4o", "turbo"), ("turbo", "4o")):
        for routed in (False, True):
            totals = {
                "held_tasks": 0,
                "held_cases": 0,
                "full_tasks": 0,
                "reads": 0,
                "switches": 0,
                "public_pass_held_fail": 0,
                "wins": 0,
                "losses": 0,
            }
            grouped = defaultdict(list)
            choices = {}
            for row in rows:
                grades = row["scores"]
                if routed:
                    plan = plans[str(row["id"])][anchor]
                    choice, reads = plan["choice"], plan["reads"]
                else:
                    choice, reads = anchor, [anchor]
                picked = grades[choice]
                solved = all(picked["held"])
                delta = int(solved) - int(all(grades[anchor]["held"]))
                grouped[row["origin"]].append(delta)
                choices[str(row["id"])] = choice
                totals["held_tasks"] += solved
                totals["held_cases"] += sum(picked["held"])
                totals["full_tasks"] += picked["full"]
                totals["reads"] += len(reads)
                totals["switches"] += choice != anchor
                totals["public_pass_held_fail"] += picked["public"] and not solved
                totals["wins"] += delta > 0
                totals["losses"] += delta < 0
            means = [Fraction(sum(ds), len(ds)) for ds in grouped.values()]
            totals.update(
                origin_wins=sum(m > 0 for m in means),
                origin_losses=sum(m < 0 for m in means),
                origin_balanced_delta_pp=round(float(sum(means) / len(means) * 100), 3),
                selected=choices,
            )
            policies[anchor + ("/" + peer if routed else "")] = totals
    return {
        "policies": policies,
        "pair_held_ceiling": sum(
            any(all(row["scores"][m]["held"]) for m in MODELS) for row in rows
        ),
        "pair_full_ceiling": sum(
            any(row["scores"][m]["full"] for m in MODELS) for row in rows
        ),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument(
        "--panel", choices=("groupby", "origin-transfer"), default="groupby"
    )
    args = parser.parse_args()
    data = payload(args.cache, args.fetch, args.panel)
    out = grade(args.cache, data)
    report = {**out, **summary(out["rows"])}
    if args.panel == "groupby":
        field = "without_case_count_drift"
        eligible = [r for r in out["rows"] if r["id"] != 135]
    else:
        field = "without_shared_form_checks"
        forms = {t["id"] for t in data["tasks"] if "test_string(" in t["context"]}
        report["shared_form_check_tasks"] = sorted(forms)
        eligible = [r for r in out["rows"] if r["id"] not in forms]
        if len(forms) != 24 or len(eligible) != 135:
            raise ValueError("transfer form-check inventory changed")
    sensitivity = summary(eligible)
    report[field] = {
        k: {n: v for n, v in p.items() if n != "selected"}
        for k, p in sensitivity["policies"].items()
    }
    print(json.dumps(report, indent=2, sort_keys=True))
