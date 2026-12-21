"""Replay staged local and cross-family formula proposals on the prospective DECO set."""

import argparse
import json
import subprocess
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))
from fusion_formula_recovery import (
    checked_examples,
    fit_adjustment,
    matches,
    parse,
    recover_with_model,
)
from score import COHORTS, HERE, digest, perturb

POLICIES = {
    "local": (False, (), False),
    "calibrated_local": (True, (), False),
    "qwen": (False, ("primary",), False),
    "llama": (False, ("peer",), False),
    "cross_family": (False, ("primary", "peer"), False),
    "calibrated_qwen": (True, ("primary",), False),
    "calibrated_cross_family": (True, ("primary", "peer"), False),
    "calibrated_cross_family_then_fit_models": (True, ("primary", "peer"), True),
}


def answer(examples, local, attempts, stages, fit_models):
    if local is not None:
        return local, [], "local"
    used = []
    for stage in stages:
        receipt = attempts[stage]
        used.append(receipt)
        text = receipt["formula"]
        node = parse(text)
        if node is not None and all(matches(node, r) for r in examples):
            return text, used, stage
    if fit_models:
        fitted = fit_adjustment(examples, (r["formula"] for r in used))
        if fitted is not None:
            return fitted, used, "fitted_model"
    return None, used, "unresolved"


def assess(case, attempts):
    original = case["examples"]
    examples = checked_examples(original)
    local = {
        fit: recover_with_model(original, fit_constants=fit)["formula"]
        for fit in (False, True)
    }
    assert (local[False] is None) == bool(attempts)
    synthetic = list(perturb(case))
    arms = {}
    for name, (fit, stages, fit_models) in POLICIES.items():
        expr, used, source = answer(examples, local[fit], attempts, stages, fit_models)
        node = parse(expr)
        outcome = "unresolved"
        if expr is not None:
            assert all(matches(node, row) for row in examples)
            outcome = (
                "correct"
                if all(matches(node, row) for row in case["held"])
                else "wrong"
            )
        arms[name] = {
            "outcome": outcome,
            "source": source,
            "calls": len(used),
            "tokens": sum(r["input"] + r["output"] for r in used),
            "stress": node is not None
            and bool(synthetic)
            and all(matches(node, r) for r in synthetic),
        }
    return {"id": case["id"], "held": len(case["held"]), "arms": arms}


def report(rows):
    arms = {}
    for name in POLICIES:
        results = [r["arms"][name] for r in rows]
        arms[name] = {
            "outcome": dict(Counter(r["outcome"] for r in results)),
            "source": dict(Counter(r["source"] for r in results)),
            "calls": sum(r["calls"] for r in results),
            "tokens": sum(r["tokens"] for r in results),
            "perturbed": sum(r["stress"] for r in results),
        }
    changes = {}
    for baseline in (
        "calibrated_local",
        "qwen",
        "llama",
        "cross_family",
        "calibrated_qwen",
    ):
        a = [r["arms"][baseline]["outcome"] == "correct" for r in rows]
        b = [r["arms"]["calibrated_cross_family"]["outcome"] == "correct" for r in rows]
        changes[baseline] = {
            "rescues": sum(y and not x for x, y in zip(a, b, strict=True)),
            "harms": sum(x and not y for x, y in zip(a, b, strict=True)),
        }
    return {
        "cases": len(rows),
        "hidden_rows": sum(r["held"] for r in rows),
        "arms": arms,
        "calibrated_cross_family_vs": changes,
        "rows_digest": digest(rows),
    }


def measure(folder):
    pins = COHORTS["deco"]

    def read(key):
        raw = (folder / (key + ".json")).read_bytes()
        assert sha256(raw).hexdigest() == pins[key]
        return json.loads(raw)

    cases, decisions, packets = read("cohort"), read("decisions"), read("visible")
    assert len(cases) == len(decisions) == pins["cases"]
    indexed = {c["id"]: c for c in cases}
    assert len(indexed) == len(cases)
    assert indexed.keys() == {r["id"] for r in decisions}
    for d in decisions:
        assert indexed[d["id"]]["source"] == d["source"]
    for packet in packets:
        assert packet["packet"] == {"examples": indexed[packet["id"]]["examples"]}

    misses = {r["id"] for r in decisions if r["model_requested"]}
    assert len(misses) == len(packets) == pins["requests"]
    assert misses == {r["id"] for r in packets}
    native = json.loads(
        subprocess.check_output(["node", HERE / "infer.mjs", "score", folder, "deco"])
    )
    attempts = {key: {} for key in misses}
    for r in native["rows"]:
        assert (r["name"], r["stage"]) in {("qwen", "primary"), ("llama", "peer")}
        assert r["stage"] not in attempts[r["id"]]
        attempts[r["id"]][r["stage"]] = r
    assert all(set(pair) == {"primary", "peer"} for pair in attempts.values())
    rows = [assess(case, attempts.get(case["id"], {})) for case in cases]
    return {
        "seal": native["seal"],
        "actual_calls": len(native["rows"]),
        "actual_tokens": sum(r["input"] + r["output"] for r in native["rows"]),
        **report(rows),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    print(json.dumps(measure(p.parse_args().folder), indent=2))
