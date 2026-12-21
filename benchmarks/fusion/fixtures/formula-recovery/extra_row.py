"""Choose a fourth labeled row, seal miss-only repair packets, and grade disjoint rows."""

import argparse
import itertools
import json
import subprocess
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))
from fusion_formula_recovery import checked_examples, compute, library, matches, parse
from score import HERE, digest, load_trials

ARMS = ("three", "random", "active")
IDENTITY = parse("X")


def disagrees(a, b):
    if a is None or b is None:
        return a != b
    # Use the existing numeric tolerance, scaled by the larger magnitude.
    if a.copy_abs() > b.copy_abs():
        a, b = b, a
    return not matches(IDENTITY, {"fields": {"X": a}, "value": b})


def choose_row(expressions, fields):
    """Rank query inputs without access to any of their target values."""
    vectors = {tuple(compute(node, row) for row in fields) for node in expressions}
    scores = [
        sum(disagrees(a, b) for a, b in itertools.combinations(predictions, 2))
        for predictions in zip(*vectors)
    ]
    return (
        (max(range(len(fields)), key=scores.__getitem__), max(scores))
        if scores
        else (0, 0)
    )


def fits(node, examples):
    return node is not None and all(matches(node, row) for row in examples)


def plan_case(case, attempts):
    original = case["examples"]
    checked = checked_examples(original)
    proposed = [attempts[s]["formula"] for s in ("primary", "peer", "retry")]
    ordered = dict.fromkeys([*library(checked[0]["fields"]), *proposed])
    viable = [(expr, parse(expr)) for expr in ordered if expr is not None]
    viable = [(expr, node) for expr, node in viable if fits(node, checked)]
    split = max(1, min(8, len(case["held"]) // 2))
    pool, final = case["held"][:split], case["held"][split:]
    assert pool and final
    nodes = [n for _, n in viable] or [parse(expr) for expr in proposed]
    active, disagreements = choose_row(nodes, [r["fields"] for r in pool])
    decisions = {}
    for arm, index in zip(ARMS, (None, 0, active), strict=True):
        observed = original if index is None else [*original, pool[index]]
        selected = next(
            (
                expr
                for expr, node in viable
                if index is None or matches(node, pool[index])
            ),
            None,
        )
        decisions[arm] = {"index": index, "formula": selected, "examples": observed}
    return decisions, len(pool), final, disagreements


def build(pilot, transfer):
    prior = json.loads((HERE / "deferred-observations.json").read_bytes())
    cases, packets = [], {}
    for name, folder in (("pilot", pilot), ("transfer", transfer)):
        data, attempts, seal = load_trials(folder, name)
        assert seal == prior[name]["receipts"]
        for case in data:
            decisions, size, final, disagreements = plan_case(
                case, attempts[case["id"]]
            )
            for decision in decisions.values():
                if decision["formula"] is None:
                    packet = {"examples": decision["examples"]}
                    key = digest(packet)
                    assert packets.setdefault(key, packet) == packet
                    decision["request"] = key
            cases.append(
                {
                    "cohort": name,
                    "id": case["id"],
                    "pool": size,
                    "disagreement": disagreements,
                    "decisions": decisions,
                    "final": final,
                }
            )
    queue = [{"id": key, "packet": packet} for key, packet in sorted(packets.items())]
    return cases, queue


def dispatch(cases):
    return [
        {
            "cohort": c["cohort"],
            "id": c["id"],
            "pool": c["pool"],
            "final_rows": len(c["final"]),
            "arms": {
                arm: {
                    "index": d["index"],
                    "formula_digest": digest(d["formula"]),
                    "request": d.get("request"),
                }
                for arm, d in c["decisions"].items()
            },
        }
        for c in cases
    ]


def serialize(obj):
    return json.dumps(obj, separators=(",", ":"), sort_keys=True).encode()


def prepare(cases, queue, destination):
    destination.mkdir(mode=0o700)
    files = {"visible": queue, "decisions": dispatch(cases)}
    pins = {"cases": len(cases), "requests": len(queue), "repair_only": True}
    for name, data in files.items():
        raw = serialize(data)
        with (destination / (name + ".json")).open("xb") as f:
            f.write(raw)
        pins[name] = sha256(raw).hexdigest()
    return pins


def grade(formula, final):
    if formula is None:
        return "unresolved"
    return "correct" if fits(parse(formula), final) else "wrong"


def measure(cases, queue, destination):
    pins = json.loads((HERE / "cohorts.json").read_bytes())["extra-row"]
    assert len(cases) == pins["cases"] and len(queue) == pins["requests"]
    for key, value in (("visible", queue), ("decisions", dispatch(cases))):
        raw = (destination / (key + ".json")).read_bytes()
        assert sha256(raw).hexdigest() == pins[key] and raw == serialize(value)
    native = json.loads(
        subprocess.check_output(
            ["node", HERE / "infer.mjs", "score", destination, "extra-row"]
        )
    )
    receipts = {r["id"]: r for r in native["rows"]}
    assert len(receipts) == len(native["rows"]) == len(queue)
    assert set(receipts) == {q["id"] for q in queue}
    assert all(
        r["name"] == "llama" and r["stage"] == "repair" for r in receipts.values()
    )
    rows = []
    for case in cases:
        final = case["final"]
        result = {}
        for arm, decision in case["decisions"].items():
            formula = decision["formula"]
            initial = grade(formula, final)
            request = decision.get("request")
            tokens = 0
            if request is not None:
                r = receipts[request]
                tokens = r["input"] + r["output"]
                if fits(parse(r["formula"]), decision["examples"]):
                    formula = r["formula"]
            result[arm] = {
                "index": decision["index"],
                "initial": initial,
                "outcome": grade(formula, final),
                "request": request,
                "tokens": tokens,
            }
        rows.append(
            {
                "cohort": case["cohort"],
                "id": case["id"],
                "pool": case["pool"],
                "final_rows": len(final),
                "disagreement": case["disagreement"],
                "arms": result,
            }
        )
    return {
        "seal": native["seal"],
        "actual_new_calls": len(receipts),
        "actual_new_tokens": sum(r["input"] + r["output"] for r in receipts.values()),
        "rows": rows,
    }


def report(study):
    result = {}
    for cohort in ("pilot", "transfer"):
        rows = [r for r in study["rows"] if r["cohort"] == cohort]
        arms = {}
        for arm in ARMS:
            a = [r["arms"][arm] for r in rows]
            arms[arm] = {
                "initial": dict(Counter(x["initial"] for x in a)),
                "outcome": dict(Counter(x["outcome"] for x in a)),
                "calls": sum(x["request"] is not None for x in a),
                "tokens": sum(x["tokens"] for x in a),
            }
        changes = {}
        for first, second in (
            ("three", "random"),
            ("three", "active"),
            ("random", "active"),
        ):
            pairs = [
                (r["arms"][first]["outcome"], r["arms"][second]["outcome"])
                for r in rows
            ]
            changes[first + "_to_" + second] = {
                "rescues": sum(a != "correct" and b == "correct" for a, b in pairs),
                "harms": sum(a == "correct" and b != "correct" for a, b in pairs),
            }
        result[cohort] = {
            "cases": len(rows),
            "any_query_disagreement": sum(r["disagreement"] > 0 for r in rows),
            "multiple_query_rows": sum(r["pool"] > 1 for r in rows),
            "different_queries": sum(r["arms"]["active"]["index"] != 0 for r in rows),
            "final_rows": sum(r["final_rows"] for r in rows),
            "arms": arms,
            "changes": changes,
        }
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("prepare", "score"))
    for arg in ("pilot", "transfer", "destination"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    cases, queue = build(args.pilot, args.transfer)
    if args.mode == "prepare":
        result = prepare(cases, queue, args.destination)
    else:
        study = measure(cases, queue, args.destination)
        if args.evidence:
            with args.evidence.open("x") as f:
                json.dump(study, f, indent=2)
                f.write("\n")
        result = {
            "seal": study["seal"],
            "rows_digest": digest(study["rows"]),
            "actual_new_calls": study["actual_new_calls"],
            "actual_new_tokens": study["actual_new_tokens"],
            "cohorts": report(study),
        }
    print(json.dumps(result, indent=2))
