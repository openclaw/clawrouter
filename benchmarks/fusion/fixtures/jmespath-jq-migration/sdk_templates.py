"""Grade frozen, reusable jq templates on service-disjoint SDK queries without inference."""

import argparse
from collections import Counter, defaultdict
from pathlib import Path

import jmespath
from corpus import encode
from draws import program, stamp, wire
from field_lookup import projection_filter
from format_sensitivity import span
from sdk_direct import controls
from sdk_grade import GROUPS, evaluate, read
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


def grade(cache, rows, attempts):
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


def counts(rows, masks=None, routes=ROUTES):
    result = {}
    for route, order in routes.items():
        outcomes = Counter(
            correct=0,
            wrong=0,
            abstain=0,
            admittedChecks=0,
            heldChecks=0,
            heldPassed=0,
            officialChecks=0,
        )
        for row in rows:
            bits = next(
                (row["grades"][k] for k in order if admitted(row["grades"].get(k))),
                None,
            )
            if bits is None:
                outcomes["abstain"] += 1
                continue
            outcomes["admittedChecks"] += sum(map(len, bits[:2]))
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
            outcomes["heldChecks"] += sum(map(len, held))
            outcomes["heldPassed"] += sum(g.count("1") for g in held)
            outcomes["officialChecks"] += len(held[-1])
            outcomes["wrong" if any("0" in group for group in held) else "correct"] += 1
        result[route] = dict(outcomes)
    return result


def matched_controls(cache, panel, matched, verify):
    archive = read("sdk-direct-grades.json")
    inventory = {r["id"]: r for r in archive["rows"]}
    expected = [inventory[r["id"]] for r in matched]
    if verify:
        seal, records = controls(cache, panel, "replay")
        if seal != archive["seal"]:
            raise ValueError("unexpected control journal")
        programs = []
        for row in matched:
            ident = row["id"]
            if stamp(*records[ident]) != archive["receipts"][ident]:
                raise ValueError("control receipt differs from the frozen query")
            raw = program(records[ident][1])
            programs.append({"raw": raw, "span": span(raw)})
        if evaluate(cache, matched, programs) != expected:
            raise ValueError("native per-case verdict differs from archived control")
    return expected


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("sdk", type=Path)
    p.add_argument(
        "--verdicts",
        action="store_true",
        help="include every transfer and matched control verdict vector",
    )
    p.add_argument(
        "--verify-controls",
        action="store_true",
        help="re-execute the sealed per-query Qwen controls and require exact archived verdicts",
    )
    args = p.parse_args()
    panel = frozen(args.sdk)
    rows = [r for r in panel if r["stratum"] == "projection"]
    grades = grade(args.cache, rows, read("sdk-template-attempts.json"))
    transfer = grades["transfer"]
    matched = [r for r in rows if r["split"] == "B" and r["control"]]
    baseline = matched_controls(args.cache, panel, matched, args.verify_controls)
    matched_ids = {r["id"] for r in matched}
    masks = {r["id"]: r["keep"] for r in read("sdk-overlap.json")["rows"]}
    report = {
        "all": counts(transfer),
        "withoutProbeOverlap": counts(transfer, masks),
        "caseCounts": dict(
            zip(
                GROUPS,
                map(sum, zip(*(r["sizes"] for r in transfer), strict=True)),
                strict=True,
            )
        ),
        "matched": counts([r for r in transfer if r["id"] in matched_ids]),
        "matchedControl": counts(baseline, routes={"directQwen": ("raw", "span")})[
            "directQwen"
        ],
        "matchedCases": sum(sum(r["sizes"]) for r in baseline),
        "matchedIds": [r["id"] for r in matched],
        "matchedControlSource": "native-verified"
        if args.verify_controls
        else "archived",
    }
    if args.verdicts:
        report.update(transferVerdicts=transfer, matchedControlVerdicts=baseline)
    print(encode(report))
