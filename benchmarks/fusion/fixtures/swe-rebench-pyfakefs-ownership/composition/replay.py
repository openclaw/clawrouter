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
    # Reconstruct the recorded JSON edit boundaries from the already published patches.
    spans = json.loads((HERE / "worker-spans.json").read_bytes())
    lead_edits = json.loads((HERE.parent / "trace-edits.json").read_bytes())
    paths = sorted(set(spans["same"]) | set(spans["cross"]) | {edit["path"] for edit in lead_edits})
    originals, edits, programs = {}, {}, {}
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
            sources = {path: (checkout / path).read_text() for path in paths}
            if arm == "parent":
                originals = sources
            if arm in ("same", "cross", "lead"):
                edits[arm] = []
                for path in paths:
                    old = originals[path].splitlines(keepends=True)
                    new = sources[path].splitlines(keepends=True)
                    if arm == "lead":
                        spans_for_path = [(e["startLine"], e["endLine"], len(e["replace"].splitlines()))
                                          for e in lead_edits if e["path"] == path]
                    else:
                        spans_for_path = spans[arm].get(path, [])
                    offset = 0
                    reconstructed = old.copy()
                    for start, end, size in spans_for_path:
                        pos = start - 1 + offset
                        replace = new[pos:pos + size]
                        edits[arm].append({"path": path, "startLine": start,
                                           "search": "".join(old[start - 1:end]), "replace": "".join(replace)})
                        reconstructed[pos:end + offset] = replace
                        offset += size - (end - start + 1)
                    if reconstructed != new:
                        raise ValueError(f"recorded edit spans do not reconstruct {arm}/{path}")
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
            programs[arm] = {
                "key": "".join(hashlib.sha256(sources[path].encode()).hexdigest() for path in paths),
                "checks": {suite + "/" + name: passed for suite, rows in outcomes.items()
                           for name, passed in rows.items()},
            }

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
    payload = {"originals": [{"path": path, "content": originals[path]} for path in paths],
               "edits": edits, "programs": programs}
    pair_orders = subprocess.check_output(
        ["node", HERE / "pair-orders.mjs"], input=json.dumps(payload), text=True, timeout=60,
    )
    return {"accepted": accepted, "pairOrders": json.loads(pair_orders), "scores": {
        arm: {suite: sum(rows.values()) for suite, rows in suites.items()}
        for arm, suites in results.items()
    }}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    print(json.dumps(replay(parser.parse_args().archive), indent=2))
