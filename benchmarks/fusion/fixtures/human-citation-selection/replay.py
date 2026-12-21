"""Evaluate a citation-support selector against ALCE's independent human ratings."""

import argparse
import hashlib
import json
import re
from collections import Counter
from fractions import Fraction
from pathlib import Path
from statistics import mean

FILES = {
    "utility": "1d84b8a96a4ff29dc0678b35e33ea535e9f22d2313a212e41c4ce06d7a58e5ff",
    "citations": "cfed9293752413d7c7631f36524dd4ee9ef58b209cdf9c63f6fc1e280b43cca6",
}
ROLES = ("direct", "vicuna", "rerank4", "interactive")
POLICIES = {
    "two_families": ("direct", "vicuna"),
    "direct_and_rerank": ("direct", "rerank4"),
    "all": ROLES,
    "all_gpt_workflows": ("direct", "rerank4", "interactive"),
}


def identify(name):
    if "vicuna-13b" in name:
        return "vicuna"
    if "sample4.json.rerank" in name:
        return "rerank4"
    if "_interact_" in name:
        return "interactive"
    if "gpt-35-turbo" in name and "ndoc5" in name:
        return "direct"
    raise ValueError("unknown ALCE system")


def answer_text(text):
    return " ".join(re.sub(r"\s*\[\d+(?:\s*[,;]\s*\d+)*\]", "", text).split())


def support(labels):
    if any(type(label) is not int or label not in (0, 1) for label in labels):
        raise ValueError("unexpected sentence support label")
    return Fraction(sum(labels), len(labels)) if labels else Fraction(0)


def load_archive(cache, tag):
    data = (cache / f"human_eval_{tag}_completed.json").read_bytes()
    if hashlib.sha256(data).hexdigest() != FILES[tag]:
        raise ValueError("incorrect ALCE archive checksum")
    return json.loads(data)


def align(citations, utilities):
    roles = {identify(name): name for name in citations}
    if (
        set(roles) != set(ROLES)
        or len(roles) != len(citations)
        or set(citations) != set(utilities)
    ):
        raise ValueError("inconsistent system pool")
    panels = {}
    for role, name in roles.items():
        records = {}
        c, u = citations[name], utilities[name]
        if c.keys() - {"overall_results"} != u.keys() - {"overall_results"}:
            raise ValueError("different utility and citation identifiers")
        for key in c.keys() - {"overall_results"}:
            r, v = c[key], u[key]
            question = r["question"]
            if (
                r["id"] != key
                or v["id"] != key
                or question != v["question"]
                or question in records
                or len(r["automatic_recall_scores"]) != len(r["sentences"])
                or type(v["utility_score"]) is not int
                or not 1 <= v["utility_score"] <= 5
            ):
                raise ValueError("unaligned question or rating")
            records[question] = (
                support(r["automatic_recall_scores"]),
                support([s["sentence_recall_score"] for s in r["sentences"]]),
                v["utility_score"]
                if answer_text(v["output"]) == answer_text(r["output"])
                else None,
            )
        panels[role] = records
    questions = set(panels["direct"])
    if len(questions) != 100 or any(set(p) != questions for p in panels.values()):
        raise ValueError("expected 100 shared original questions")
    return [{role: panels[role][q] for role in ROLES} for q in sorted(questions)]


def choose(options, auto):
    return max(options, key=auto.__getitem__)


def rounded(values):
    return round(float(mean(values)), 6)


def comparisons(left, right):
    differences = [a - b for a, b in zip(left, right, strict=True)]
    return {
        "difference": rounded(differences),
        "wins": sum(d > 0 for d in differences),
        "ties": sum(d == 0 for d in differences),
        "losses": sum(d < 0 for d in differences),
    }


def evaluate(cases, field):
    if field == 2:
        cases = [
            case for case in cases if all(r[field] is not None for r in case.values())
        ]
    fixed = {role: [case[role][field] for case in cases] for role in ROLES}
    best = max(ROLES, key=lambda role: sum(fixed[role]))
    selected = {}
    route_values = {}
    for name, options in POLICIES.items():
        picks = [
            choose(options, {role: case[role][0] for role in options}) for case in cases
        ]
        values = [case[role][field] for case, role in zip(cases, picks, strict=True)]
        route_values[name] = values
        selected[name] = {
            "mean": rounded(values),
            "picks": dict(Counter(picks)),
            "versus_direct": comparisons(values, fixed["direct"]),
            "versus_best_fixed": comparisons(values, fixed[best]),
        }
    return {
        "questions": len(cases),
        "fixed_means": {role: rounded(v) for role, v in fixed.items()},
        "best_fixed": best,
        "best_whole_answer_with_hindsight": rounded(
            [max(r[field] for r in case.values()) for case in cases]
        ),
        "selection": selected,
        "all_versus_gpt_workflows": comparisons(
            route_values["all"], route_values["all_gpt_workflows"]
        ),
    }


def vicuna_switches(cases):
    changes = {"automatic_tie": [], "strict_score_win": []}
    for case in cases:
        auto = {role: case[role][0] for role in ROLES}
        other = choose(POLICIES["all_gpt_workflows"], auto)
        if choose(ROLES, auto) == "vicuna":
            bucket = (
                "automatic_tie" if auto["vicuna"] == auto[other] else "strict_score_win"
            )
            changes[bucket].append(case["vicuna"][1] - case[other][1])
    return {
        kind: {
            "questions": len(diffs),
            "human_support_change_over_full_panel": round(
                float(sum(diffs) / len(cases)), 6
            ),
        }
        for kind, diffs in changes.items()
    }


def run(cache):
    c, u = load_archive(cache, "citations"), load_archive(cache, "utility")
    if set(c) != {"asqa", "eli5"} or set(u) != set(c):
        raise ValueError("unexpected human panel")
    results = {}
    for dataset in sorted(c):
        cases = align(c[dataset], u[dataset])
        results[dataset] = {
            "human_citation_support": evaluate(cases, 1),
            "human_utility": evaluate(cases, 2),
            "vicuna_switches": vicuna_switches(cases),
        }
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(run(parser.parse_args().cache), indent=2))
