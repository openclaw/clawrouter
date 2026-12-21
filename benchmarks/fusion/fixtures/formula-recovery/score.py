"""Score model attempts on the pinned private cohort; publish only normalized measurements."""

import argparse
import json
import subprocess
from collections import Counter
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

from expressions import compute, matches, parse, search

HERE = Path(__file__).resolve().parent
COHORT = "8b4129103516a55526f46f8ff42a71643bb4fc2cdd94fddce87c185d6bd32c65"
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


def collect(folder):
    raw = (folder / "cohort.json").read_bytes()
    assert sha256(raw).hexdigest() == COHORT
    cohort = json.loads(raw)
    native = json.loads(
        subprocess.check_output(["node", HERE / "infer.mjs", "score", folder])
    )
    attempts = {r["id"]: {} for r in cohort}
    for a in native["rows"]:
        assert a["stage"] not in attempts[a["id"]]
        attempts[a["id"]][a["stage"]] = a
    assert all(set(d) == {"primary", "retry", "peer"} for d in attempts.values())
    rows = [assess(r, attempts[r["id"]]) for r in cohort]
    return {"cohort": COHORT, "receipts": native["seal"], "rows": rows}


def summary(receipt):
    rows = receipt["rows"]
    assert len(rows) == len({r["input_hash"] for r in rows}) == 13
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
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="mode", required=True)
    run = sub.add_parser("score")
    run.add_argument("folder", type=Path)
    run.add_argument("destination", type=Path)
    sub.add_parser("report").add_argument("evidence", type=Path)
    a = parser.parse_args()
    if a.mode == "score":
        receipt = collect(a.folder)
        with a.destination.open("x") as f:
            json.dump(receipt, f, indent=2)
            f.write("\n")
    else:
        receipt = json.loads(a.evidence.read_bytes())
    print(json.dumps(summary(receipt), indent=2))
