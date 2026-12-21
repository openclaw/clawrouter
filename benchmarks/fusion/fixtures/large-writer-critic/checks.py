"""Execute a candidate against pinned reference behavior, outside the model process."""

import json
import os
import resource
import shutil
import subprocess
import tempfile
from pathlib import Path

from tasks import HERE, PUBLIC, hidden

EVALUATOR = (HERE / "evaluate.mjs").read_bytes()
DENO_OPTIONS = [
    "--no-lock",
    "--no-config",
    "--no-npm",
    "--no-remote",
    "--no-prompt",
    "--deny-read",
    "--deny-write",
    "--deny-run",
    "--deny-net",
    "--deny-env",
    "--deny-sys",
    "--deny-ffi",
    "--deny-import",
    "--v8-flags=--max-old-space-size=96",
]


def limits():
    resource.setrlimit(resource.RLIMIT_FSIZE, (16 << 20, 16 << 20))
    resource.setrlimit(resource.RLIMIT_CPU, (3, 4))


def execute(source, inputs, module_format):
    deno = shutil.which("deno")
    if not deno:
        raise FileNotFoundError("deno")
    with tempfile.TemporaryDirectory() as cache, tempfile.TemporaryFile() as stdout:
        # Each long-running acquisition uses the verifier bytes it started with.
        script = Path(cache) / "evaluate.mjs"
        script.write_bytes(EVALUATOR)
        try:
            proc = subprocess.run(
                [
                    deno,
                    "run",
                    "--no-code-cache",
                    *DENO_OPTIONS,
                    str(script),
                ],
                input=json.dumps(
                    {"source": source, "format": module_format, "inputs": inputs}
                ).encode(),
                env={
                    "PATH": os.defpath,
                    "DENO_NO_UPDATE_CHECK": "1",
                    "DENO_DIR": cache,
                },
                stdout=stdout,
                stderr=subprocess.DEVNULL,
                timeout=6,
                check=False,
                preexec_fn=limits,
            )
            if proc.returncode or stdout.tell() > 131072:
                return None
            stdout.seek(0)
            result = json.load(stdout)
            if not isinstance(result, list) or len(result) != len(inputs):
                return None
            return result
        except (subprocess.TimeoutExpired, ValueError, UnicodeError):
            return None


def qualify(sources):
    checks = {}
    for name, versions in sources.items():
        groups = {"public": PUBLIC[name], "hidden": hidden(name)}
        all_inputs = [
            json.dumps(args, sort_keys=True, ensure_ascii=False)
            for inputs in groups.values()
            for args in inputs
        ]
        if len(all_inputs) != len(set(all_inputs)):
            raise ValueError("duplicate check input: " + name)
        module_format = "commonjs" if name == "ms" else "esm"
        entry = {}
        for group, inputs in groups.items():
            expected = execute(versions["fixed"], inputs, module_format)
            before = execute(versions["parent"], inputs, module_format)
            if expected is None or before is None or before == expected:
                raise ValueError(
                    f"{name} {group} does not distinguish the pinned repair"
                )
            entry[group] = {
                "inputs": inputs,
                "expected": expected,
                "format": module_format,
            }
        checks[name] = entry
    return checks


def same_json(left, right):
    if type(left) in (int, float) and type(right) in (int, float):
        return left == right
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(
            same_json(left[k], right[k]) for k in left
        )
    if isinstance(left, list):
        return len(left) == len(right) and all(
            same_json(a, b) for a, b in zip(left, right, strict=True)
        )
    return left == right


def grade(source, check):
    actual = (
        execute(source, check["inputs"], check["format"])
        if source is not None
        else None
    )
    if actual is None:
        return {
            "passed": 0,
            "total": len(check["inputs"]),
            "executable": False,
            "first_failure": None,
        }
    failures = [
        i
        for i, (got, want) in enumerate(zip(actual, check["expected"], strict=True))
        if not same_json(got, want)
    ]
    i = failures[0] if failures else None
    return {
        "passed": len(actual) - len(failures),
        "total": len(actual),
        "executable": True,
        "first_failure": None
        if i is None
        else {
            "input": check["inputs"][i],
            "expected": check["expected"][i],
            "actual": actual[i],
        },
    }
