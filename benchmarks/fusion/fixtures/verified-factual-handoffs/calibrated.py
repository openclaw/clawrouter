"""Fit on original SimpleQA, choose a budgeted factual cascade, score disjoint questions."""

import argparse
import ast
import csv
import hashlib
import json
import re
from bisect import bisect_left
from collections import Counter
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

from disagreement import grade, paired, summarize
from replay import PINS, TOPICS, aligned, archive_rows, asks_for_help, normalize, usable

MODELS = ("qwen3-235b-a22b-2507", "deepseek-v3.1-terminus", "glm-4.6")
ORIGINAL = "simple_qa_test_set.csv"
ORIGINAL_SHA = "feee3f7e7db3617e94e8fcf1977b756ec420ef8568f4e0fcbbe0e92e9d5fc032"
VERIFIED = "simpleqa-verified-0dc97e0d.csv"
GROUPS = (
    "missing",
    "abstention",
    "up_to_4",
    "up_to_12",
    "up_to_32",
    "up_to_80",
    "over_80",
)


def keys_from_csv(cache):
    for name, sha in {**PINS, ORIGINAL: ORIGINAL_SHA}.items():
        with (cache / name).open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != sha:
                raise ValueError(f"source checksum mismatch: {name}")

    def read(name):
        with (cache / name).open(encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))

    original, verified = read(ORIGINAL), read(VERIFIED)
    reserved = {int(row["original_index"]) for row in verified}
    normalized = [normalize(row["problem"]) for row in original]
    duplicates = {key for key, n in Counter(normalized).items() if n > 1}
    verified_counts = Counter(normalize(row["problem"]) for row in verified)
    official = {
        normalize(r["problem"]): r
        for r in verified
        if verified_counts[normalize(r["problem"])] == 1
    }
    excluded_keys = (
        {normalized[i] for i in reserved} | verified_counts.keys() | duplicates
    )
    original_keys = {}
    for i, (key, row) in enumerate(zip(normalized, original, strict=True)):
        if i in reserved or key in excluded_keys:
            continue
        topic = ast.literal_eval(row["metadata"])["topic"]
        if topic in TOPICS | {"History"}:
            original_keys[key] = {**row, "topic": topic}
    return original_keys, official


def group(text):
    if not text:
        return "missing"
    if asks_for_help(text):
        return "abstention"
    return GROUPS[2 + bisect_left((4, 12, 32, 80), len(re.findall(r"\w+", text)))]


def digest(question, prefix=""):
    return hashlib.sha256((prefix + normalize(question)).encode()).digest()


def split(question):
    bucket = int.from_bytes(digest(question), "big") % 10
    return "fit" if bucket < 6 else "selection" if bucket < 8 else "test"


def observations(rows):
    cases = []
    for official, arms in rows:
        records = {m: arms["test", m] for m in MODELS}
        groups = {
            m: group(r["raw_output"] if usable(r) else None) for m, r in records.items()
        }
        cases.append((official["problem"], records, groups))
    return cases


def fit(cases):
    if not cases:
        raise ValueError("empty fit split")
    scores = {}
    successes = Counter()
    prices = Counter()
    for model in MODELS:
        totals, correct = Counter(), Counter()
        for _, records, groups in cases:
            category = groups[model]
            totals[category] += 1
            correct[category] += grade(records[model]) == "A"
            prices[model] += Decimal(str(records[model]["cost"]))
        successes[model] = sum(correct.values())
        prior = Fraction(successes[model], len(cases))
        scores[model] = {
            key: (correct[key] + 12 * prior) / (totals[key] + 12)
            if key != "missing"
            else Fraction(0)
            for key in GROUPS
        }
    lead = min(MODELS, key=lambda m: (-successes[m], prices[m], m))
    return lead, scores


def decide(lead, peer, threshold, scores, request):
    lead_score = scores[lead][request(lead)]
    if (
        peer is not None
        and lead_score <= threshold
        and scores[peer][request(peer)] > lead_score
    ):
        return peer
    return lead


def run(cases, lead, peer, threshold, scores, *, mode="learned", matched_count=0):
    if mode == "hash":
        order = sorted(
            range(len(cases)), key=lambda i: digest(cases[i][0], "request-control:")
        )
        selected = set(order[:matched_count])
    grades, baseline = [], []
    calls = {lead: []}
    switches = 0
    for i, (_, records, groups) in enumerate(cases):

        def request(m, records=records, groups=groups):
            calls.setdefault(m, []).append(records[m])
            return groups[m]

        if mode == "direct":
            source = lead
            if scores[lead][request(lead)] <= threshold and peer is not None:
                request(peer)
                source = peer
        elif mode == "hash":
            source = lead
            lead_score = scores[lead][request(lead)]
            if (
                i in selected
                and peer is not None
                and scores[peer][request(peer)] > lead_score
            ):
                source = peer
        else:
            source = decide(lead, peer, threshold, scores, request)
        grades.append(grade(records[source]))
        baseline.append(grade(records[lead]))
        switches += source != lead
    return {
        **summarize(grades, calls),
        "switched": switches,
        "vs_lead": paired(grades, baseline),
    }, grades


def select(cases, lead, scores):
    if not cases:
        raise ValueError("empty selection split")
    options = [(None, Fraction(-1))]
    options += [
        (p, t) for p in MODELS if p != lead for t in sorted(set(scores[lead].values()))
    ]
    candidates = []
    for peer, t in options:
        row, _ = run(cases, lead, peer, t, scores)
        extra = row["requests_by_model"].get(peer, 0)
        if extra * 4 <= len(cases):
            candidates.append(
                ((-row["correct"], Decimal(row["recorded_usd"]), extra), peer, t)
            )
    _, peer, t = min(candidates, key=lambda c: c[0])
    return peer, t


def report(cases, lead, peer, t, scores):
    fixed = {m: run(cases, m, None, -1, scores) for m in MODELS}
    best = min(
        MODELS,
        key=lambda m: (
            -fixed[m][0]["correct"],
            Decimal(fixed[m][0]["recorded_usd"]),
            m,
        ),
    )
    chosen, grades = run(cases, lead, peer, t, scores)
    direct, _ = run(cases, lead, peer, t, scores, mode="direct")
    control, _ = run(
        cases,
        lead,
        peer,
        t,
        scores,
        mode="hash",
        matched_count=chosen["requests_by_model"].get(peer, 0),
    )
    return {
        "cases": len(cases),
        "fixed": {m: result for m, (result, _) in fixed.items()},
        "pair_opportunity_vs_lead": {
            model: paired(outcomes, fixed[lead][1])
            for model, (_, outcomes) in fixed.items()
            if model != lead
        },
        "strongest_fixed": best,
        "vs_strongest_fixed": paired(grades, fixed[best][1]),
        "learned": chosen,
        "direct": direct,
        "matched_hash": control,
    }


def study(cache):
    original, verified = keys_from_csv(cache)
    # Include the two historical reservation sources even on the new three-family panel.
    archive, reserved = archive_rows(
        cache, original.keys() | verified.keys(), (*MODELS, "claude-sonnet-4", "gpt-5")
    )
    panels, audits = {}, {}
    for name, keys in (("original", original), ("verified", verified)):
        rows, excluded = aligned(
            keys, archive, reserved, False, MODELS, required_text=set()
        )
        audits[name] = {
            "keys": len(keys),
            "reserved": len(keys.keys() & reserved),
            "exclusions": excluded,
            "aligned": len(rows),
        }
        cases = observations(rows)
        if name == "original":
            for part in ("fit", "selection", "test"):
                panels[part] = [case for case in cases if split(case[0]) == part]
        else:
            panels[name] = cases
    lead, scores = fit(panels["fit"])
    peer, threshold = select(panels["selection"], lead, scores)
    return {
        "source_audit": audits,
        "lead": lead,
        "peer": peer,
        "threshold": str(threshold),
        "confidence": {m: {g: str(s) for g, s in v.items()} for m, v in scores.items()},
        "panels": {
            name: report(cases, lead, peer, threshold, scores)
            for name, cases in panels.items()
        },
    }


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("cache", type=Path)
    print(json.dumps(study(cli.parse_args().cache), indent=2))
