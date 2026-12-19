"""Replay the paired source-window experiment, or verify a patched Skrub checkout."""
import argparse
import csv
import hashlib
import importlib.util
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
PIPELINE = HERE.parent / "swe-rebench-skrub-pipeline"
GROUPS = {"FAIL_TO_PASS", "PASS_TO_PASS"}


def read_json(path):
    return json.loads(path.read_bytes())


def sha(data):
    return hashlib.sha256(data).hexdigest()


def fingerprint(value):
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return sha(encoded.encode())


def grade_labels(root, programs):
    with (PIPELINE / "released.csv").open(newline="") as stream:
        baseline = {(r["group"], r["label"]): r["grounded"] for r in csv.DictReader(stream) if r["group"] in GROUPS}
    with (root / "released.csv").open(newline="") as stream:
        reader = csv.DictReader(stream)
        if len(reader.fieldnames) != 2 + len(programs) or set(reader.fieldnames) != {"group", "label", *programs}:
            raise ValueError("released program mismatch")
        grades = {p: dict.fromkeys(GROUPS, 0) for p in programs}
        seen = set()
        for row in reader:
            key = (row["group"], row["label"])
            if key in seen or key not in baseline or baseline[key] != row["baseline"]:
                raise ValueError("unexpected or duplicate released label")
            seen.add(key)
            for program in programs:
                outcome = row[program]
                if outcome not in {"passed", "failed"}:
                    raise ValueError("invalid released status")
                grades[program][row["group"]] += outcome == "passed"
    if seen != baseline.keys():
        raise ValueError("incomplete released evaluation")
    return grades


def load_study(root=HERE):
    study = read_json(root / "study.json")
    patches = read_json(root / "patches.json")
    baseline = read_json(PIPELINE / "patches.json")["grounded"]
    programs = study["programs"]
    if patches.keys() != programs.keys() or patches.get("baseline") != "" or sha(baseline.encode()) != study["baseline_patch_sha256"]:
        raise ValueError("incorrect starting patch or attribution")
    windows = study["windows"]
    if set(windows) != {"literal", "callers"}:
        raise ValueError("missing source arm")
    for ranges in windows.values():
        if any(lo < 1 or hi < lo for lo, hi in ranges):
            raise ValueError("invalid source range")
        selected = [n for lo, hi in ranges for n in range(lo, hi + 1)]
        if len(selected) != 58 or len(set(selected)) != 58:
            raise ValueError("unmatched source line allowance")
    for name, delta in patches.items():
        if sha((baseline + delta).encode()) != programs[name]["combined_patch_sha256"]:
            raise ValueError("incorrect combined patch")
    return study, patches, baseline


def replay(root=HERE):
    study, _, _ = load_study(root)
    programs = study["programs"]
    grades = grade_labels(root, programs)
    rows = []
    draws = study["draws"]
    expected = [(i + 1, arm) for i in range(3) for arm in (("callers", "literal") if i % 2 else ("literal", "callers"))]
    if [(r["draw"], r["arm"]) for r in draws] != expected:
        raise ValueError("unmatched or missing draw")
    for draw in draws:
        name = draw["program"]
        info = programs[name]
        if (draw["edit_outcome"] == "applied") != (name != "baseline"):
            raise ValueError("incorrect starting patch fallback")
        if not 0 <= draw["cost_micros"] <= study["requests"][draw["arm"]]["reservation_micros"]:
            raise ValueError("invalid call cost")
        rows.append({
            "draw": draw["draw"], "arm": draw["arm"], "program": name,
            "standalone": len(info["standalone_passed"]), "grid": len(info["grid_passed"]),
            "fix": grades[name]["FAIL_TO_PASS"], "preserve": grades[name]["PASS_TO_PASS"],
            "cost_micros": draw["cost_micros"],
        })
    if sum(r["cost_micros"] for r in rows) != study["tariff_micros"]:
        raise ValueError("study cost mismatch")
    return rows


def load_probe(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def verify(name, checkout):
    study, _, _ = load_study()
    info = study["programs"][name]
    sources = dict(read_json(PIPELINE / "run.json")["source_sha256"]["grounded"])
    sources[study["module"]] = info["module_sha256"]
    for path, expected in sources.items():
        if sha((checkout / path).read_bytes()) != expected:
            raise ValueError(f"wrong source for {name}: {path}")
    standalone = load_probe("skrub_standalone_probe", HERE / "standalone.py").observe(checkout)
    grid_cases = [case for case in read_json(PIPELINE / "cases.json") if case["id"] not in {"shared-control", "cross-control"}]
    grid = load_probe("skrub_pipeline_probe", PIPELINE / "pipeline_probe.py").run(checkout, grid_cases)
    checks = sorted(key for key, value in standalone.items() if value["passed"])
    matched = sorted(v["id"] for v in grid if v["actual"] == v["expected"])
    if (fingerprint(standalone), checks) != (info["standalone_sha256"], info["standalone_passed"]):
        raise ValueError("standalone observations differ")
    if (fingerprint(grid), matched) != (info["grid_sha256"], info["grid_passed"]):
        raise ValueError("pipeline observations differ")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_mutually_exclusive_group()
    commands.add_argument("--patch", metavar="PROGRAM")
    commands.add_argument("--verify", metavar="PROGRAM")
    parser.add_argument("--checkout", type=Path)
    args = parser.parse_args()
    if bool(args.verify) != bool(args.checkout):
        parser.error("--verify and --checkout must be used together")
    if args.patch:
        _, patches, baseline = load_study()
        print(baseline + patches[args.patch], end="")
    else:
        if args.verify:
            verify(args.verify, args.checkout.resolve())
        print(json.dumps(replay(), indent=2))


if __name__ == "__main__":
    main()
