"""Compare one-constant calibration of local and model formulas on sealed workbooks."""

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
    library,
    matches,
    parse,
    recover_with_model,
    search,
)
from score import COHORTS, HERE, digest, load_trials, perturb


def choices(case, receipt):
    examples = case["examples"]
    rows = checked_examples(examples)
    raw = search(rows)
    local_fit = (
        fit_adjustment(rows, library(rows[0]["fields"])) if raw is None else None
    )

    def propose():
        assert receipt is not None
        return receipt["formula"]

    baseline = recover_with_model(examples, propose)
    base = baseline["formula"]
    model_fit = fit_adjustment(rows, [propose()]) if base is None else None
    both = min(
        (x for x in (local_fit, model_fit) if x is not None),
        key=lambda f: (len(f), f),
        default=None,
    )
    called = baseline["model_called"]
    shipped = recover_with_model(examples, propose, fit_constants=True)
    local_only = recover_with_model(examples, fit_constants=True)
    assert (
        local_only["formula"] == (raw or local_fit) and not local_only["model_called"]
    )
    assert shipped["formula"] == (raw or local_fit or base)
    assert shipped["model_called"] == (called and local_fit is None)
    return {
        "local": (raw, False),
        "local_fit": (local_only["formula"], False),
        "calibrated_caller": (shipped["formula"], shipped["model_called"]),
        "deferred": (base, called),
        "deferred_then_local_fit": (base or local_fit, called),
        "deferred_then_model_fit": (base or model_fit, called),
        "deferred_then_either_fit": (base or both, called),
        "fit_before_model": (
            raw or local_fit or base or model_fit,
            called and local_fit is None,
        ),
    }


def study(data, receipts, baseline_records=None):
    rows = []
    for case in data:
        receipt = receipts.get(case["id"])
        options = choices(case, receipt)
        synthetic = list(perturb(case))
        assert synthetic
        arms = {}
        for arm, (formula, requested) in options.items():
            node = parse(formula)
            grade = (
                "unresolved"
                if formula is None
                else "correct"
                if all(matches(node, r) for r in case["held"])
                else "wrong"
            )
            arms[arm] = {
                "outcome": grade,
                "calls": int(requested),
                "tokens": receipt["input"] + receipt["output"] if requested else 0,
                "perturbed": node is not None
                and all(matches(node, r) for r in synthetic),
            }
        if baseline_records is not None:
            old = baseline_records[case["id"]]
            expected = "correct" if old["correct"] else "wrong"
            if old["status"] == "unresolved":
                expected = "unresolved"
            baseline = arms["deferred"]
            assert baseline["outcome"] == expected
            assert baseline["calls"] == old["model_called"]
            assert baseline["tokens"] == old["tokens"]
        rows.append({"id": case["id"], "arms": arms, "held": len(case["held"])})
    summary = {}
    for arm in rows[0]["arms"]:
        records = [r["arms"][arm] for r in rows]
        summary[arm] = {
            "outcome": dict(Counter(x["outcome"] for x in records)),
            "calls": sum(x["calls"] for x in records),
            "tokens": sum(x["tokens"] for x in records),
            "perturbed": sum(x["perturbed"] for x in records),
            "rescues_vs_deferred": sum(
                x["outcome"] == "correct"
                and r["arms"]["deferred"]["outcome"] != "correct"
                for x, r in zip(records, rows, strict=True)
            ),
            "harms_vs_deferred": sum(
                x["outcome"] != "correct"
                and r["arms"]["deferred"]["outcome"] == "correct"
                for x, r in zip(records, rows, strict=True)
            ),
        }
    return {
        "cases": len(rows),
        "held": sum(r["held"] for r in rows),
        "arms": summary,
        "rows_digest": digest(rows),
    }


def retrospective(folder, name):
    cases, native, seal = load_trials(folder, name)
    prior = json.loads((HERE / "deferred-observations.json").read_bytes())[name]
    assert prior["receipts"] == seal
    records = {key: value["primary"] for key, value in native.items()}
    return study(cases, records, {r["id"]: r for r in prior["rows"]})


def prospective(folder):
    pins = COHORTS["calibration"]

    def verified(key):
        raw = (folder / (key + ".json")).read_bytes()
        assert sha256(raw).hexdigest() == pins[key]
        return json.loads(raw)

    cases, dispatch = verified("cohort"), verified("decisions")
    assert len(cases) == len(dispatch) == pins["cases"]
    native = json.loads(
        subprocess.check_output(
            ["node", HERE / "infer.mjs", "score", folder, "calibration"]
        )
    )
    primary = {r["id"]: r for r in native["rows"]}
    assert len(primary) == len(native["rows"]) == pins["requests"]
    assert all(
        r["stage"] == "primary" and r["name"] == "qwen" for r in primary.values()
    )
    assert set(primary) == {r["id"] for r in dispatch if r["model_requested"]}
    assert {c["id"] for c in cases} == {r["id"] for r in dispatch}
    for c in cases:
        assert (search(checked_examples(c["examples"])) is None) == (c["id"] in primary)
    return {
        "seal": native["seal"],
        "actual_calls": len(primary),
        "actual_tokens": sum(r["input"] + r["output"] for r in primary.values()),
        **study(cases, primary),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ("pilot", "transfer"):
        p.add_argument(arg, type=Path)
    p.add_argument("--prospective", type=Path)
    a = p.parse_args()
    results = {n: retrospective(getattr(a, n), n) for n in ("pilot", "transfer")}
    if a.prospective:
        results["prospective"] = prospective(a.prospective)
    print(json.dumps(results, indent=2))
