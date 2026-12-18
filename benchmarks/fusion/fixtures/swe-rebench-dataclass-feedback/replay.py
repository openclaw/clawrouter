"""Replay the frozen jsonargparse dataclass case inside its evaluator environment."""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from xml.etree import ElementTree


BASE = "a2c72c1b46af12bbf9998bab330e0e4f62cd5e88"
VISIBLE = "test_dataclass_optional_dict_attribute"
PARENT_FILES = [f"jsonargparse_tests/test_{name}.py" for name in ("dataclasses", "subclasses", "typehints")]


def check_hash(text, expected):
    if hashlib.sha256(text.encode()).hexdigest() != expected:
        raise ValueError("content differs from the frozen task")


def inputs(row):
    if row["instance_id"] != "omni-us__jsonargparse-839" or row["base_commit"] != BASE:
        raise ValueError("unexpected task or source revision")
    example, = re.findall(r"```python\s*\n(.*?)\n```", row["problem_statement"], re.S)
    example += "\n"
    check_hash(example, "46fc500dd838268419eda94af67f18ac8b12753598a132ab616988c7fe23f6e1")
    check_hash(row["patch"], "e33216c2caba024af0cce148b21afb28641c5ec62874349f3e03ec67066e7336")
    check_hash(row["test_patch"], "fe9aa27e3736df8f95794f45ae7dace550660ba836d298df1200752e01e4e75f")
    nodes = [row[g] for g in ("FAIL_TO_PASS", "PASS_TO_PASS")]
    nodes = [json.loads(x) if isinstance(x, str) else x for x in nodes]
    check_hash(json.dumps(nodes, separators=(",", ":"), ensure_ascii=False),
               "58d47a46c4ee3a91fee1f4b9b0589d2a61f1a94ad39c61fec7816f5415ef277f")
    return example, *nodes


def run_tests(root, report, nodes):
    command = [sys.executable, "-m", "pytest", "-p", "no:cacheprovider", "--tb=line", "-q",
               "--rootdir=.", f"--junitxml={report}", *nodes]
    run = subprocess.run(command, cwd=root, capture_output=True, text=True, timeout=240)
    if run.returncode not in (0, 1):
        raise RuntimeError(f"pytest exited {run.returncode}\n{(run.stdout + run.stderr)[-2000:]}")
    states = {}
    for case in ElementTree.parse(report).iter("testcase"):
        key = (case.attrib["classname"], case.attrib["name"])
        if key in states:
            raise ValueError(f"duplicate pytest result {key}")
        states[key] = next((tag for tag in ("error", "failure", "skipped") if case.find(tag) is not None), "passed")
    if not states:
        raise ValueError("empty pytest report")
    return states


def apply(root, patch):
    if patch:
        subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", "-"],
                       input=patch, cwd=root, text=True, check=True)


def replay(repo, row, patch):
    example, fix, keep = inputs(row)
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        root = work / "repo"
        root.mkdir()
        with tempfile.TemporaryFile(dir=work) as archive:
            subprocess.run(["git", "-c", f"safe.directory={repo}", "-C", repo, "archive", BASE],
                           stdout=archive, check=True)
            archive.seek(0)
            subprocess.run(["tar", "-xf", "-", "-C", root], stdin=archive, check=True)
        apply(root, patch)
        issue_file = "test_fusion_public_issue.py"
        (root / issue_file).write_text(example)
        issue = run_tests(root, work / "issue.xml", [issue_file])
        parents = run_tests(root, work / "parent.xml", PARENT_FILES)
        apply(root, row["test_patch"])
        fixes = run_tests(root, work / "fix.xml", fix)
        preservation = run_tests(root, work / "keep.xml", keep)
        if len(fixes) != 1 or len(preservation) != 53 or len(issue) != 2:
            raise ValueError("incomplete issue or registered test run")
        visible, = [key for key in preservation if key[1] == VISIBLE]
        return {
            "public_examples": {name: state for (_, name), state in issue.items()},
            "parent_suite": Counter(parents.values()),
            "registered_fix": Counter(fixes.values()),
            "registered_visible_preservation": preservation.pop(visible),
            "other_registered_preservation": Counter(preservation.values()),
        }


def main():
    fixture = Path(__file__).resolve().parent
    patches = json.loads((fixture / "patches.json").read_text())
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", type=Path, help="JSON row from the pinned SWE-rebench leaderboard dataset")
    parser.add_argument("repo", type=Path, help="jsonargparse Git repository containing the frozen base")
    parser.add_argument("candidate", choices=["parent", "reference", *patches])
    args = parser.parse_args()
    row = json.loads(args.task.read_text())
    patch = {"parent": "", "reference": row["patch"], **patches}[args.candidate]
    result = replay(args.repo.resolve(), row, patch)
    print(json.dumps({"candidate": args.candidate, "base": BASE, **result}, sort_keys=True))


if __name__ == "__main__":
    main()
