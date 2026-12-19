"""Select between two archived repairs using only observations from the issue."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent


def checked(path, digest):
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"unexpected bytes for {path.name}")
    return path


def observe(issue, source, python):
    result = subprocess.run(
        [python, "-B", HERE / "observe.py", issue.split("-")[-1], source],
        env={**os.environ, "PYTHONHASHSEED": "0"}, capture_output=True, timeout=45,
        check=True,
    )
    return json.loads(result.stdout)


def select(parent, opus, gpt):
    if opus is None or gpt is None:
        return "opus"
    opus_ok = opus["controls"] == parent["controls"]
    gpt_ok = gpt["controls"] == parent["controls"]
    if gpt_ok and (not opus_ok or sum(gpt["targets"]) > sum(opus["targets"])):
        return "gpt"
    return "opus"


def run(folder, python):
    pins = json.loads((HERE / "inputs.json").read_text())
    decisions = {}
    for issue, pin in pins.items():
        archive = checked(folder / (issue + ".tar.gz"), pin["source_sha256"])
        patches = {model: checked(folder / f"{issue}.{model}.diff", digest)
                   for model, digest in pin["patch_sha256"].items()}
        observations = {}
        for model in ("parent", "opus", "gpt"):
            with tempfile.TemporaryDirectory() as temp:
                with tarfile.open(archive) as tar:
                    tar.extractall(temp, filter="data")
                source = Path(temp) / ("sympy-" + pin["base"])
                try:
                    if model != "parent":
                        subprocess.run(
                            ["git", "apply", "--whitespace=nowarn", patches[model]],
                            cwd=source, env={**os.environ, "GIT_CEILING_DIRECTORIES": temp},
                            capture_output=True, check=True, timeout=30,
                        )
                    observations[model] = observe(issue, source, python)
                except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
                    if model == "parent":
                        raise
                    observations[model] = None
        decisions[issue] = {**observations, "selected": select(**observations)}
    return decisions


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path, help="directory containing the pinned archives and patches")
    parser.add_argument("--python", default=sys.executable, help="Python for importing historical SymPy")
    args = parser.parse_args()
    print(json.dumps(run(args.inputs.resolve(), args.python), indent=2, ensure_ascii=False))
