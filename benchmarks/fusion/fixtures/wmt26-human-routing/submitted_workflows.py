"""Compare finished WMT26 workflow submissions on translations graded together."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
from statistics import mean

from replay import development_document, filtered_release, paired_interval, route


def comparisons(direction, policy):
    incumbent = route(policy, direction)
    return {
        "UvA-MT": ("UvA-MT", "GPT 5.5"),
        "Grammatist": ("Grammatist", "GPT 5.5"),
        "MakotoAI": ("MakotoAI", incumbent),
        "Wayfinder": ("Wayfinder", incumbent),
        "SCIR-TG-MT": ("SCIR-TG-MT", "DeepSeek V4 Pro"),
        "Grammatist vs direction": ("Grammatist", incumbent),
    }


def paired_screens(official, filtered, policy, displayed, *, comparisons_for=comparisons):
    pairs = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for raw_direction, lines in filtered.items():
        direction = official["normalise_direction"](raw_direction)
        contrasts = comparisons_for(direction, policy)
        for line in lines:
            editor = line.get("user_id")
            if not isinstance(editor, str) or not editor:
                continue
            for item, grades in zip(line["item"], line["annotation"], strict=True):
                domain, name, idx = official["split_item_id"](item["item_id"])
                doc = domain + "_###_" + name
                if development_document(doc):
                    continue
                key = (direction, doc, idx)
                for label, (workflow, solo) in contrasts.items():
                    if workflow not in grades or solo not in grades:
                        continue
                    observation = {}
                    for model in (workflow, solo):
                        grade = grades[model]
                        if not isinstance(grade, dict):
                            break
                        score = official["_finite_score"](grade.get("score"))
                        if score is None:
                            break
                        if item["tgt"].get(model) != displayed[(*key, model)]:
                            raise ValueError("joint reviewer saw a different translation")
                        observation[model] = dict(score=score, major=official["count_spans"](grade, "major"))
                    if len(observation) == 2:
                        pairs[label][key][editor].append(observation)
    return pairs


def average_reviewers(editors):
    # One vote per person; separate screens never create a synthetic paired review.
    first_review = next(iter(editors.values()))[0]
    return {model: {k: mean(mean(r[model][k] for r in repeats) for repeats in editors.values())
                    for k in ("score", "major")} for model in first_review}


def summarize(rows):
    if not rows:
        return {"segments": 0}
    policies = {p: {k: mean(r["answers"][r["choices"][p]][k] for r in rows)
                    for k in ("score", "major")} for p in ("workflow", "solo")}
    deltas = [r["answers"][r["choices"]["workflow"]]["score"] - r["answers"][r["choices"]["solo"]]["score"]
              for r in rows]
    return dict(segments=len(rows), documents=len({r["doc"] for r in rows}),
                directions=len({r["direction"] for r in rows}), policies=policies, gain=mean(deltas),
                better=sum(d > 0 for d in deltas), worse=sum(d < 0 for d in deltas), tied=deltas.count(0),
                interval=paired_interval(rows, "workflow", "solo"))


def compare(official, filtered, policy):
    scores, displayed, rejected = official["extract_item_system_evidence"](filtered)
    if any(rejected.values()):
        raise ValueError("retained score lacks displayed text")
    pairs = paired_screens(official, filtered, policy, displayed)
    joint, aggregate = defaultdict(list), defaultdict(list)
    keys = sorted({(d, doc, idx) for d, doc, idx, _ in scores if not development_document(doc)})
    for key in keys:
        d, doc, _ = key
        for label, (workflow, solo) in comparisons(d, policy).items():
            if (*key, workflow) not in scores or (*key, solo) not in scores:
                continue
            row = dict(direction=d, doc=doc, choices=dict(workflow=workflow, solo=solo))
            answers = {}
            for m in (workflow, solo):
                grade = scores[(*key, m)]
                answers[m] = dict(score=grade["score"], major=grade["major_errors"])
            aggregate[label].append({**row, "answers": answers})
            editors = pairs[label].get(key)
            if editors:
                joint[label].append({**row, "answers": average_reviewers(editors)})
    result = {label: dict(same_screen=summarize(joint[label]), all_paired_items=summarize(aggregate[label]))
              for label in comparisons("", policy)}
    for label in ("Grammatist", "Grammatist vs direction"):
        dictionary_rows = joint[label]
        result[label]["same_screen_by_direction"] = {
            d: summarize([r for r in dictionary_rows if r["direction"] == d])
            for d in sorted({r["direction"] for r in dictionary_rows})}
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    args = parser.parse_args()
    policy = json.loads(Path(__file__).with_name("policy.json").read_bytes())
    official, filtered = filtered_release(args.annotations, args.builder)
    print(json.dumps(compare(official, filtered, policy), indent=2))
