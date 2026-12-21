"""Replay transfer of verified pilot-model formulas. Never execute generated code."""

import argparse
import ast
import itertools
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))
from fusion_formula_recovery import (
    checked_examples,
    matches,
    parse,
    recover_with_model,
    search,
)
from score import HERE, digest, load_trials, perturb


def template(node):
    """Render the accepted arithmetic tree with positional slots for field names."""
    names = []
    symbols = {
        ast.Add: "+",
        ast.Sub: "-",
        ast.Mult: "*",
        ast.Div: "/",
        ast.UAdd: "+",
        ast.USub: "-",
    }

    def render(n):
        if isinstance(n, ast.Name):
            if n.id not in names:
                names.append(n.id)
            return "{" + str(names.index(n.id)) + "}"
        if isinstance(n, ast.Constant):
            return str(n.value)
        if isinstance(n, ast.UnaryOp):
            return f"({symbols[type(n.op)]}{render(n.operand)})"
        if isinstance(n, ast.BinOp):
            return f"({render(n.left)}{symbols[type(n.op)]}{render(n.right)})"
        if isinstance(n, ast.Call):
            return f"{n.func.id}({','.join(render(arg) for arg in n.args)})"
        raise ValueError("unsupported formula tree")

    return render(node), len(names)


def pilot_templates(cases, attempts):
    accepted = Counter()
    templates = set()
    source_cases = 0
    for case in cases:
        if search(checked_examples(case["examples"])) is not None:
            continue
        evidence = [*case["examples"], *case["held"], *perturb(case)]
        used = False
        for stage, receipt in attempts[case["id"]].items():
            node = parse(receipt["formula"])
            if node is not None and all(matches(node, row) for row in evidence):
                templates.add(template(node))
                accepted[stage] += 1
                used = True
        source_cases += used
    return sorted(templates, key=lambda t: (len(t[0]), t)), {
        "source_cases": source_cases,
        "accepted_attempts": dict(accepted),
    }


def retrieve(rows, templates):
    fields = list(rows[0]["fields"])
    for pattern, size in templates:
        for binding in itertools.permutations(fields, size):
            expression = pattern.format(*binding)
            node = parse(expression)
            if all(matches(node, row) for row in rows):
                return expression
    return None


def compare(case, primary, templates):
    rows = checked_examples(case["examples"])
    baseline = recover_with_model(case["examples"], lambda: primary["formula"])
    reused = retrieve(rows, templates) if baseline["model_called"] else None
    expression = reused if reused is not None else baseline["formula"]

    def grade(formula):
        if formula is None:
            return "unresolved"
        node = parse(formula)
        return "correct" if all(matches(node, r) for r in case["held"]) else "wrong"

    original = grade(baseline["formula"])
    with_reuse = grade(expression)
    # All calls below are policy counts in a replay of previously acquired receipts.
    cost = primary["input"] + primary["output"]
    return {
        "id": case["id"],
        "baseline": original,
        "with_reuse": with_reuse,
        "retrieved": reused is not None,
        "baseline_calls": int(baseline["model_called"]),
        "reuse_calls": int(baseline["model_called"] and reused is None),
        "tokens_per_call": cost,
    }


def replay(pilot, transfer):
    prior = json.loads((HERE / "deferred-observations.json").read_bytes())
    train, train_attempts, train_seal = load_trials(pilot, "pilot")
    test, test_attempts, test_seal = load_trials(transfer, "transfer")
    assert train_seal == prior["pilot"]["receipts"]
    assert test_seal == prior["transfer"]["receipts"]
    assert {r["id"] for r in train}.isdisjoint(r["id"] for r in test)
    templates, training = pilot_templates(train, train_attempts)
    rows = [compare(r, test_attempts[r["id"]]["primary"], templates) for r in test]
    prior_rows = {r["id"]: r for r in prior["transfer"]["rows"]}
    for row in rows:
        ref = prior_rows[row["id"]]
        expected = (
            "unresolved"
            if ref["status"] == "unresolved"
            else ("correct" if ref["correct"] else "wrong")
        )
        assert row["baseline"] == expected
        assert row["baseline_calls"] == ref["model_called"]
        assert row["baseline_calls"] * row["tokens_per_call"] == ref["tokens"]
    return {
        "training_cases": len(train),
        **training,
        "distinct_templates": len(templates),
        "templates_digest": digest(templates),
        "transfer_cases": len(test),
        "matches": sum(r["retrieved"] for r in rows),
        "baseline": dict(Counter(r["baseline"] for r in rows)),
        "with_reuse": dict(Counter(r["with_reuse"] for r in rows)),
        "rescues": sum(
            r["baseline"] != "correct" and r["with_reuse"] == "correct" for r in rows
        ),
        "harms": sum(
            r["baseline"] == "correct" and r["with_reuse"] != "correct" for r in rows
        ),
        **{key: sum(r[key] for r in rows) for key in ("baseline_calls", "reuse_calls")},
        **{
            key + "_tokens": sum(r[key + "_calls"] * r["tokens_per_call"] for r in rows)
            for key in ("baseline", "reuse")
        },
        "rows_digest": digest(rows),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pilot", type=Path)
    parser.add_argument("transfer", type=Path)
    args = parser.parse_args()
    print(json.dumps(replay(args.pilot, args.transfer), indent=2))
