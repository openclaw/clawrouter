"""Replay delivery and cost on the frozen SDK panel using only the Python standard library."""

import argparse
import hashlib
import json
import random
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
GROUPS = ["public", "probes", "shape", "drift", "official"]
ORDERS = {
    "lookup": ["lookup"],
    "parent": ["parent"],
    "parentAndEdit": ["parent", "edit"],
    "lookupFirst": ["lookup", "parent", "edit", "recovered"],
    "shipped": ["parent", "edit", "recovered"],
    "editFirst": ["edit", "parent", "recovered"],
}
DIRECT = ["raw", "span"]


def load(name):
    return json.loads((HERE / name).read_bytes())


def align(panel, library, direct):
    fingerprint = hashlib.sha256(
        json.dumps(panel, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()
    for data in (library, direct):
        if data["groups"] != GROUPS or data["panel"] != fingerprint:
            raise ValueError("wrong panel or groups")
    ids = [r["id"] for r in panel]
    selected = [r["id"] for r in panel if r["control"]]
    if (
        len(set(ids)) != len(ids)
        or [r["id"] for r in library["rows"]] != ids
        or [r["id"] for r in direct["rows"]] != selected
        or set(direct["receipts"]) != set(selected)
    ):
        raise ValueError("incomplete or duplicated query inventory")
    if len({v["request"] for v in direct["receipts"].values()}) != len(selected):
        raise ValueError("control request repeated")
    for record in direct["receipts"].values():
        if any(
            type(record[k]) is not int or record[k] < 0
            for k in ("elapsedNs", "promptTokens", "outputTokens")
        ):
            raise ValueError("invalid serving receipt")
    controls = {r["id"]: r for r in direct["rows"]}
    rows = []
    for meta, lib in zip(panel, library["rows"], strict=True):
        ident = meta["id"]
        scores = dict(lib["grades"])
        sizes = lib["sizes"]
        if set(scores) != {"lookup", "parent", "edit", "recovered"}:
            raise ValueError("incomplete library")
        if ident in controls:
            record = controls[ident]
            if record["sizes"] != sizes or set(record["grades"]) != set(DIRECT):
                raise ValueError("inconsistent control grades")
            scores.update(record["grades"])
        if (
            len(sizes) != 5
            or any(type(n) != int or n < 0 for n in sizes)
            or sizes[0] != 4
            or sizes[2] < 3
            or sizes[3] < 4
        ):
            raise ValueError("invalid case counts")
        if any(
            sizes[i] != meta["cases"][g] for i, g in enumerate(GROUPS) if g != "probes"
        ):
            raise ValueError("case count differs from panel")
        for bits in scores.values():
            if bits is not None and (
                list(map(len, bits)) != sizes or any(set(v) - {"0", "1"} for v in bits)
            ):
                raise ValueError("invalid verdict vector")
        rows.append((meta, scores, direct["receipts"].get(ident)))
    return rows


def decisions(scores, order, stress):
    for label in order:
        bits = scores[label]
        if (
            bits is not None
            and "0" not in bits[0]
            and (not stress or "0" not in bits[1])
        ):
            return label
    return None


def observe(rows, stress, compiled, fallback):
    counts = dict.fromkeys(
        (
            "correct",
            "wrong",
            "abstained",
            "calls",
            "promptTokens",
            "outputTokens",
            "modelNs",
            "servedByLibrary",
            "shapeFailures",
            "driftFailures",
            "deliveredWithOfficial",
            "officialFailures",
        ),
        0,
    )
    passed = {}
    for meta, scores, receipt in rows:
        label = decisions(scores, compiled, stress)
        if label is not None:
            counts["servedByLibrary"] += 1
        elif fallback:
            counts["calls"] += 1
            for out, source in [
                ("promptTokens", "promptTokens"),
                ("outputTokens", "outputTokens"),
                ("modelNs", "elapsedNs"),
            ]:
                counts[out] += receipt[source]
            label = decisions(scores, DIRECT, stress)
        chosen = scores[label] if label is not None else None
        if label is not None:
            served = counts.setdefault("selected", {})
            served[label] = served.get(label, 0) + 1
        passed[meta["id"]] = chosen is not None and all(
            "0" not in v for v in chosen[2:]
        )
        if chosen is None:
            counts["abstained"] += 1
            continue
        counts["correct" if passed[meta["id"]] else "wrong"] += 1
        for idx, key in [
            (2, "shapeFailures"),
            (3, "driftFailures"),
            (4, "officialFailures"),
        ]:
            counts[key] += int("0" in chosen[idx])
        counts["deliveredWithOfficial"] += bool(chosen[4])
    return counts, passed


def paired(rows, left, right):
    wins = []
    losses = []
    services = defaultdict(list)
    for meta, _, _ in rows:
        i = meta["id"]
        d = int(left[i]) - int(right[i])
        if d > 0:
            wins.append(i)
        if d < 0:
            losses.append(i)
        services[meta["service"]].append(d)
    diffs = [(sum(v), len(v)) for v in services.values()]
    rng = random.Random(1117)
    draws = []
    for _ in range(2000):
        sample = rng.choices(diffs, k=len(diffs))
        draws.append(100 * sum(d for d, _ in sample) / sum(n for _, n in sample))
    draws.sort()
    return {
        "wins": wins,
        "losses": losses,
        "deltaPoints": round(100 * (len(wins) - len(losses)) / len(rows), 2),
        "serviceBootstrap95": [round(draws[49], 2), round(draws[1949], 2)],
    }


def summarize(rows, matched):
    report = {}
    for gate, strict in [("examples", False), ("stress", True)]:
        summary = {}
        seen = {}
        for name, order in ORDERS.items():
            summary[name], seen[name] = observe(rows, strict, order, False)
        if matched:
            for name, order in {
                "direct": [],
                **{n + "ThenDirect": v for n, v in ORDERS.items()},
            }.items():
                summary[name], seen[name] = observe(rows, strict, order, True)
            summary["pairedCorrect"] = {
                f"{left}-vs-{right}": paired(rows, seen[left], seen[right])
                for left, right in [
                    ("shippedThenDirect", "direct"),
                    ("shippedThenDirect", "lookupThenDirect"),
                    ("shippedThenDirect", "parentThenDirect"),
                    ("parentAndEditThenDirect", "parentThenDirect"),
                    ("shippedThenDirect", "parentAndEditThenDirect"),
                    ("lookupFirstThenDirect", "lookupThenDirect"),
                    ("editFirstThenDirect", "shippedThenDirect"),
                ]
            }
        report[gate] = summary
    return report


def filtered_cases(rows, audit):
    if [x["id"] for x in audit["rows"]] != [meta["id"] for meta, _, _ in rows]:
        raise ValueError("overlap audit belongs to different queries")
    filtered = []
    removed = {g: 0 for g in GROUPS[2:]}
    structures = defaultdict(set)
    for (meta, scores, receipt), record in zip(rows, audit["rows"], strict=True):
        structures[meta["split"]].add(record["structure"])
        mask = [record["keep"][g] for g in GROUPS[2:]]
        for g, bits in zip(GROUPS[2:], mask, strict=True):
            if len(bits) != meta["cases"][g] or set(bits) - {"0", "1"}:
                raise ValueError("invalid overlap mask")
            removed[g] += bits.count("0")
        if not any("1" in x for x in mask):
            raise ValueError("no novel held case for query")
        adapted = {}
        for name, bits in scores.items():
            adapted[name] = (
                None
                if bits is None
                else [
                    *bits[:2],
                    *[
                        "".join(
                            v
                            for v, keep in zip(grades, valid, strict=True)
                            if keep == "1"
                        )
                        for grades, valid in zip(bits[2:], mask, strict=True)
                    ],
                ]
            )
        filtered.append((meta, adapted, receipt))
    summary = {
        "removedHeld": removed,
        "structures": len(set.union(*structures.values())),
        "sharedBetweenServiceSplits": len(set.intersection(*structures.values())),
    }
    return filtered, summary


def strict_by_structure(controls, audit):
    patterns = {r["id"]: r["structure"] for r in audit["rows"]}
    groups = defaultdict(list)
    for row in controls:
        groups[patterns[row[0]["id"]]].append(row)
    structural = {}
    for pattern, group in sorted(groups.items()):
        entry = {"queries": len(group)}
        for name, order in {
            "direct": [],
            "lookupThenDirect": ORDERS["lookup"],
            "shippedThenDirect": ORDERS["shipped"],
            "lookupFirstThenDirect": ORDERS["lookupFirst"],
        }.items():
            c, _ = observe(group, True, order, True)
            entry[name] = c["correct"]
        structural[pattern] = entry
    return structural


def candidate_ceilings(controls):
    ceilings = {}
    for gate, strict in (("examples", False), ("stress", True)):
        ceiling = {}
        for pool, options in (
            ("modelOnly", [*ORDERS["shipped"], *DIRECT]),
            ("withLookup", [*ORDERS["lookupFirst"], *DIRECT]),
        ):
            ceiling[pool] = sum(
                any(
                    decisions(scores, [label], strict) is not None
                    and all("0" not in bits for bits in scores[label][2:])
                    for label in options
                )
                for _, scores, _ in controls
            )
        ceilings[gate] = ceiling
    return ceilings


def strict_matched_groups(controls):
    matched_groups = {}
    for field in ("split", "stratum"):
        for k in sorted({r[0][field] for r in controls}):
            subset = [r for r in controls if r[0][field] == k]
            stats = {}
            for name, order in {
                "direct": [],
                "lookupThenDirect": ORDERS["lookup"],
                "lookupFirstThenDirect": ORDERS["lookupFirst"],
                "parentThenDirect": ORDERS["parent"],
                "shippedThenDirect": ORDERS["shipped"],
                "editFirstThenDirect": ORDERS["editFirst"],
            }.items():
                counts, _ = observe(subset, True, order, True)
                stats[name] = {
                    k: counts[k] for k in ("correct", "wrong", "abstained", "calls")
                }
            matched_groups[k] = {"queries": len(subset), **stats}
    return matched_groups


def compare(panel, library, direct, audit):
    rows = align(panel, library, direct)
    controls = [r for r in rows if r[0]["control"]]
    result = {
        "allQueries": len(rows),
        "matchedQueries": len(controls),
        "services": len({r[0]["service"] for r in rows}),
        "extraProbes": sum(r["sizes"][1] for r in library["rows"]),
        "all": summarize(rows, False),
        "matched": summarize(controls, True),
        "strictMatchedGroups": {},
    }
    if audit["panel"] != library["panel"]:
        raise ValueError("different overlap panel")
    novel, details = filtered_cases(rows, audit)
    result["independenceAudit"] = details
    result["matchedNovelHeld"] = summarize([r for r in novel if r[0]["control"]], True)
    result["strictByStructure"] = strict_by_structure(controls, audit)
    result["matchedCandidateCeilings"] = candidate_ceilings(controls)
    result["strictMatchedGroups"] = strict_matched_groups(controls)
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    args = p.parse_args()
    print(
        json.dumps(
            compare(
                load("sdk-panel.json"),
                load("sdk-library-grades.json"),
                load("sdk-direct-grades.json"),
                load("sdk-overlap.json"),
            ),
            indent=2,
        )
    )
