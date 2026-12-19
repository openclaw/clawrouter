"""Score Taipy viewer recordings or compare one against a fresh component run."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

from outcome import grade, same_value

HERE = Path(__file__).resolve().parent
PROGRAMS = (
    "parent",
    "direct",
    "reference",
    "direct-ui-new-adapter",
    "reference-ui-old-adapter",
)
RELEASED = PROGRAMS[:3]


def read_recordings(root=HERE):
    manifest = json.loads((root / "run.json").read_bytes())
    for filename, digest in manifest["fixture_sha256"].items():
        if hashlib.sha256((root / filename).read_bytes()).hexdigest() != digest:
            raise ValueError(f"recording changed: {filename}")
    cases = {c["id"]: c for c in json.loads((root / "cases.json").read_bytes())}
    observed = {program: {} for program in PROGRAMS}
    for line in (root / "observations.jsonl").read_text().splitlines():
        row = json.loads(line)
        program, case = row["program"], row["id"]
        if case not in cases or case in observed[program]:
            raise ValueError(f"unexpected or duplicate case: {program} {case}")
        correct_suite = "authors" if case == "astra-preservation" else "grid"
        if row["suite"] != correct_suite:
            raise ValueError(f"unexpected suite: {program} {case}")
        observed[program][case] = row
    for program in PROGRAMS:
        expected = (
            set(cases) if program in RELEASED else set(cases) - {"astra-preservation"}
        )
        if set(observed[program]) != expected:
            raise ValueError(f"incomplete recording: {program}")
    return manifest, cases, observed


def score_released(rows):
    outcomes = {
        program: {"FAIL_TO_PASS": [], "PASS_TO_PASS": []} for program in RELEASED
    }
    seen = set()
    for row in rows:
        node = row["node"]
        if node in seen:
            raise ValueError(f"duplicate pytest node: {node}")
        seen.add(node)
        for program in RELEASED:
            if row[program] not in ("passed", "failed"):
                raise ValueError(f"ungraded pytest node: {node}")
            outcomes[program][row["group"]].append(row[program] == "passed")
    return {
        p: {group: sum(passes) for group, passes in result.items()}
        for p, result in outcomes.items()
    }


def replay(root=HERE):
    manifest, cases, observed = read_recordings(root)
    with (root / "released.csv").open(newline="") as stream:
        released = score_released(csv.DictReader(stream))
    result = {}
    for program, rows in observed.items():
        grid = [row for row in rows.values() if row["suite"] == "grid"]
        grades = [grade(cases[row["id"]], row) for row in grid]
        clicked = [g for row, g in zip(grid, grades, strict=True) if row["valueField"]]
        result[program] = {
            "display": sum(g["display"] for g in grades),
            "edit_behavior": sum(g["edit_behavior"] for g in grades),
            "both": sum(all(g.values()) for g in grades),
            "clicks": len(clicked),
            "correct_after_click": sum(g["edit_behavior"] for g in clicked),
        }
        if program in RELEASED:
            result[program]["released"] = released[program]
            case = "astra-preservation"
            result[program][case] = grade(cases[case], rows[case])
    return {
        "programs": result,
        "tariff_micros": sum(r["costMicros"] for r in manifest["issued_calls"]),
    }


def verify(program, checkout, frontend_runtime):
    import os
    import subprocess
    import sys
    import tempfile

    manifest, cases, recorded = read_recordings()
    for filename, digest in manifest["module_sha256"][program].items():
        if hashlib.sha256((checkout / filename).read_bytes()).hexdigest() != digest:
            raise ValueError(f"wrong {program} source: {filename}")
    program_rows = recorded[program]
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        cases_file = work / "cases.json"
        inputs = work / "payloads.json"
        cases_file.write_text(json.dumps([cases[key] for key in program_rows]))
        env = {**os.environ, "HOME": tmp, "TMPDIR": tmp}
        args = [
            sys.executable,
            "-I",
            "-B",
            str(HERE / "adapter_probe.py"),
            str(checkout.resolve()),
            str(cases_file),
            str(inputs),
        ]
        subprocess.run(args, cwd=tmp, env=env, stdout=subprocess.DEVNULL, check=True)
        requests = json.loads(inputs.read_bytes())
        output = subprocess.check_output(
            [
                "node",
                str(HERE / "viewer_probe.cjs"),
                str(checkout.resolve()),
                str(frontend_runtime.resolve()),
                str(inputs),
            ],
            text=True,
            cwd=tmp,
            env=env,
        )
    for payload, row in zip(requests, json.loads(output), strict=True):
        key = payload["id"]
        expected = program_rows[key]
        full = dict(
            row, program=program, suite=expected["suite"], payload=payload["payload"]
        )
        if not same_value(full, expected):
            raise ValueError(f"fresh component observation differs: {program} {key}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", choices=PROGRAMS)
    parser.add_argument("--checkout", type=Path)
    parser.add_argument("--frontend-runtime", type=Path)
    args = parser.parse_args()
    if any((args.verify, args.checkout, args.frontend_runtime)):
        if not all((args.verify, args.checkout, args.frontend_runtime)):
            parser.error("--verify requires --checkout and --frontend-runtime")
        verify(args.verify, args.checkout, args.frontend_runtime)
    print(json.dumps(replay(), indent=2))
