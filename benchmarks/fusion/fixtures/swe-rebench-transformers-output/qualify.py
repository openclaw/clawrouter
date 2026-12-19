"""Re-run the captured CPU behaviors and all 17 upstream labels for a pinned archive."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

from field_probe import added_names

HERE = Path(__file__).resolve().parent
SUBJECT = Path("src/transformers/utils/generic.py")


def apply(repo, patch):
    if patch:
        subprocess.run(
            ["git", "apply", "--no-index", "--whitespace=nowarn", "-"],
            cwd=repo,
            input=patch,
            text=True,
            check=True,
        )


def discover_names(original, patches, root):
    sources = []
    for arm in ("direct", "fresh"):
        dest = root / arm / SUBJECT
        dest.parent.mkdir(parents=True)
        dest.write_text(original)
        apply(root / arm, patches[arm])
        sources.append(dest.read_text())
    return added_names(original, sources)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("actor")
    args = parser.parse_args()
    run = json.loads((HERE / "run.json").read_text())
    patches = json.loads((HERE / "patches.json").read_text())
    released = json.loads((HERE / "upstream.json").read_text())
    if args.actor not in patches:
        parser.error("unknown program")
    checks = json.loads((HERE / "observations.json").read_text())[args.actor]
    with args.archive.open("rb") as stream:
        if (
            hashlib.file_digest(stream, "sha256").hexdigest()
            != run["source_archive_sha256"]
        ):
            parser.error("source archive digest mismatch")
    with tempfile.TemporaryDirectory() as path:
        root = Path(path)
        with tarfile.open(args.archive) as tar:
            tar.extractall(root / "source", filter="data")
        (repo,) = (root / "source").iterdir()
        names = discover_names((repo / SUBJECT).read_text(), patches, root)
        apply(repo, patches[args.actor])
        apply(repo, released["test_patch"])
        home = root / "home"
        home.mkdir()
        env = {
            "HOME": str(home),
            "TMPDIR": str(home),
            "HF_HOME": str(home),
            "HF_HUB_OFFLINE": "1",
            "OMP_NUM_THREADS": "1",
            "OPENBLAS_NUM_THREADS": "1",
            "PATH": os.pathsep.join((str(Path(sys.executable).parent), os.defpath)),
            "LANG": "C.UTF-8",
        }
        bootstrap = "import sys,pathlib; sys.path[:0]=[str(pathlib.Path.cwd()/'src'),str(pathlib.Path.cwd())];"

        def child(code, *args):
            return subprocess.run(
                [sys.executable, "-I", "-B", "-c", bootstrap + code, *map(str, args)],
                check=False,
                env=env,
                cwd=repo,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                timeout=180,
            )

        observed = root / "observed.json"
        collect = (
            "import json;sys.path.insert(0,sys.argv[1]);import replay,output_probe,field_probe,transfer_probe;"
            "root=pathlib.Path.cwd();names=json.loads(sys.argv[2]);"
            "r={s:output_probe.exercise(root,c) for s,c in replay.behavior_suites().items()};"
            "r['names']=field_probe.exercise(root,names);r['transfer']=transfer_probe.exercise(root,names);"
            "pathlib.Path(sys.argv[3]).write_text(json.dumps(replay.compact(r)))"
        )
        obs = child(collect, HERE, json.dumps(names), observed)
        if obs.returncode:
            raise RuntimeError(obs.stdout[-2000:])
        actual = json.loads(observed.read_bytes())
        if actual != checks:
            raise ValueError(
                f"{args.actor}: mismatched live behavior in {[s for s in checks if actual.get(s) != checks[s]]}"
            )
        native = child(
            "import pytest;sys.exit(pytest.main(sys.argv[1:]))",
            "--no-header",
            "-rA",
            "--tb=line",
            "--color=no",
            "-p",
            "no:cacheprovider",
            "tests/utils/test_generic.py",
        )
        outcomes = {
            name: result.lower()
            for result, name in re.findall(
                r"^(PASSED|FAILED|SKIPPED|ERROR) (tests/[^\s]+)",
                native.stdout,
                re.MULTILINE,
            )
        }
        expected = {label: row[args.actor] for label, row in released["labels"].items()}
        if (
            native.returncode not in (0, 1)
            or outcomes != expected
            or (native.returncode == 0) != all(v == "passed" for v in expected.values())
        ):
            raise RuntimeError(
                f"{args.actor}: released outcomes differ\n{native.stdout[-2000:]}"
            )
        print(
            f"{args.actor}: {sum(map(len, checks.values()))} behavioral cases and {len(expected)} released outcomes reproduced"
        )


if __name__ == "__main__":
    main()
