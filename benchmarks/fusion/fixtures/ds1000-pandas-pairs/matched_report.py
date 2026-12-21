"""Grade frozen local proposals and compare same-family and mixed retries."""

import argparse
import ast
import hashlib
import json
import subprocess
from pathlib import Path

from matched_draws import FAMILIES, PINS, SEEDS, key, requests, tasks
from replay import HERE, grade, pinned

USAGE = ("prompt_tokens", "output_tokens", "elapsed_ns")


def grade_study(cache, part, archive):
    jobs = requests(cache, part)
    expected = {label: key(req) for label, req in jobs.items()}
    if (
        archive["models"] != PINS
        or archive["requests"] != expected
        or set(archive["records"]) != set(expected.values())
    ):
        raise ValueError("model or request inventory changed")
    batch = []
    for t in tasks(cache, part):
        m = t["metadata"]
        codes = {"reference": t["reference_code"]}
        for family in FAMILIES:
            for draw in SEEDS:
                label = family + "/" + draw
                ident = expected[f"{m['problem_id']}/{label}"]
                r = archive["records"][ident]
                text = r["answer"]
                if (
                    r["model"] != FAMILIES[family]
                    or text is not None
                    and (
                        r["stop"] != "stop"
                        or hashlib.sha256(text.encode()).hexdigest()
                        != r["answer_sha256"]
                    )
                ):
                    raise ValueError("candidate receipt differs")
                if any(type(r[k]) is not int or r[k] < 0 for k in USAGE):
                    raise ValueError("invalid recorded usage")
                codes[label] = text
        batch.append(
            {
                "id": m["problem_id"],
                "origin": m["perturbation_origin_id"],
                "count": m["test_case_cnt"],
                "context": t["code_context"],
                "codes": codes,
            }
        )
    upstream = pinned(cache, "test_ds1000.py", False).decode()
    (fn,) = [
        n
        for n in ast.parse(upstream).body
        if isinstance(n, ast.FunctionDef) and n.name == "postprocess"
    ]
    out = grade(
        cache,
        {
            "tasks": batch,
            "panel": "matched-draws",
            "postprocessor": ast.get_source_segment(upstream, fn),
        },
    )
    for row in out["rows"]:
        for label, score in row["scores"].items():
            if label == "reference":
                continue
            ident = expected[f"{row['id']}/{label}"]
            r = archive["records"][ident]
            score.update(
                request=ident,
                answer_sha256=r["answer_sha256"],
                stop=r["stop"],
                **{k: r[k] for k in USAGE},
            )
    return {"part": part, "seal": archive["seal"], "models": PINS, **out}


def policies(rows):
    public = {
        r["id"]: {
            n: {"available": s["available"], "public": s["public"]}
            for n, s in r["scores"].items()
            if n != "reference"
        }
        for r in rows
    }
    output = subprocess.run(
        ["node", HERE / "matched_select.mjs"],
        input=json.dumps(public),
        check=True,
        capture_output=True,
        text=True,
    )
    routed = json.loads(output.stdout)
    all_policies = {}
    for row in rows:
        i = str(row["id"])
        plans = {
            label: {"choice": label, "reads": [label]}
            for label in row["scores"]
            if label != "reference"
        }
        plans.update(routed[i])
        for name, plan in plans.items():
            all_policies.setdefault(name, {})[i] = plan
    return all_policies


def summarize(rows):
    plans = policies(rows)
    totals = {}
    for name, cases in plans.items():
        t = {
            "held_tasks": 0,
            "held_cases": 0,
            "full_tasks": 0,
            "public_pass_held_fail": 0,
            "calls": 0,
            "switches": 0,
            **dict.fromkeys(USAGE, 0),
        }
        for row in rows:
            plan = cases[str(row["id"])]
            scores = row["scores"]
            chosen = scores[plan["choice"]]
            t["held_tasks"] += all(chosen["held"])
            t["held_cases"] += sum(chosen["held"])
            t["full_tasks"] += chosen["full"]
            t["public_pass_held_fail"] += chosen["public"] and not all(chosen["held"])
            t["switches"] += plan["choice"] != plan["reads"][0]
            t["calls"] += len(plan["reads"])
            for leg in plan["reads"]:
                for k in USAGE:
                    t[k] += scores[leg][k]
        totals[name] = t
    contrasts = {}
    for family in FAMILIES:
        peer = next(f for f in FAMILIES if f != family)
        same, mixed = (plans[family + "/" + f] for f in (family, peer))
        wins, losses = [], []
        ceilings = {family: 0, peer: 0}
        for row in rows:
            i = str(row["id"])
            a, b = same[i], mixed[i]
            if len(a["reads"]) != len(b["reads"]):
                raise ValueError("unmatched dispatch")
            s = row["scores"]
            x, y = (all(s[p["choice"]]["held"]) for p in (a, b))
            if x != y:
                (wins if y else losses).append(row["id"])
            for alt in (family, peer):
                ceilings[alt] += all(s[family + "/first"]["held"]) or all(
                    s[alt + "/second"]["held"]
                )
        contrasts[family] = {
            "mixed_wins": wins,
            "mixed_losses": losses,
            "held_pair_ceilings": ceilings,
        }
    return {"policies": totals, "paired": contrasts, "selections": plans}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="action", required=True)
    g = sub.add_parser("grade")
    g.add_argument("cache", type=Path)
    g.add_argument("part", choices=("initial", "transfer"))
    g.add_argument("responses", type=Path)
    s = sub.add_parser("summarize")
    s.add_argument("grades", type=Path)
    a = p.parse_args()
    if a.action == "grade":
        out = grade_study(a.cache, a.part, json.loads(a.responses.read_bytes()))
    else:
        out = summarize(json.loads(a.grades.read_bytes())["rows"])
    print(json.dumps(out, indent=2, sort_keys=True))
