"""Compare replayed and newly staged model usage under the local-first policy."""

import argparse
import json
import subprocess
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))
from fusion_formula_recovery import matches, parse, recover_with_model, search
from score import perturb

HERE = Path(__file__).resolve().parent


def score(folder, cohort):
    spec = json.loads((HERE / "cohorts.json").read_bytes())[cohort]
    raw = (folder / "cohort.json").read_bytes()
    assert sha256(raw).hexdigest() == spec["cohort"]
    cases = json.loads(raw)
    assert len(cases) == spec["cases"]
    native = json.loads(
        subprocess.check_output(["node", HERE / "infer.mjs", "score", folder, cohort])
    )
    primary = {r["id"]: r for r in native["rows"] if r["stage"] == "primary"}
    if cohort == "deferred":
        decision_bytes = (folder / "decisions.json").read_bytes()
        assert sha256(decision_bytes).hexdigest() == spec["decisions"]
        decisions = {r["id"]: r for r in json.loads(decision_bytes)}
        assert len(native["rows"]) == len(primary) == spec["requests"]
        assert all(
            r["stage"] == "primary" and r["name"] == "qwen" for r in native["rows"]
        )
        assert set(decisions) == {c["id"] for c in cases}
        assert set(primary) == {k for k, v in decisions.items() if v["model_requested"]}
    else:
        assert set(primary) == {r["id"] for r in cases}
    rows = []
    for case in cases:
        task = case["id"]
        used = []

        def propose(task=task, used=used):
            assert not used
            used.append(primary[task])
            return used[0]["formula"]

        selected = recover_with_model(case["examples"], propose)
        assert selected["model_called"] == bool(used)
        expression = selected["formula"]
        local = search(case["examples"])
        if cohort == "deferred":
            assert decisions[task]["model_requested"] == bool(used)
            local_hash = (
                sha256(json.dumps(local, separators=(",", ":")).encode()).hexdigest()
                if local
                else None
            )
            assert decisions[task]["search_hash"] == local_hash
        node = parse(expression)
        held = case["held"]
        synthetic = list(perturb(case))
        rows.append(
            {
                "id": task,
                "source": case["source"],
                "status": selected["status"],
                "model_called": bool(used),
                "tokens": sum(r["input"] + r["output"] for r in used),
                "request": used[0]["request"] if used else None,
                "n_held": len(held),
                "correct": expression is not None
                and all(matches(node, r) for r in held),
                "search_correct": local is not None
                and all(matches(parse(local), r) for r in held),
                "n_perturbed": len(synthetic),
                "perturbed_correct": expression is not None
                and all(matches(node, r) for r in synthetic),
            }
        )
    return {
        "cohort": cohort,
        "receipts": native["seal"],
        "acquired_calls": len(native["rows"]),
        "acquired_tokens": sum(r["input"] + r["output"] for r in native["rows"]),
        "rows": rows,
    }


def report(studies):
    output = {}
    for name, study in studies.items():
        rows = study["rows"]
        output[name] = {
            "cases": len(rows),
            "policy_execution": "prospective"
            if name == "deferred"
            else "retrospective",
            "acquired_calls": study["acquired_calls"],
            "acquired_tokens": study["acquired_tokens"],
            "model_calls": sum(r["model_called"] for r in rows),
            "tokens": sum(r["tokens"] for r in rows),
            "correct": sum(r["correct"] for r in rows),
            "wrong": sum(
                r["status"] != "unresolved" and not r["correct"] for r in rows
            ),
            "unresolved": sum(r["status"] == "unresolved" for r in rows),
            "by_source": dict(Counter(r["status"] for r in rows)),
            "search_correct": sum(r["search_correct"] for r in rows),
            "held_rows": sum(r["n_held"] for r in rows),
        }
    return output


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    subs = p.add_subparsers(dest="mode", required=True)
    run = subs.add_parser("score")
    for name in ("pilot", "transfer", "deferred", "output"):
        run.add_argument(name, type=Path)
    subs.add_parser("report").add_argument("evidence", type=Path)
    a = p.parse_args()
    if a.mode == "score":
        studies = {
            n: score(getattr(a, n), n) for n in ("pilot", "transfer", "deferred")
        }
        with a.output.open("x") as f:
            json.dump(studies, f, indent=2)
            f.write("\n")
    else:
        studies = json.loads(a.evidence.read_bytes())
    print(json.dumps(report(studies), indent=2))
