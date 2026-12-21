"""Test a fixed strong mixed panel on nine fresh visual tasks."""
import argparse
import json
import random
from collections import Counter
from pathlib import Path
from statistics import mean

from archive import FIELDS, observations
from consensus import assemble, normalize, read_record
from evaluate import compare, matches, medoid, score

MIXED = ("gpt", "qwen", "claude")
TARGET = {
    "booking_web_rating": ["number of reviews", "rating score"],
    "pokemon_3D_recognition": ["nickname", "cp", "location"],
    "monthly_weather_days_count": ["sunny", "rainy", "snowy"],
    "weather_map_climate_type_temperature_parsing": ["weather", "temperature"],
    "landmark_recognition_and_qa": ["landmark name", "city", "country"],
    "landmark_check_two_images": ["same landmark", "same style", "same country"],
    "newspaper_page_parse_and_count": ["number of columns", "number of human pictures", "number of ads sections"],
    "shape_composition_shapes": ["circle", "triangle", "square", "heart", "star", "pentagon", "hexagon", "octagon"],
    "shape_composition_colours": ["red", "orange", "yellow", "green", "blue", "purple", "gray", "black", "pink"],
}


def image_groups(rows):
    """Connected components of questions that share at least one released image path."""
    groups, owners = [], {}
    for i, row in enumerate(rows):
        linked = {owners[p] for p in row["images"] if p in owners}
        group = min(linked) if linked else len(groups)
        if not linked:
            groups.append(set())
        for old in linked - {group}:
            for j in groups[old]:
                for path in rows[j]["images"]:
                    owners[path] = group
            groups[group].update(groups[old])
            groups[old].clear()
        groups[group].add(i)
        for path in row["images"]:
            owners[path] = group
    return [sorted(g) for g in groups if g]


def cluster_interval(groups, deltas):
    rng = random.Random(20261221)
    pairs = [(len(group), sum(deltas[i] for i in group)) for group in groups]
    draws = []
    for _ in range(5000):
        sample = rng.choices(pairs, k=len(pairs))
        draws.append(sum(s for _, s in sample) / sum(n for n, _ in sample))
    draws.sort()
    return [draws[124], draws[4874]]


def record_outcomes(row, order):
    fields, records = TARGET[row["task"]], row["records"]
    callbacks = [lambda m=m: records[m] for m in order]
    primary = read_record(fields, callbacks)
    fill = read_record(fields, callbacks, policy="fill")
    whole = read_record(fields, callbacks, policy="whole")
    expected = assemble(fields, [records[m] for m in order])
    if primary["record"] != expected["record"] or primary["sources"] != expected["sources"]:
        raise ValueError("early exit changed the full-panel decision")
    whole_winner = records[medoid(records, order, fields)]
    if whole["calls"] != primary["calls"] or any(normalize(whole_winner.get(k)) != normalize(whole["record"].get(k))
                                                 for k in fields):
        raise ValueError("early exit changed the full-panel medoid")
    answers = {**records, "field": primary["record"], "fill": fill["record"],
               "medoid": whole["record"]}
    return answers, primary["calls"], fill["calls"]


def evaluate(train, held):
    source_held_images = {p for row in train if row["index"] >= 4 for p in row["images"]}
    target_images = {p for row in held for p in row["images"]}
    excluded = source_held_images | target_images
    calibration = [row for row in train if row["index"] < 4 and
                   excluded.isdisjoint(row["images"])]
    means = {m: mean(score(r["records"][m], r["gold"]) for r in calibration) for m in MIXED}
    order = sorted(MIXED, key=means.get, reverse=True)
    per_case, complete = [], []
    corrections, regressions, repaired, calls = Counter(), Counter(), Counter(), Counter()
    geographic = Counter(complete=0, partial=0, abstained=0, novel_complete=0)
    for i, row in enumerate(held):
        fields, gold = TARGET[row["task"]], row["gold"]
        answers, voted, filled = record_outcomes(row, order)
        calls.update(field=voted, fill=filled, full_agreement_skips=int(voted == 2))
        if all(normalize(answers[m].get(k)) is not None for m in order for k in fields):
            complete.append(i)
        primary_correct = matches(answers[order[0]], gold)
        for method in ("field", "fill"):
            correct = matches(answers[method], gold)
            missing = {k for k in fields if normalize(answers[order[0]].get(k)) is None}
            repaired[method] += len((correct - primary_correct) & missing)
            corrections[method] += len(correct - primary_correct - missing)
            regressions[method] += len(primary_correct - correct)
        if row["task"] == "landmark_recognition_and_qa":
            present = sum(k in answers["field"] for k in fields)
            if present == len(fields):
                geographic["complete"] += 1
                geographic["novel_complete"] += all(
                    any(normalize(answers[m].get(k)) != normalize(answers["field"][k]) for k in fields)
                    for m in order)
            else:
                geographic["partial" if present else "abstained"] += 1
        per_case.append({m: score(r, gold) for m, r in answers.items()})
    scores = {m: mean(r[m] for r in per_case) for m in per_case[0]}
    models = list(held[0]["records"])
    best = max(models, key=scores.get)
    best_panel = max(order, key=scores.get)
    groups = image_groups(held)
    deltas = [r["field"] - r[best] for r in per_case]
    task_results, omitted = {}, []
    for task in TARGET:
        inside = [r for row, r in zip(held, per_case, strict=True) if row["task"] == task]
        outside = [r for row, r in zip(held, per_case, strict=True) if row["task"] != task]
        task_results[task] = {m: mean(r[m] for r in inside) for m in ["field", "fill", best]}
        omitted.append(mean(r["field"] for r in outside) - max(mean(r[m] for r in outside) for m in models))
    best_field_changes = {}
    for method in ("field", "medoid"):
        counts = Counter(corrected_populated=0, incorrect_replacements=0, recovered_absences=0)
        for row in held:
            answers, _, _ = record_outcomes(row, order)
            before = matches(answers[best], row["gold"])
            after = matches(answers[method], row["gold"])
            missing = {k for k in row["gold"] if normalize(answers[best].get(k)) is None}
            counts.update(corrected_populated=len(after - before - missing),
                          incorrect_replacements=len(before - after), recovered_absences=len((after - before) & missing))
        best_field_changes[method] = counts
    complete_scores = {m: mean(per_case[i][m] for i in complete) if complete else None for m in scores}
    return dict(calibration=len(calibration), order=order, held=len(held), fields=sum(len(r["gold"]) for r in held),
                distinct_image_paths=len(target_images), image_groups=len(groups), largest_group=max(map(len, groups)),
                scores=scores, calls=calls, strongest=best, strongest_in_panel=best_panel,
                vs_best=compare([r["field"] for r in per_case], [r[best] for r in per_case]),
                paired_cluster_interval=cluster_interval(groups, deltas), by_task=task_results,
                leave_task_out_delta=[min(omitted), max(omitted)], complete=len(complete),
                complete_scores=complete_scores, corrected_populated=corrections, incorrect_replacements=regressions,
                recovered_absences=repaired, geographic_tuples=geographic, changes_from_best=best_field_changes)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    cache = parser.parse_args().cache
    print(json.dumps(evaluate(observations(cache, FIELDS), observations(cache, TARGET)), indent=2))
