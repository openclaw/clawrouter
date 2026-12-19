"""Score a selective second call using only answer-check bits to route."""

import csv
from itertools import permutations
import json
from math import comb
from pathlib import Path


def exact_p(rescues, losses):
    n = rescues + losses
    return min(1, 2 * sum(comb(n, i) for i in range(min(rescues, losses) + 1)) / (2 ** n))


def compare(rows, primary, fallback, grade, policy="constraints"):
    direct = peer = selected = replace_all = calls = switches = rescues = losses = oracle = 0
    for row in rows:
        retry = not row[primary + "_accept"]
        switch = retry and row[fallback + "_accept"]
        if policy == "empty_only":
            retry = bool(row[primary + "_blank"])
            switch = retry and not row[fallback + "_blank"]
        elif policy == "empty_or_constraints":
            retry = retry or bool(row[primary + "_blank"])
            switch = retry and not row[fallback + "_blank"] and (row[primary + "_blank"] or row[fallback + "_accept"])
        a, b = row[primary + "_" + grade], row[fallback + "_" + grade]
        result = b if switch else a
        direct += a
        peer += b
        selected += result
        replace_all += b if retry else a
        oracle += max(a, b)
        calls += 1 + int(retry)
        switches += switch
        rescues += result > a
        losses += result < a
    n = len(rows)
    return dict(n=n, primary=direct, fallback=peer, selected=selected, calls=calls, switches=switches,
                rescues=rescues, losses=losses, p=round(exact_p(rescues, losses), 6), oracle=oracle,
                same_calls_unchecked=replace_all,
                same_calls_random_switch=round(direct + (calls - n) * (peer - direct) / n, 3),
                same_switches_random=round(direct + switches * (peer - direct) / n, 3))


def load():
    with Path(__file__).with_name("votes.csv").open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    for row in rows:
        for key in row.keys() - {"prompt_sha256", "rules"}:
            row[key] = int(row[key])
            if key != "constraints" and row[key] not in (0, 1):
                raise ValueError("invalid bit")
    if len(rows) != 288 or len({r["prompt_sha256"] for r in rows}) != len(rows):
        raise ValueError("unexpected cohort")
    return rows


def report(rows):
    models = ("gemini", "qwen", "oss")
    covered = [r for r in rows if r["rules"]]
    return {
        "covered": len(covered),
        "blank_counts": {m: sum(r[m + "_blank"] for r in rows) for m in models},
        "nonblank_diagnostics": {
            a + "_" + b: {
                g: {"primary_blank": compare([r for r in rows if r[a + "_blank"]], a, b, g),
                    "primary_nonblank": compare([r for r in rows if not r[a + "_blank"]], a, b, g),
                    "both_nonblank": compare([r for r in rows if not r[a + "_blank"] and not r[b + "_blank"]], a, b, g),
                    "all_three_nonblank": compare([r for r in rows if not any(r[m + "_blank"] for m in models)], a, b, g),
                    "empty_only": compare(rows, a, b, g, "empty_only"),
                    "empty_or_constraints": compare(rows, a, b, g, "empty_or_constraints")}
                for g in ("strict", "loose")}
            for a, b in permutations(models, 2) if "gemini" in (a, b)},
        "rule_counts": {rule: sum(rule in r["rules"].split("|") for r in rows)
                        for rule in sorted({s for r in covered for s in r["rules"].split("|")})},
        "pairs": {a + "_" + b: {g: compare(rows, a, b, g) for g in ("strict", "loose")}
                  for a, b in permutations(models, 2) if "gemini" in (a, b)},
        "primary_strict_subgroups": {k: compare(v, "gemini", "qwen", "strict") for k, v in {
            "supported": covered, "unsupported": [r for r in rows if not r["rules"]],
            "single": [r for r in rows if r["constraints"] == 1],
            "multiple": [r for r in rows if r["constraints"] > 1]}.items()},
        "covered_strict_disagreements": {
            m: {"rejected_but_strict_passed": sum(not r[m + "_accept"] and r[m + "_strict"] for r in covered),
                "accepted_but_strict_failed": sum(r[m + "_accept"] and not r[m + "_strict"] for r in covered)}
            for m in models},
    }


if __name__ == "__main__":
    print(json.dumps(report(load()), indent=2))
