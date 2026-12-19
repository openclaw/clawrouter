"""Replay a frontier writer and its scope reviewer on pinned unyt source."""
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


def digest(data):
    return hashlib.sha256(data).hexdigest()


def run_inputs(root, specs):
    return json.loads(subprocess.check_output(
        [sys.executable, "-I", "-B", HERE / "observe.py", root, specs], text=True, timeout=90,
    ))


def escalate(parent, draft):
    if parent["input"] != draft["input"]:
        raise ValueError("cannot compare observations from different inputs")
    if draft["expected_error"] or draft["passed"]:
        return False
    observed_class = draft["actual"].get("quantity")
    wrong_class = observed_class is not None and observed_class != (draft["expected_shape"] == [])
    return wrong_class or parent["passed"]


def grade_matrix(rows):
    scores = {}
    for row in rows:
        kinds = scores.setdefault(row["input"]["route"], {})
        kind = "invalid_axis" if row["expected_error"] else "scalar" if row["expected_shape"] == [] else "array"
        score = kinds.setdefault(kind, [0, 0])
        score[0] += row["passed"]
        score[1] += 1
    return scores


def replay(archive, release_row):
    case = json.loads((HERE / "case.json").read_text())
    with tempfile.TemporaryDirectory() as tmp, archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != case["archiveSha256"]:
            raise ValueError("source archive digest mismatch")
        stream.seek(0)
        with tarfile.open(fileobj=stream, mode="r:gz") as tar:
            tar.extractall(tmp, filter="data")
        root = Path(tmp) / ("unyt-" + case["base"])
        source = root / "unyt/array.py"
        parent = source.read_bytes()
        if digest(parent) != case["sourceSha256"]["parent"]:
            raise ValueError("unexpected parent source")
        env = {**os.environ, "GIT_CEILING_DIRECTORIES": tmp}
        edit = case["writerEdit"]
        if edit["path"] != "unyt/array.py" or edit["start"] != edit["end"]:
            raise ValueError("unexpected writer edit")
        lines = parent.splitlines(keepends=True)
        index = edit["start"] - 1
        if lines[index] != b"    def __getitem__(self, item):\n":
            raise ValueError("writer anchor mismatch")
        lines[index] = (edit["replace"] + "\n").encode()
        draft = b"".join(lines)
        if digest(draft) != case["sourceSha256"]["direct"]:
            raise ValueError("unexpected writer source")

        public = {}
        nominations = {}
        for name, program in [("parent", parent), ("direct", draft)]:
            source.write_bytes(program)
            public[name] = run_inputs(root, "public")
            nominations[name], = run_inputs(root, json.dumps([case["nomination"]]))
        trigger = escalate(nominations["parent"], nominations["direct"])
        result = {"public": {k: [r["passed"] for r in v] for k, v in public.items()},
                  "reviewer_trigger": trigger}
        if trigger or not all(result["public"]["direct"]):
            raise ValueError("could not reproduce the sealed selection")

        # Development comparison. Carry the original public input to every listed sibling.
        seed = public["parent"][0]["input"]
        siblings = [dict(seed, route=route) for route in ("numpy", "dask")]
        observations = {}
        result["matrix"] = {}
        matrices = {}
        for name, program in [("parent", parent), ("direct", draft)]:
            source.write_bytes(program)
            observations[name] = run_inputs(root, json.dumps(siblings))
            matrices[name] = run_inputs(root, "matrix")
            result["matrix"][name] = grade_matrix(matrices[name])
        result["sibling_observations"] = {
            name: {row["input"]["route"]: row["actual"] for row in rows}
            for name, rows in observations.items()
        }
        result["nomination_observations"] = {name: row["actual"] for name, row in nominations.items()}
        result["sibling_triggers"] = [
            draft_row["input"]["route"]
            for original, draft_row in zip(observations["parent"], observations["direct"], strict=True)
            if escalate(original, draft_row)
        ]
        pairs = list(zip(matrices["parent"], matrices["direct"], strict=True))
        if any(p["input"] != d["input"] for p, d in pairs):
            raise ValueError("matrix input mismatch")
        if any(p != d for p, d in pairs if p["input"]["route"] == "dask"):
            raise ValueError("Dask observations changed between programs")
        result["gained"] = sum(d["passed"] and not p["passed"] for p, d in pairs)
        result["regressed"] = sum(p["passed"] and not d["passed"] for p, d in pairs)
        if release_row:
            row = json.loads(release_row.read_text())
            labels = [row["FAIL_TO_PASS"], row["PASS_TO_PASS"]]
            if (row["instance_id"] != case["instance"] or row["base_commit"] != case["base"]
                    or digest(row["test_patch"].encode()) != case["testPatchSha256"]
                    or digest(json.dumps(labels).encode()) != case["labelsSha256"]):
                raise ValueError("released row mismatch")
            subprocess.run(["git", "apply", "--no-index", "-"], cwd=root, env=env,
                           text=True, input=row["test_patch"], check=True)
            grades = {}
            for name, program in [("parent", parent), ("direct", draft)]:
                source.write_bytes(program)
                output = Path(tmp) / f"{name}.json"
                subprocess.run([sys.executable, "-I", "-B", HERE / "release_grade.py",
                                release_row.resolve(), output], cwd=root,
                               env={**env, "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1", "PYTEST_ADDOPTS": ""},
                               stdout=sys.stderr, check=True, timeout=180)
                grades[name] = json.loads(output.read_text())
            result["release"] = grades
        expected = json.loads((HERE / "expected.json").read_text())
        if not release_row:
            expected.pop("release")
        if result != expected:
            raise ValueError(f"replay differs from recorded results: {result}")
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--release-row", type=Path)
    args = parser.parse_args()
    print(json.dumps(replay(args.archive, args.release_row), indent=2))
