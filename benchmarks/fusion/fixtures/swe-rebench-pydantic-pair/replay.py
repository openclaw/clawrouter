"""Replay the model repairs for jsonargparse-667 inside the cached evaluator image."""

import argparse
from collections import Counter
import contextlib
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile


FIXTURE = Path(__file__).resolve().parent
BASE = "2a4454abfb15172029fba222a69bd3c86164181a"
TEST_FILE = "jsonargparse_tests/test_dataclass_like.py"
UNION_TEST = TEST_FILE + "::test_class_path_union_mixture_dataclass_and_class"


def check(value, expected):
    if hashlib.sha256(value.encode()).hexdigest() != expected:
        raise ValueError("input differs from the frozen benchmark")


def inputs(row):
    if row["instance_id"] != "omni-us__jsonargparse-667" or row["base_commit"] != BASE:
        raise ValueError("unexpected issue or source")
    check(row["problem_statement"], "8e0d7b95408b686740956311aae008efcf75c89f50775e647fed13dce3241f47")
    example, = re.findall(r"^```py\n(.*?)\n```$", row["problem_statement"].replace("\r\n", "\n"), re.M | re.S)
    example += "\n"
    check(example, "6e02d8cca824b8fceca4efa8c030bc3978487e5548fe8f507202399cb4be7952")
    check(row["patch"], "9e8277ec50a28eb7293231566197d1f5eb85b97bc93d580c2193029f299fb222")
    check(row["test_patch"], "25dedc1ee792509d8e2af340067657e96935b13eb4965772329068db4c71bbfc")
    groups = [row[k] for k in ("FAIL_TO_PASS", "PASS_TO_PASS")]
    groups = [json.loads(x) if isinstance(x, str) else x for x in groups]
    check(json.dumps(groups, separators=(",", ":")), "9cca05b4e9ca8ce52eca4ee9ee3d8473e143fc5824644d106ceb16c3fc4c6694")
    return example, groups


def cli_cases():
    scores = {"public": {}, "held": {}, "invalid_tag_observations": {}}
    for tag in ("ping", "pong", "unlisted"):
        for form in ("json", "dot"):
            args = ["--model", json.dumps({"type": tag})] if form == "json" else ["--model.type", tag]
            result = subprocess.run([sys.executable, "-B", "issue_example.py", *args],
                                    capture_output=True, text=True, timeout=30)
            if tag == "unlisted":
                err = result.stderr
                scores["invalid_tag_observations"][form] = {
                    "exit": result.returncode, "stdout_empty": not result.stdout.strip(),
                    "diagnostic": err.partition("error: ")[2].strip(),
                }
                tagged = "union_tag_invalid" in err or all(text in err for text in (
                    "Does not validate against any of the Union subtypes", 'Parser key "type"', "PingTask", "PongTask"))
                passed = result.returncode == 2 and not result.stdout.strip() and "unlisted" in err and tagged
            else:
                passed = result.returncode == 0 and result.stdout.strip() == f"type='{tag}'"
            scores["public" if tag == "ping" else "held"][f"{tag}_{form}"] = passed
    return scores


def parser_contract(example):
    # Post hoc diagnostic from the registered test. Keep the frozen CLI grade separate.
    expanded = example.replace('type: Literal["ping"] = "ping"', 'type: Literal["ping"] = "ping"\n    attr: str = ""')
    if expanded == example:
        raise ValueError("the diagnostic requires the original PingTask")
    Path("contract_types.py").write_text(expanded)
    code = """import json, sys
from contract_types import PingTask, PongTask, Task
from jsonargparse import ArgumentParser, Namespace
tag = sys.argv[1]
parser = ArgumentParser()
parser.add_argument("--model", type=Task)
flags = ["--model.type=" + tag]
expected = {"type": tag}
if tag == "ping":
    flags.append("--model.attr=abc")
    expected["attr"] = "abc"
result = {"parse": False, "namespace": None, "instantiate": None}
try:
    cfg = parser.parse_args(flags)
    result["parse"] = True
    result["namespace"] = cfg.model == Namespace(**expected)
    result["instantiate"] = isinstance(parser.instantiate_classes(cfg).model, {"ping": PingTask, "pong": PongTask}[tag])
except (SystemExit, ValueError, TypeError, AttributeError):
    pass
print(json.dumps(result))
"""
    result = {}
    for tag in ("pong", "ping"):
        run = subprocess.run([sys.executable, "-B", "-c", code, tag],
                             text=True, capture_output=True, timeout=30, check=True)
        result[tag] = json.loads(run.stdout)
    return result


class Registry:
    def __init__(self):
        self.collected = {}
        self.phases = {}

    def pytest_collection_finish(self, session):
        for item in session.items:
            self.collected[item.nodeid] = dict(item.callspec.indices) if hasattr(item, "callspec") else {}

    def pytest_runtest_logreport(self, report):
        self.phases.setdefault(report.nodeid, {})[report.when] = report.outcome

    def resolve(self, name):
        if name in self.collected:
            return name
        # These two parameter labels changed between pytest environments.
        for index in (0, 1):
            if name == f"{UNION_TEST}[union_type{index}]":
                alias = f"{UNION_TEST}[Union{index}]"
                if self.collected.get(alias) == {"union_type": index}:
                    return alias
        # The frozen registry cuts four Pydantic parameter IDs at the first space.
        if name.startswith(TEST_FILE + "::TestPydantic::test_pydantic_types[") and name.endswith(","):
            matches = [node for node in self.collected if node.startswith(name + " ")]
            if len(matches) == 1:
                return matches[0]
        raise ValueError(f"cannot uniquely identify registered case {name!r}")

    def score(self, names):
        counts = Counter()
        for name in names:
            phases = self.phases.get(name, {})
            if "failed" in phases.values():
                counts["failed"] += 1
            elif "skipped" in phases.values():
                counts["skipped"] += 1
            elif all(phases.get(k) == "passed" for k in ("setup", "call", "teardown")):
                counts["passed"] += 1
            else:
                raise ValueError(f"incomplete execution for {name!r}")
        return counts


def registered(groups):
    import pytest
    import jsonargparse
    if Path(jsonargparse.__file__).resolve() != Path.cwd() / "jsonargparse/__init__.py":
        raise ValueError("pytest would import a different source tree")
    registry = Registry()
    with tempfile.TemporaryFile(mode="w+") as log, contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
        rc = pytest.main(["-q", "-p", "no:cacheprovider", TEST_FILE], plugins=[registry])
        if int(rc) not in (0, 1):
            log.seek(0)
            raise RuntimeError(f"pytest exited {rc}: {log.read()[-1000:]}")
    fixes, keep = ([registry.resolve(n) for n in group] for group in groups)
    if len(set(fixes + keep)) != 69:
        raise ValueError("registry did not identify 69 distinct cases")
    return {"fix": registry.score(fixes), "preservation": registry.score(keep)}


def apply(patch):
    if patch:
        subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", "-"],
                       input=patch, text=True, check=True)


def main():
    patches = json.loads(Path(__file__).with_name("patches.json").read_text())
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", type=Path)
    parser.add_argument("repo", type=Path)
    parser.add_argument("candidate", choices=["parent", "reference", *patches])
    args = parser.parse_args()
    row = json.loads(args.task.read_text())
    example, groups = inputs(row)
    repo = args.repo.resolve()
    with tempfile.TemporaryDirectory() as work, tempfile.TemporaryFile(dir=work) as archive:
        subprocess.run(["git", "-c", f"safe.directory={repo}", "-C", repo, "archive", BASE],
                       stdout=archive, check=True)
        archive.seek(0)
        subprocess.run(["tar", "-xf", "-", "-C", work], stdin=archive, check=True)
        with contextlib.chdir(work):
            apply({"parent": "", "reference": row["patch"], **patches}[args.candidate])
            Path("issue_example.py").write_text(example)
            scores = cli_cases()
            scores["posthoc_parser_contract"] = parser_contract(example)
            grid = subprocess.run([sys.executable, "-B", "-c", (FIXTURE / "round_trip.py").read_text()],
                                  capture_output=True, text=True, check=True, timeout=60)
            scores["posthoc_round_trip"] = json.loads(grid.stdout)
            apply(row["test_patch"])
            sys.path.insert(0, str(Path.cwd()))
            scores["registry"] = registered(groups)
    print(json.dumps({"candidate": args.candidate, **scores}, sort_keys=True))


if __name__ == "__main__":
    main()
