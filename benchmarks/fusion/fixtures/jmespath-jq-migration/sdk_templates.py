"""Grade frozen, reusable jq templates on service-disjoint SDK queries without inference."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

import jmespath

from corpus import encode
from draws import wire
from field_lookup import projection_filter
from grade import HERE
from sdk_grade import evaluate
from sdk_overlap import structure
from sdk_panel import frozen, walk

ROUTES = {
    "qwen": ("qwen",),
    "llama": ("llama",),
    "selfRepair": ("qwen", "qwenRepair"),
    "peerRepair": ("qwen", "llamaRepair"),
    "deterministic": ("deterministic",),
}


def pattern(row):
    tree = jmespath.compile(row["expression"]).parsed
    keys = dict.fromkeys(n["value"] for n in walk(tree) if n["type"] == "field")
    return structure(tree), list(keys)


def bind(source, keys):
    if source is None:
        return None
    bindings = [f"{wire(key)} as $f{i}" for i, key in enumerate(keys)]
    return " | ".join([*bindings, f"({source})"])


def admitted(bits):
    return bits is not None and all("0" not in group for group in bits[:2])


def representative_rows(rows):
    groups = defaultdict(list)
    for row in rows:
        if row["split"] == "A":
            groups[pattern(row)[0]].append(row)
    return {
        shape: min(group, key=lambda r: r["id"])
        for shape, group in groups.items()
        if len(group) >= 2
    }


def proposals(row, arms):
    _, keys = pattern(row)
    return {label: bind(arm["filter"], keys) for label, arm in arms.items()}


def grade(cache, sdk, attempts):
    rows = [r for r in frozen(sdk) if r["stratum"] == "projection"]
    representatives = representative_rows(rows)
    if set(representatives) != set(attempts):
        raise ValueError("template inventory differs from training patterns")

    accepted = {}
    for shape, row in representatives.items():
        entry = attempts[shape]
        arms = entry["arms"]
        if row["id"] != entry["representative"]:
            raise ValueError("training representative differs")
        (result,) = evaluate(cache, [row], [proposals(row, arms)])
        accepted[shape] = {
            name: arms[name]
            for name, bits in result["grades"].items()
            if admitted(bits)
        }
        repairs = set() if "qwen" in accepted[shape] else {"qwenRepair", "llamaRepair"}
        if set(arms) != {"qwen", "llama"} | repairs:
            raise ValueError("missing or extra conditional construction attempts")
        if set(accepted[shape]) != {k for k, v in arms.items() if v["passes"]}:
            raise ValueError("representative admission differs from acquisition")

    transfer = [r for r in rows if r["split"] == "B"]
    programs = []
    for row in transfer:
        shape, _ = pattern(row)
        filters = proposals(row, accepted.get(shape, {}))
        filters["deterministic"] = projection_filter(
            jmespath.compile(row["expression"]).parsed
        )
        programs.append(filters)
    verdicts = evaluate(cache, transfer, programs)
    return {
        "representatives": {k: sorted(v) for k, v in accepted.items()},
        "transfer": verdicts,
    }


def counts(grades, masks):
    result = {}
    for route, order in ROUTES.items():
        outcomes = Counter(correct=0, wrong=0, abstain=0)
        for row in grades["transfer"]:
            bits = next(
                (row["grades"][k] for k in order if admitted(row["grades"].get(k))),
                None,
            )
            if bits is None:
                outcomes["abstain"] += 1
                continue
            held = bits[2:]
            if masks is not None:
                keep = masks[row["id"]]
                held = [
                    "".join(
                        v
                        for v, use in zip(group, keep[name], strict=True)
                        if use == "1"
                    )
                    for group, name in zip(
                        held, ("shape", "drift", "official"), strict=True
                    )
                ]
                if not any(held):
                    raise ValueError("overlap mask removed every held case")
            outcomes["wrong" if any("0" in group for group in held) else "correct"] += 1
        result[route] = dict(outcomes)
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("sdk", type=Path)
    args = p.parse_args()
    attempts = json.loads((HERE / "sdk-template-attempts.json").read_bytes())
    masks = {
        r["id"]: r["keep"]
        for r in json.loads((HERE / "sdk-overlap.json").read_bytes())["rows"]
    }
    grades = grade(args.cache, args.sdk, attempts)
    print(
        encode(
            {"all": counts(grades, None), "withoutProbeOverlap": counts(grades, masks)}
        )
    )
