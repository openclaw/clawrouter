"""Choose opening reviewers prospectively and grade later translations with other people."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
from statistics import mean

from prefix_choice import route
from replay import MODELS, filtered_release, fit_priors, paired_interval, project_filtered


def digest(value):
    return hashlib.sha256(json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def collect(rows, priors, official, filtered):
    held = {}
    for r in rows:
        if not r["dev"]:
            held[r["direction"], r["doc"], r["segment"]] = r["answers"]
    pairs = {d: route(priors, d)["review"] for d, _, _ in held}
    groups = defaultdict(lambda: defaultdict(list))
    for raw_direction, lines in filtered.items():
        direction = official["normalise_direction"](raw_direction)
        for line in lines:
            editor = line.get("user_id")
            if not isinstance(editor, str) or not editor:
                continue
            for item, grades in zip(line["item"], line["annotation"], strict=True):
                domain, name, idx = official["split_item_id"](item["item_id"])
                doc = domain + "_###_" + name
                answers = held.get((direction, doc, idx))
                if answers is None:
                    continue
                pair = pairs[direction]
                if not all(m in answers for m in pair):
                    continue
                observed = {}
                for m in pair:
                    grade = grades.get(m)
                    if not isinstance(grade, dict):
                        continue
                    score = official["_finite_score"](grade.get("score"))
                    if score is None:
                        continue
                    if item["tgt"].get(m) != answers[m]["text"]:
                        raise ValueError("editor did not see the verified translation")
                    observed[m] = (score, official["count_spans"](grade, "major"))
                if observed:
                    groups[direction, doc][idx].append((editor, observed))
    four = {key for key, vals in held.items() if set(vals) == set(MODELS)}
    return groups, four


def editor_means(screens, joint):
    by_model = defaultdict(lambda: defaultdict(list))
    for editor, grades in screens:
        if joint and len(grades) != 2:
            continue
        for model, grade in grades.items():
            by_model[model][editor].append(grade)
    return {m: {e: (mean(s for s, _ in v), mean(n for _, n in v)) for e, v in editors.items()}
            for m, editors in by_model.items()}


def opening_plan(priors, key, screens, joint):
    direction, doc = key
    pair = route(priors, direction)["review"]
    # The two opening conditions are mutually exclusive.
    if not joint and any(len(grades) == 2 for _, grades in screens):
        return None
    values = editor_means(screens, joint)
    if not all(m in values for m in pair):
        return None
    editors = {}
    for m in pair:
        seed = ["wmt26-opening-editor-v1", direction, doc]
        if not joint:
            seed.append(m)
        editors[m] = min(values[m], key=lambda e: (digest([*seed, e]), e))
    if joint and len(set(editors.values())) != 1:
        raise ValueError("joint opening requires one common reviewer")
    scores = {m: values[m][editors[m]][0] for m in pair}
    return pair, editors, route(priors, direction, scores)["model"]


def later_answers(pair, editors, observed, independent):
    opening_people = set(editors.values())
    result = {}
    for m in pair:
        by_editor = observed.get(m, {})
        people = by_editor.keys() - opening_people if independent else by_editor.keys() & {editors[m]}
        eligible = [by_editor[person] for person in sorted(people)]
        if not eligible:
            return None
        result[m] = dict(score=mean(s for s, _ in eligible), major=mean(n for _, n in eligible))
    return result


def summarize(rows):
    report = {"segments": len(rows), "document_directions": len({(r["direction"], r["doc"]) for r in rows}),
              "documents": len({r["doc"] for r in rows})}
    if not rows:
        return report
    policies = {}
    for name in ("direction", "alternative", "reviewed"):
        chosen = [r["answers"][r["choices"][name]] for r in rows]
        policies[name] = {k: mean(a[k] for a in chosen) for k in ("score", "major")}
    report["policies"] = policies
    changes = [r for r in rows if r["choices"]["reviewed"] != r["choices"]["direction"]]
    report["switched_segments"] = len(changes)
    report["switched_groups"] = len({(r["direction"], r["doc"]) for r in changes})
    report["routed_segments"] = dict(sorted(Counter(r["choices"]["reviewed"] for r in rows).items()))

    # Hindsight upper bounds distinguish candidate quality from selection quality.
    # A deployable opening policy can only make one choice per document/direction.
    group_deltas = defaultdict(float)
    segment_gains = []
    for r in rows:
        incumbent = r["answers"][r["choices"]["direction"]]["score"]
        alternate = r["answers"][r["choices"]["alternative"]]["score"]
        group_deltas[r["direction"], r["doc"]] += alternate - incumbent
        segment_gains.append(max(0, alternate - incumbent))
    report["hindsight_gain_over_direction"] = {
        "one_choice_per_group": sum(max(0, delta) for delta in group_deltas.values()) / len(rows),
        "one_choice_per_segment": mean(segment_gains),
    }
    if report["documents"] > 1:
        report["score_gain_interval"] = paired_interval(rows, "reviewed", "direction")
    return report


def evaluate(groups, four, priors, joint):
    eligible = {k: g for k, g in groups.items() if 0 in g and len(g) > 1}
    plans = {}
    for k, group in eligible.items():
        plan = opening_plan(priors, k, group[0], joint)
        if plan is not None:
            plans[k] = plan
    seal = digest([[*k, list(pair), [editors[m] for m in pair], chosen]
                   for k, (pair, editors, chosen) in sorted(plans.items())])
    same, independent, matched_same, matched_independent, old_panel = [], [], [], [], []
    for (d, doc), (pair, editors, chosen) in sorted(plans.items()):
        choices = dict(direction=pair[0], alternative=pair[1], reviewed=chosen)
        for idx, screens in sorted(eligible[d, doc].items()):
            if idx == 0:
                continue
            observed = editor_means(screens, joint)
            row = dict(direction=d, doc=doc, choices=choices)
            prior = later_answers(pair, editors, observed, False)
            other = later_answers(pair, editors, observed, True)
            if prior is not None:
                same.append({**row, "answers": prior})
            if other is not None:
                independent.append({**row, "answers": other})
                if (d, doc, 0) in four and (d, doc, idx) in four:
                    old_panel.append(independent[-1])
                if prior is not None:
                    matched_same.append(same[-1])
                    matched_independent.append(independent[-1])
    return dict(eligible_groups=len(eligible), opening_groups=len(plans), choices_sha256=seal,
                switched_groups=sum(chosen != pair[0] for pair, _, chosen in plans.values()),
                same=summarize(same), independent=summarize(independent),
                matched_same=summarize(matched_same), matched_independent=summarize(matched_independent),
                previous_four_system_panel_independent=summarize(old_panel))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    args = parser.parse_args()
    official, filtered = filtered_release(args.annotations, args.builder)
    rows = project_filtered(official, filtered)
    rank, overall, directions = fit_priors([r for r in rows if r["dev"] and set(r["answers"]) == set(MODELS)])
    priors = {"rank": rank, "global": overall, "directions": directions}
    if priors != json.loads(Path(__file__).with_name("prefix-priors.json").read_bytes()):
        raise ValueError("development scores differ from the published policy")
    groups, four = collect(rows, priors, official, filtered)
    report = {name: evaluate(groups, four, priors, joint)
              for name, joint in (("joint", True), ("separate", False))}
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
