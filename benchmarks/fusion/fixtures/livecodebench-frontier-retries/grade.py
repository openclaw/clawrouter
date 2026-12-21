"""Run only the public examples locally and attach archived full-suite verdicts."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

from archive import MODELS, PILOT, TRANSFER, example, source

IMAGE = "python@sha256:fd95fa221297a88e1cf49c55ec1828edd7c5a428187e67b5d1805692d11588db"
HERE = Path(__file__).resolve().parent


def grade(cache):
    sources = {model: source(cache, model, False) for model in MODELS}
    rows = []
    cases = []
    index = {}
    for ident in PILOT + TRANSFER:
        models = {}
        ref = sources["gpt4o"][ident]
        ex = example(ref)
        for model, archive in sources.items():
            row = archive[ident]
            if any(
                row[k] != ref[k]
                for k in (
                    "question_content",
                    "starter_code",
                    "question_title",
                    "platform",
                )
            ):
                raise ValueError("task differs between providers")
            draws = []
            for code, official in zip(
                row["code_list"], row["graded_list"], strict=True
            ):
                digest = hashlib.sha256(code.encode()).hexdigest()
                key = (ident, digest)
                if key not in index:
                    index[key] = len(cases)
                    cases.append([code, ex])
                draws.append({"code_sha256": digest, "full": official})
            models[model] = draws
        rows.append(
            {
                "id": ident,
                "panel": "pilot" if ident in PILOT else "transfer",
                "models": models,
            }
        )
    checks = run_checks(cache, cases)
    for row in rows:
        for draws in row["models"].values():
            for draw in draws:
                draw["example"] = checks[index[row["id"], draw["code_sha256"]]]
    return {
        "archive_sha256": {m: spec.digest for m, spec in MODELS.items()},
        "rows": rows,
    }


def run_container(cache, payload, script):
    dep = (cache / "lcb-verifier-deps/sortedcontainers").resolve(strict=True)
    pins = {
        "__init__.py": "5ff5f92ee463bdeefb2b0b8942b0d44aed13f39e7d61ca28c106c09e3b8ced31",
        "sorteddict.py": "cdae4b9c43593063c89ff25912bd12d2d0d77c4b3126c7c49da9e1ea52e54d93",
        "sortedlist.py": "af003574cf1c7b4f5e6f60cc8cb39f1e88a4842c7f45f9399ee13f352b1faf72",
        "sortedset.py": "e51236094246326d62837f9d85b3abcc397c68fa8378f92824f428ab444e4bb3",
    }
    if {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in dep.iterdir()
        if p.is_file()
    } != pins:
        raise ValueError("sortedcontainers source differs from version 2.4.0")
    cmd = [
        "docker",
        "run",
        "--rm",
        "--pull=never",
        "--network=none",
        "--read-only",
        "--pids-limit=24",
        "--memory=256m",
        "--cpus=1",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--user=65534:65534",
        "--mount",
        f"type=bind,src={dep},dst=/deps/sortedcontainers,readonly",
        "-i",
        IMAGE,
        "python",
        "-I",
        "-c",
        script,
    ]
    run = subprocess.run(
        cmd,
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        check=False,
        timeout=1800,
    )
    if run.returncode:
        raise RuntimeError(run.stderr[-1500:])
    return json.loads(run.stdout)


def run_checks(cache, cases):
    checks = run_container(cache, cases, (HERE / "judge.py").read_text())
    if len(checks) != len(cases) or not all(
        c in {"pass", "wrong", "error", "timeout"} for c in checks
    ):
        raise ValueError("incomplete public grades")
    return checks


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    print(json.dumps(grade(args.cache), indent=2))
