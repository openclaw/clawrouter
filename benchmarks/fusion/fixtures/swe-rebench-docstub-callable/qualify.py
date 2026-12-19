"""Execute the frozen programs and verify the receipts against a digest-pinned source archive."""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from collections import Counter
from pathlib import Path

import cases
import consumer
import oracle
import replay


def run(args, cwd, *, check=False, **kwargs):
    return subprocess.run(
        args,
        cwd=cwd,
        text=True,
        capture_output=True,
        timeout=180,
        check=check,
        **kwargs,
    )


def probe(repo, expressions, work):
    inputs, output = work / "expressions.json", work / "observed.json"
    inputs.write_text(json.dumps(expressions))
    output.unlink(missing_ok=True)
    run(
        [sys.executable, "-I", "-B", replay.ROOT / "observe.py", repo, inputs, output],
        work,
        check=True,
    )
    return json.loads(output.read_bytes())


def expected(repo, expressions, work):
    labels = oracle.labels(expressions)
    if any(value is None for value in labels.values()):
        raise ValueError("frozen expression outside the registered grammar")
    names = sorted(
        {
            name
            for text, accepted in labels.items()
            if accepted
            for name in oracle.symbols(text)
        }
    )
    leaves = probe(repo, names, work)
    result = {}
    for text, accepted in labels.items():
        if not accepted:
            result[text] = {"rejected": True}
            continue
        symbols = oracle.symbols(text)
        renames = {name: leaves[name]["value"] for name in symbols}
        result[text] = {
            "ast": oracle.canonical(text, renames),
            "imports": sorted(
                {item for name in symbols for item in leaves[name]["imports"]}
            ),
        }
    return result


def failures(observed, wanted):
    failed = []
    for text, expected_row in wanted.items():
        row = observed[text]
        if "ast" in expected_row and "value" in row:
            row = {"ast": oracle.canonical(row["value"]), "imports": row["imports"]}
        if row != expected_row:
            failed.append(text)
    return sorted(failed)


def grade_log(log, selectors):
    # SWE-bench parse_log_pytest uses the second whitespace-delimited token as the label.
    # Keep the raw pytest counts too: several parametrized names share a prefix.
    outcomes, raw = {}, Counter()
    for status, selector in re.findall(
        r"^(PASSED|FAILED|SKIPPED|ERROR|XFAIL) (tests/\S+)", log, re.MULTILINE
    ):
        raw[status] += 1
        outcomes[selector] = status
    absent = set(selectors) - outcomes.keys()
    if absent:
        raise ValueError(f"missing {len(absent)} released labels")
    return sorted(key for key in selectors if outcomes[key] != "PASSED"), dict(raw)


def apply(repo, patch, include=None):
    if patch:
        args = ["git", "apply", "--no-index", "--whitespace=nowarn"]
        if include:
            args.append("--include=" + include)
        run([*args, "-"], repo, input=patch, check=True)


def qualification(archive):
    run_info, upstream = replay.read("run.json"), replay.read("upstream.json")
    if hashlib.sha256(archive.read_bytes()).hexdigest() != run_info["archive_sha256"]:
        raise ValueError("wrong upstream archive")
    patches, records = replay.read("patches.json"), replay.read("observations.json")
    replay.replay()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp).resolve()
        extracted = work / "base"
        with tarfile.open(archive) as bundle:
            bundle.extractall(extracted, filter="data")
        (base,) = extracted.iterdir()
        run(
            [
                sys.executable,
                "-I",
                "-B",
                "-m",
                "setuptools_scm",
                "--force-write-version-files",
            ],
            base,
            env={**os.environ, "SETUPTOOLS_SCM_PRETEND_VERSION": "0.0.0"},
            check=True,
        )
        selected = replay.selection_inputs(run_info)
        all_python = list(
            dict.fromkeys([*selected, *cases.HIDDEN, *cases.NATURAL.values()])
        )
        gold = expected(base, all_python, work)
        groups = {
            "selection": {s: gold[s] for s in selected},
            "hidden": {s: gold[s] for s in cases.HIDDEN},
            "natural": {s: gold[target] for s, target in cases.NATURAL.items()},
        }
        diagnosis = replay.read("shape_diagnosis.json")
        selectors = upstream["FAIL_TO_PASS"] + upstream["PASS_TO_PASS"]
        for actor, patch in patches.items():
            with tempfile.TemporaryDirectory(dir=work) as folder:
                actor_dir = Path(folder)
                repo = actor_dir / "docstub"
                shutil.copytree(base, repo)
                apply(repo, patch, "src/*")
                expressions = list(
                    dict.fromkeys(s for group in groups.values() for s in group)
                )
                rows = probe(
                    repo,
                    list(dict.fromkeys(expressions + diagnosis["inputs"])),
                    actor_dir,
                )
                if actor in diagnosis["accepted"]:
                    parsed = [s for s in diagnosis["inputs"] if "value" in rows[s]]
                    if parsed != diagnosis["accepted"][actor]:
                        raise ValueError(
                            f"{actor}: post-release grammar observations differ"
                        )
                probe_failures = {
                    name: failures(rows, wanted) for name, wanted in groups.items()
                }
                cli = consumer.check(repo, actor_dir / "client")
                apply(repo, upstream["test_patch"])
                boot = (
                    "import pathlib,sys; p=pathlib.Path.cwd(); sys.path[:0]=[str(p/'src'),str(p)];"
                    "import docstub,pytest; assert pathlib.Path(docstub.__file__).is_relative_to(p/'src');"
                    "sys.exit(pytest.main(sys.argv[1:]))"
                )
                test = run(
                    [sys.executable, "-I", "-B", "-c", boot, *upstream["pytest_args"]],
                    repo,
                )
                if test.returncode not in (0, 1):
                    raise RuntimeError(
                        f"pytest failed to run for {actor}: {test.returncode}"
                    )
                failed_selectors, raw = grade_log(test.stdout, selectors)
                actual = {
                    "probe_failures": probe_failures,
                    "cli": cli,
                    "failed_selectors": failed_selectors,
                    "raw_status": raw,
                }
                for key, value in actual.items():
                    if value != records[actor][key]:
                        raise ValueError(f"{actor} {key} differs: {value!r}")
                print(
                    f"{actor}: {raw}; {len(failed_selectors)} failed released selectors",
                    flush=True,
                )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    qualification(parser.parse_args().archive.resolve())
