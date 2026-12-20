"""Verify the WMT26 release, fit a one-call policy and score it on held-out documents."""

import argparse
import hashlib
import json
import math
import random
import runpy
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path
from statistics import mean

MODELS = ("GPT 5.5", "Gemini 3.1 Pro", "DeepSeek V4 Pro", "GPT OSS 120B")
ANNOTATIONS_SHA = "6023795cc592864a9d67ed6daaaada283041d0a8c87c4bfb4c3e5ae276c73b28"
BUILDER_SHA = "2d662d3ec92a889a26671e8229fb7f76b74e5f32b8d5652481c2c981d37d6a1f"


def verify(path, expected):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
            raise ValueError("Unexpected release file: " + path.name)


def filtered_release(annotations, builder):
    verify(builder, BUILDER_SHA)
    verify(annotations, ANNOTATIONS_SHA)
    official = runpy.run_path(str(builder))
    with annotations.open() as stream:
        raw = json.load(stream)
    lines = {direction: items for direction, items in raw.items() if isinstance(items, list)}
    content = official["apply_resets_and_remove_noncontent"](lines)
    valid, _ = official["remove_non_displayed_annotations"](content)
    filtered, _, _ = official["remove_low_reliability_users"](valid)
    return official, filtered


def development_document(doc):
    group = hashlib.sha256(("wmt26-fusion-v1/" + doc).encode()).hexdigest()
    return int(group, 16) % 5 < 2


def project_filtered(official, filtered):
    scores, translations, rejected = official["extract_item_system_evidence"](filtered)
    if any(rejected.values()):
        raise ValueError("Retained rating lacks a displayed translation")
    items = defaultdict(dict)
    for (direction, doc, segment, model), score in scores.items():
        if model in MODELS:
            key = direction, doc, segment
            items[key][model] = dict(score=score["score"], major=score["major_errors"],
                                     text=translations[direction, doc, segment, model],
                                     assessments=int(score["n_annotations"]))
    rows = []
    for (direction, doc, segment), answers in sorted(items.items()):
        rows.append(dict(direction=direction, doc=doc, segment=segment, dev=development_document(doc), answers=answers))
    return rows


def project(annotations, builder):
    return project_filtered(*filtered_release(annotations, builder))


def fit_priors(dev, models=MODELS):
    global_means = {m: mean(row["answers"][m]["score"] for row in dev) for m in models}
    rank = sorted(models, key=lambda m: -global_means[m])
    groups = defaultdict(list)
    for row in dev:
        groups[row["direction"]].append(row["answers"])
    priors = {}
    for direction, answers in sorted(groups.items()):
        priors[direction] = {m: (sum(a[m]["score"] for a in answers) + 30 * global_means[m]) /
                             (len(answers) + 30) for m in rank}
    return rank, global_means, priors


def fit(dev):
    rank, _, priors = fit_priors(dev)
    overrides = {}
    for direction, scores in priors.items():
        winner = max(rank, key=scores.get)
        if winner != rank[0]:
            overrides[direction] = winner
    return rank, {"defaultModel": rank[0], "domains": overrides}


def route(policy, direction):
    return policy["domains"].get(direction, policy["defaultModel"])


def ngrams(text):
    chars = "".join(text.split())
    return [Counter(chars[i:i+n] for i in range(len(chars)-n+1)) for n in range(1, 7)]


def agreement(left, right):
    precision = []
    recall = []
    for a, b in zip(left, right):
        if a and b:
            overlap = (a & b).total()
            precision.append(overlap / a.total())
            recall.append(overlap / b.total())
    if not any(precision):
        return 0.
    p, r = mean(precision), mean(recall)
    return 2*p*r / (p+r)


def consensus(answers, rank):
    grams = {m: ngrams(answers[m]["text"]) for m in rank}
    utilities = defaultdict(list)
    for a, b in combinations(rank, 2):
        value = agreement(grams[a], grams[b])
        utilities[a].append(value)
        utilities[b].append(value)
    return max(rank, key=lambda m: math.fsum(utilities[m]))


def fit_escalation(dev, policy, rank):
    deltas = defaultdict(list)
    for row in dev:
        answers = row["answers"]
        direction = row["direction"]
        incumbent = route(policy, direction)
        peer = consensus(answers, rank)
        if peer != incumbent:
            deltas[direction].append(answers[peer]["score"] - answers[incumbent]["score"])
    return {direction for direction, gains in deltas.items() if sum(gains) / (len(gains) + 30) > 1}


def paired_interval(rows, policy, baseline, *, seed=12715):
    blocks = defaultdict(list)
    for row in rows:
        answers = row["answers"]
        delta = answers[row["choices"][policy]]["score"] - answers[row["choices"][baseline]]["score"]
        blocks[row["doc"]].append(delta)
    sums = [(sum(deltas), len(deltas)) for deltas in blocks.values()]
    rng = random.Random(seed)
    differences = []
    for _ in range(2500):
        simulated = rng.choices(sums, k=len(sums))
        differences.append(sum(s for s, _ in simulated) / sum(n for _, n in simulated))
    differences.sort()
    return [round(differences[int(len(differences)*q)], 3) for q in (.025, .975)]


def summarize(rows, baseline):
    policies = {}
    for key in rows[0]["choices"]:
        values = [row["answers"][row["choices"][key]] for row in rows]
        before = [row["answers"][baseline]["major"] > 0 for row in rows]
        after = [v["major"] > 0 for v in values]
        policies[key] = dict(score=mean(v["score"] for v in values), major=mean(v["major"] for v in values),
                             major_removed=sum(x and not y for x, y in zip(before, after)),
                             major_introduced=sum(y and not x for x, y in zip(before, after)))
    return dict(n=len(rows), documents=len({r["doc"] for r in rows}), directions=len({r["direction"] for r in rows}),
                policies=policies, route_delta_ci=paired_interval(rows, "direction", baseline))


def evaluate(rows):
    complete = [r for r in rows if all(m in r["answers"] for m in MODELS)]
    dev = [r for r in complete if r["dev"]]
    test = [r for r in complete if not r["dev"]]
    rank, policy = fit(dev)
    anchor = rank[0]
    escalate = fit_escalation(dev, policy, rank)
    for row in test:
        a = row["answers"]
        votes = Counter(v["text"] for v in a.values())
        row["choices"] = {m: m for m in rank}
        row["choices"].update(direction=route(policy, row["direction"]), mbr=consensus(a, rank),
                              vote=max(rank, key=lambda m: votes[a[m]["text"]]),
                              oracle=max(rank, key=lambda m: a[m]["score"]))
        choices = row["choices"]
        choices["adaptive"] = choices["mbr"] if row["direction"] in escalate else choices["direction"]
    primary = summarize(test, anchor)
    primary["escalation_directions"] = sorted(escalate)
    primary["adaptive_calls"] = len(test) + 3 * sum(r["direction"] in escalate for r in test)
    primary["adaptive_vs_direction_ci"] = paired_interval(test, "adaptive", "direction")
    primary["mbr_delta_ci"] = paired_interval(test, "mbr", anchor)
    seen = {r["doc"] for r in complete}
    used_models = {anchor, *policy["domains"].values(), "GPT 5.5"}
    paired = [r for r in rows if used_models <= r["answers"].keys()]
    cohorts = dict(new_documents=[r for r in paired if r["doc"] not in seen],
                   partial_test=[r for r in paired if not r["dev"] and len(r["answers"]) < len(MODELS)])
    transfer = {}
    for name, cohort in cohorts.items():
        for row in cohort:
            row["choices"] = {anchor: anchor, "GPT 5.5": "GPT 5.5", "direction": route(policy, row["direction"])}
        transfer[name] = summarize(cohort, anchor)
    return dict(development=len(dev), policy=policy, primary=primary, transfer=transfer)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    args = parser.parse_args()
    result = evaluate(project(args.annotations, args.builder))
    if result["policy"] != json.loads(Path(__file__).with_name("policy.json").read_text()):
        raise ValueError("Fitted policy differs from the published table")
    print(json.dumps(result, indent=2))
