"""Replay six frontier patch combinations on the pinned upstream source archive."""

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile


HERE = Path(__file__).resolve().parent
BASE = "50579559c7957f5350a5d2408e2827b355e1017c"
ARCHIVE_SHA256 = "f9c66daf97b92b27c9bd4a38bafd8cbf8c0694e98ac3ee60926f433b3ef6d805"
PROBES = [
    HERE.parent / "ownership_probe.py", HERE.parent / "adapter_probe.py",
    HERE / "handles.py", HERE / "paths.py",
]
# Counts in the frozen run for ownership, adjacent adapters two-store lifetimes and interleaved paths.
ARMS = {
    "parent": ([], (8, 4, 6, 12)),
    "lead": (["lead"], (16, 5, 6, 12)),
    "same": (["same"], (8, 7, 15, 12)),
    "cross": (["cross"], (8, 0, 6, 12)),
    "lead_same": (["lead", "same"], (16, 8, 15, 12)),
    "lead_cross": (["lead", "cross"], (16, 0, 6, 12)),
}


def replay(archive):
    raw = archive.read_bytes()
    if hashlib.sha256(raw).hexdigest() != ARCHIVE_SHA256:
        raise ValueError("expected the pinned pyfakefs source archive")
    patches = json.loads((HERE / "patches.json").read_bytes())
    patches["lead"] = json.loads((HERE.parent / "patches.json").read_bytes())["trace"]
    results = {}
    for arm, (components, expected) in ARMS.items():
        with tempfile.TemporaryDirectory() as tmp:
            with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as source:
                source.extractall(tmp, filter="data")
            checkout = Path(tmp) / ("pyfakefs-" + BASE)
            # Ignore any enclosing repository when applying a fixture patch.
            env = {**os.environ, "GIT_CEILING_DIRECTORIES": tmp}
            for component in components:
                subprocess.run(
                    ["git", "apply", "--no-index", "-"], input=patches[component],
                    cwd=checkout, text=True, env=env, check=True,
                )
            outcomes = {}
            for script, size in zip(PROBES, (16, 8, 15, 12), strict=True):
                output = subprocess.check_output(
                    [sys.executable, "-I", "-B", script, checkout], text=True, timeout=60,
                )
                rows = json.loads(output)
                if len(rows) != size:
                    raise ValueError(f"{arm}: incomplete probe {script.name}")
                outcomes[script.stem] = {
                    case: row["actual"] == row["expected"] for case, row in rows.items()
                }
            counts = tuple(sum(rows.values()) for rows in outcomes.values())
            if counts != expected:
                raise ValueError(f"{arm}: observed {counts}, expected {expected}")
            results[arm] = outcomes

    lead = results["lead"]
    accepted = []
    for arm in ("lead_same", "lead_cross"):
        candidate = results[arm]
        if any(lead[s].keys() != candidate[s].keys() for s in lead):
            raise ValueError("case inventory changed between arms")
        retains_successes = all(
            candidate[s][case] for s in lead for case, passed in lead[s].items() if passed
        )
        adds_adapter_fix = any(
            passed and not lead["adapter_probe"][case]
            for case, passed in candidate["adapter_probe"].items()
        )
        if retains_successes and adds_adapter_fix:
            accepted.append(arm)
    if accepted != ["lead_same"]:
        raise ValueError(f"unexpected composition decision {accepted}")
    return {"accepted": accepted, "scores": {
        arm: {suite: sum(rows.values()) for suite, rows in suites.items()}
        for arm, suites in results.items()
    }}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    print(json.dumps(replay(parser.parse_args().archive), indent=2))
