"""Grade the three immutable repair treatments, then replay public-only selection."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

from checked_repair import ARMS, collect
from matched_draws import tasks
from matched_report import USAGE, postprocessor
from public_errors import ANCHOR, read
from replay import HERE, grade

CONTROLS = {"blindQwen": "qwen/second", "blindLlama": "llama/second"}


def grade_repairs(cache, part):
    run = collect(cache, part, "replay")
    batch = []
    for t in tasks(cache, part):
        meta = t["metadata"]
        ident = meta["problem_id"]
        if f"{ident}/draft" not in run["names"]:
            continue
        codes = {"reference": t["reference_code"]}
        for arm in ARMS:
            r = run["records"][run["names"][f"{ident}/{arm}"]]
            codes[arm] = (
                r["answer"]
                if r["stop"] == "stop" and r["projection"]["deliverable"]
                else None
            )
        batch.append(
            {
                "id": ident,
                "origin": meta["perturbation_origin_id"],
                "count": meta["test_case_cnt"],
                "context": t["code_context"],
                "codes": codes,
            }
        )
    native = grade(
        cache,
        {
            "tasks": batch,
            "panel": "matched-draws",
            "postprocessor": postprocessor(cache),
        },
    )
    for row in native["rows"]:
        for arm in ARMS:
            rid = run["names"][f"{row['id']}/{arm}"]
            r = run["records"][rid]
            row["scores"][arm].update(
                request=rid,
                answer_sha256=hashlib.sha256(r["answer"].encode()).hexdigest(),
                stop=r["stop"],
                **{k: r[k] for k in USAGE},
            )
    return {
        "part": part,
        "repairSeal": run["seal"],
        "anchorSeal": read(f"matched-{part}.json")["seal"],
        **native,
    }


def join(study, repairs):
    if study["part"] != repairs["part"] or study["seal"] != repairs["anchorSeal"]:
        raise ValueError("repair and anchor panels differ")
    by_id = {r["id"]: r for r in repairs["rows"]}
    expected = {r["id"] for r in study["rows"] if not r["scores"][ANCHOR]["public"]}
    if len(by_id) != len(repairs["rows"]) or set(by_id) != expected:
        raise ValueError("unexpected repair inventory")
    rows = []
    for row in study["rows"]:
        ident = row["id"]
        r = by_id.get(ident)
        if r and r["origin"] != row["origin"]:
            raise ValueError("repair origin differs")
        candidates = {a: row["scores"][label] for a, label in CONTROLS.items()}
        candidates.update({arm: r["scores"][arm] if r else None for arm in ARMS})
        rows.append({"id": ident, "anchor": row["scores"][ANCHOR], "peers": candidates})
    return rows


def summarize(rows):
    public = [
        {
            "id": r["id"],
            "anchor": r["anchor"]["public"],
            "peers": {
                arm: {k: c[k] for k in ("available", "public")}
                if c is not None
                else None
                for arm, c in r["peers"].items()
            },
        }
        for r in rows
    ]
    raw = subprocess.run(
        ["node", HERE / "checked_repair_select.mjs"],
        input=json.dumps(public),
        text=True,
        capture_output=True,
        check=True,
    )
    plans = json.loads(raw.stdout)
    results = {}
    for arm in ("direct", *CONTROLS, *ARMS, "repairThenQwen", "repairThenLlama"):
        counts = dict.fromkeys(
            ("held", "full", "calls", "retryPublicPass", "pairCeiling", *USAGE), 0
        )
        wins, losses, switches, solved = [], [], [], []
        leg_counts = {"anchor": len(rows)}
        for r in rows:
            anchor = r["anchor"]
            ident = r["id"]
            plan = plans[str(ident)].get(arm, {"reads": [], "choice": "anchor"})
            attempts = [anchor]
            for leg in plan["reads"]:
                attempts.append(r["peers"][leg])
                leg_counts[leg] = leg_counts.get(leg, 0) + 1
            chosen = anchor
            if plan["choice"] != "anchor":
                switches.append(ident)
                chosen = r["peers"][plan["choice"]]
            held = all(chosen["held"])
            if held:
                solved.append(ident)
            if held != all(anchor["held"]):
                (wins if held else losses).append(ident)
            counts["held"] += held
            counts["full"] += chosen["full"]
            counts["pairCeiling"] += any(all(x["held"]) for x in attempts)
            counts["retryPublicPass"] += sum(int(x["public"]) for x in attempts[1:])
            counts["calls"] += len(attempts)
            for x in attempts:
                for k in USAGE:
                    counts[k] += x[k]
        results[arm] = {
            **counts,
            "legCounts": leg_counts,
            "wins": wins,
            "losses": losses,
            "switches": switches,
            "solved": solved,
        }
    return results


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="action", required=True)
    g = sub.add_parser("grade")
    g.add_argument("cache", type=Path)
    g.add_argument("part", choices=("initial", "transfer"))
    sub.add_parser("score")
    a = p.parse_args()
    if a.action == "grade":
        result = grade_repairs(a.cache, a.part)
    else:
        result = {
            part: summarize(
                join(read(f"matched-{part}.json"), read(f"checked-repair-{part}.json"))
            )
            for part in ("initial", "transfer")
        }
    print(json.dumps(result, sort_keys=True, indent=2))
