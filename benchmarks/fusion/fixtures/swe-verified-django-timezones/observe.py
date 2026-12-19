"""Measure one immutable source and optional archived patch in an offline test environment."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile


HERE = Path(__file__).resolve().parent


def checked(path, digest):
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"incorrect digest for {path.name}")
    return path


def observe(folder, issue, model, python):
    pin = json.loads((HERE / "inputs.json").read_bytes())[issue]
    archive = checked(folder / (issue + ".tar.gz"), pin["archive"])
    patch = None if model == "parent" else checked(folder / f"{issue}.{model}.diff", pin["patches"][model])
    with tempfile.TemporaryDirectory() as temp:
        with tarfile.open(archive) as tar:
            tar.extractall(temp, filter="data")
        src = Path(temp) / ("django-" + pin["base"])
        if patch:
            subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", patch], cwd=src, check=True,
                           env={**os.environ, "GIT_CEILING_DIRECTORIES": temp}, timeout=30)
        result = subprocess.run([python, "-s", "-B", HERE / "consumer.py", issue.split("-")[-1], src],
                                cwd=temp, check=True, capture_output=True, text=True, timeout=60)
    observed = json.loads(result.stdout)
    if {k: len(v) for k, v in observed.items()} != pin["probes"]:
        raise ValueError("incomplete observations")
    if model == "parent":
        digest = hashlib.sha256(json.dumps(observed, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        if digest != pin["parentResult"]:
            raise ValueError("parent behavior changed")
    return observed


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("issue")
    parser.add_argument("model", choices=["parent", "mini", "opus", "gpt"])
    parser.add_argument("python39")
    args = parser.parse_args()
    print(json.dumps(observe(args.folder.resolve(), args.issue, args.model, args.python39)))
