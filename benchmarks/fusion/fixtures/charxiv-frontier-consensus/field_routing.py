"""Fit a reader or panel to each requested chart field on other source papers."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import random

from release import load
from replay import MODELS, decide, join, paired

OLDER = {"claude": "Claude-3-Opus", "gpt": "GPT-4V-Turbo", "gemini": "Gemini-1.0-Pro-Vision"}
ARMS = (*MODELS, "panel")
MENUS = {"single": tuple(MODELS), "claude_or_panel": ("claude", "panel"), "all": ARMS}


def valid_ids(generations, grades):
    valid = [set(records) for records in generations.values()]
    for records in grades.values():
        valid.append({key for key, row in records.items() if type(row["score"]) is int and row["score"] in (0, 1)})
    return set.intersection(*valid)


def pool(cache, split, models, fetch):
    suffix = f"{split}_val.json"
    generations = {m: load(cache, f"gen-{name}-{suffix}", fetch) for m, name in models.items()}
    grades = {m: load(cache, f"scores-{name}-{suffix}", fetch) for m, name in models.items()}
    return generations, grades


def cases(rows, metadata):
    output = []
    for figure, field, raw, scores in rows:
        paper = metadata[str(figure)]["paper_id"]
        digest = hashlib.sha256(("charxiv-field:" + paper).encode()).digest()
        switch, third = decide(raw)
        output.append(dict(figure=figure, field=field, paper=paper, fold=int.from_bytes(digest[:4], "big") % 5,
                           third=third, hits={**scores, "panel": scores["gpt" if switch else "claude"]}))
    return output


def fit(training, held_fold, penalty):
    utilities = defaultdict(Counter)
    for row in training:
        if row["fold"] == held_fold:
            continue
        for arm in ARMS:
            extra_calls = 1 + row["third"] if arm == "panel" else 0
            utilities[row["field"]][arm] += 1000 * row["hits"][arm] - penalty * extra_calls
    return {name: {field: max(menu, key=scores.__getitem__) for field, scores in utilities.items()}
            for name, menu in MENUS.items()}


def selections(training, target, penalty):
    profiles = [fit(training, fold, penalty) for fold in range(5)]
    return {name: [profiles[row["fold"]][name].get(row["field"], "claude") for row in target] for name in MENUS}


def comparison(rows, choices, baseline):
    papers = defaultdict(list)
    rescues = losses = 0
    for row, arm, base in zip(rows, choices, baseline, strict=True):
        diff = row["hits"][arm] - row["hits"][base]
        papers[row["paper"]].append(diff)
        rescues += diff > 0
        losses += diff < 0
    return dict(rescues=rescues, losses=losses, paper_interval=paired([(sum(d), len(d)) for d in papers.values()]))


def shuffle_choices(rows, choices):
    rng = random.Random(15171)
    folds = defaultdict(list)
    for row, model in zip(rows, choices, strict=True):
        folds[row["fold"]].append((row["hits"], model))
    draws = []
    for _ in range(500):
        score = 0
        for records in folds.values():
            shuffled = [model for _, model in records]
            rng.shuffle(shuffled)
            score += sum(hits[model] for (hits, _), model in zip(records, shuffled))
        draws.append(score)
    draws.sort()
    return {"mean": sum(draws) / len(draws), "central_95": [draws[12], draws[487]]}


def measure(training, target, penalty):
    chosen = selections(training, target, penalty)
    best = max(MODELS, key=lambda m: sum(r["hits"][m] for r in target))
    fixed = {arm: [arm] * len(target) for arm in ARMS}
    output = {}
    for name, choices in {**fixed, **chosen}.items():
        counts = Counter()
        fields = defaultdict(Counter)
        correct = 0
        for row, arm in zip(target, choices, strict=True):
            correct += row["hits"][arm]
            fields[row["field"]][arm] += 1
            if arm == "panel":
                counts["claude"] += 1
                counts["gpt"] += 1
                counts["gemini"] += row["third"]
            else:
                counts[arm] += 1
        record = dict(correct=correct, calls=dict(counts))
        if name in MENUS:
            record.update(fields=fields, vs_best=comparison(target, choices, fixed[best]),
                          vs_fitted_single=comparison(target, choices, chosen["single"]))
        if name == "single" and penalty == 5:
            record["shuffled"] = shuffle_choices(target, choices)
        output[name] = record
    return dict(best_single=best, questions=len(target), papers=len({r["paper"] for r in target}), policies=output)


def replay(cache, fetch):
    metadata = load(cache, "image_metadata_val.json", fetch)
    results = {}
    for split in ("descriptive", "reasoning"):
        questions = load(cache, f"{split}_val.json", fetch)
        current = pool(cache, split, MODELS, fetch)
        older = pool(cache, split, OLDER, fetch)
        full_rows, new_excluded = join(split, questions, *current)
        _, old_excluded = join(split, questions, *older)
        common = valid_ids(*current) & valid_ids(*older)
        matched = []
        for generations, grades in (current, older):
            included = {m: {k: v for k, v in records.items() if k in common} for m, records in grades.items()}
            rows, _ = join(split, questions, generations, included)
            if len(rows) != len(common):
                raise ValueError("model pool does not cover the common question IDs")
            matched.append(cases(rows, metadata))
        new, old = matched
        full = cases(full_rows, metadata)
        result = dict(excluded={"current": new_excluded, "previous": old_excluded}, common=len(common))
        for name, train, test in (("current_full", full, full), ("current_matched", new, new),
                                  ("transfer", new, old), ("recalibrated", old, old)):
            result[name] = {str(p): measure(train, test, p) for p in (0, 5, 20)}
        results[split] = result
    return results


def reader_input(cache, fetch):
    metadata = load(cache, "image_metadata_val.json", fetch)
    questions = load(cache, "descriptive_val.json", fetch)
    rows, _ = join("descriptive", questions, *pool(cache, "descriptive", MODELS, fetch))
    return {"models": list(MODELS.values()), "rows": [
        {"figure": row["figure"], "field": str(row["field"]), "fold": row["fold"],
         "scores": {name: row["hits"][m] for m, name in MODELS.items()}} for row in cases(rows, metadata)
    ]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fetch", action="store_true", help="download missing pinned JSON to the cache")
    parser.add_argument("--reader-input", action="store_true", help="emit the current descriptive sample for reader_replay.mjs")
    args = parser.parse_args()
    result = reader_input(args.cache, args.fetch) if args.reader_input else replay(args.cache, args.fetch)
    print(json.dumps(result, indent=2))
