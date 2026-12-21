"""Score model attempts on the pinned private cohort; publish only normalized measurements."""

import argparse
import json
import subprocess
import sys
from collections import Counter
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))
from fusion_formula_recovery import compute, matches, parse, recover_formula, search

HERE = Path(__file__).resolve().parent
COHORTS = json.loads((HERE / "cohorts.json").read_bytes())
ARMS = ("primary", "retry", "peer", "search")
POLICIES = {
    "Qwen": "primary",
    "Qwen retry": "retry",
    "Llama": "peer",
    "Fixed search": "search",
    "Qwen + retry": "retry",
    "Qwen + Llama": "peer",
    "Qwen + search": "search",
}


def choose(visible, alternative, example_count):
    return (
        alternative
        if visible["primary"] != example_count and visible[alternative] == example_count
        else "primary"
    )


def perturb(case):
    reference = parse(case["relation"])
    for row in case["held"]:
        for name, value in row["fields"].items():
            for change in (1, -1):
                fields = {**row["fields"], name: str(Decimal(value) + change)}
                expected = compute(reference, fields)
                if expected is not None:
                    yield {"fields": fields, "value": str(expected)}


def digest(obj):
    return sha256(
        json.dumps(obj, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()


def assess(case, attempts):
    visible = case["examples"]
    held = case["held"]
    stress = list(perturb(case))
    arms = {}
    for stage in ARMS:
        if stage == "search":
            expression = search(visible)
            receipt = {}
        else:
            entry = attempts[stage]
            expression = entry["formula"]
            receipt = {k: entry[k] for k in ("request", "input", "output", "finish")}
        node = parse(expression)
        arms[stage] = {
            **receipt,
            "expression_hash": digest(expression),
            "visible": sum(matches(node, r) for r in visible),
            "held": sum(matches(node, r) for r in held),
            "perturbed": sum(matches(node, r) for r in stress),
        }
    visible_scores = {k: v["visible"] for k, v in arms.items()}
    selected = {
        label: choose(visible_scores, arm, len(visible)) if "+" in label else arm
        for label, arm in POLICIES.items()
    }
    for policy, kwargs in [
        ("Qwen + search", {}),
        ("Qwen + Llama", {"peer_formula": attempts["peer"]["formula"]}),
        ("Qwen + retry", {"peer_formula": attempts["retry"]["formula"]}),
    ]:
        result = recover_formula(attempts["primary"]["formula"], visible, **kwargs)
        arm = selected[policy]
        if result["status"] == "unresolved":
            assert arms[arm]["visible"] < len(visible)
        else:
            expected_status = {
                "primary": "model",
                "retry": "peer",
                "peer": "peer",
                "search": "search",
            }[arm]
            assert result["status"] == expected_status
            assert arms[arm]["held"] == sum(
                matches(parse(result["formula"]), r) for r in held
            )
    return {
        "id": case["id"],
        "input_hash": case["source"],
        "group": case["group"],
        "relation_hash": digest(case["relation"]),
        "half": int(case["source"][:2], 16) % 2,
        "n_held": len(held),
        "n_perturbed": len(stress),
        "arms": arms,
        "selected": selected,
    }


def load_trials(folder, name):
    expected = COHORTS[name]
    raw = (folder / "cohort.json").read_bytes()
    assert sha256(raw).hexdigest() == expected["cohort"]
    cohort = json.loads(raw)
    native = json.loads(
        subprocess.check_output(["node", HERE / "infer.mjs", "score", folder, name])
    )
    attempts = {r["id"]: {} for r in cohort}
    for a in native["rows"]:
        assert a["stage"] not in attempts[a["id"]]
        attempts[a["id"]][a["stage"]] = a
    assert all(set(d) == {"primary", "retry", "peer"} for d in attempts.values())
    return cohort, attempts, native["seal"]


def collect(folder, name="pilot"):
    cohort, attempts, seal = load_trials(folder, name)
    rows = [assess(r, attempts[r["id"]]) for r in cohort]
    return {"cohort": COHORTS[name]["cohort"], "receipts": seal, "rows": rows}


def delivered_results(rows, policy="Qwen + search"):
    counts = {
        "delivered": 0,
        "correct_delivered": 0,
        "wrong_delivered": 0,
        "unresolved": 0,
    }
    for case in rows:
        arm = case["arms"][case["selected"][policy]]
        if arm["visible"] != 3:
            counts["unresolved"] += 1
            continue
        counts["delivered"] += 1
        if arm["held"] == case["n_held"]:
            counts["correct_delivered"] += 1
        else:
            counts["wrong_delivered"] += 1
    return counts


def summary(receipt):
    rows = receipt["rows"]
    assert (
        len(rows)
        == len({r["input_hash"] for r in rows})
        == next(
            c["cases"] for c in COHORTS.values() if c["cohort"] == receipt["cohort"]
        )
    )
    results = {}
    for policy, alt in POLICIES.items():
        counts = Counter()
        for r in rows:
            arms = r["arms"]
            original = arms["primary"]
            choice = r["selected"][policy]
            arm = arms[choice]
            correct = arm["held"] == r["n_held"]
            initial = original["held"] == r["n_held"]
            stress = arm["perturbed"] == r["n_perturbed"]
            counts.update(
                {
                    "correct": correct,
                    "correct_half_" + str(r["half"]): correct,
                    "rescues": correct and not initial,
                    "harms": initial and not correct,
                    "perturbed_correct": stress,
                    "real_only": correct and not stress,
                }
            )
            # Counterfactual cost if the primary is read first and the second stage is skipped when it fits.
            used = ["primary"] if "+" in policy else [alt]
            if "+" in policy and original["visible"] != 3:
                used.append(alt)
            for stage in used:
                if stage == "search":
                    continue
                counts["calls"] += 1
                counts["tokens"] += arms[stage]["input"] + arms[stage]["output"]
        results[policy] = dict(counts)
    return {
        "cases": len(rows),
        "distinct_relations": len({r["relation_hash"] for r in rows}),
        "hidden_rows": sum(r["n_held"] for r in rows),
        "perturbations": sum(r["n_perturbed"] for r in rows),
        "halves": dict(Counter(r["half"] for r in rows)),
        "model_oracle": sum(
            any(
                r["arms"][a]["held"] == r["n_held"]
                for a in ("primary", "retry", "peer")
            )
            for r in rows
        ),
        "actual_model_tokens": sum(
            r["arms"][a]["input"] + r["arms"][a]["output"]
            for r in rows
            for a in ("primary", "retry", "peer")
        ),
        "policies": results,
        "caller": {
            p: delivered_results(rows, p)
            for p in ("Qwen + search", "Qwen + Llama", "Qwen + retry")
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="mode", required=True)
    run = sub.add_parser("score")
    run.add_argument("folder", type=Path)
    run.add_argument("destination", type=Path)
    run.add_argument("--cohort", choices=("pilot", "transfer"), default="pilot")
    sub.add_parser("report").add_argument("evidence", type=Path)
    a = parser.parse_args()
    if a.mode == "score":
        receipt = collect(a.folder, a.cohort)
        with a.destination.open("x") as f:
            json.dump(receipt, f, indent=2)
            f.write("\n")
    else:
        receipt = json.loads(a.evidence.read_bytes())
    print(json.dumps(summary(receipt), indent=2))
