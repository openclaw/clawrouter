"""Check outcomes using suffix assessments by editors who did not rate the opening pair."""
from collections import defaultdict
from statistics import mean

from replay import paired_interval


def independent_suffix(suffix, pairs, official, filtered):
    group_keys = {(r["direction"], r["doc"]) for r in suffix}
    observations = defaultdict(list)
    for raw_direction, lines in filtered.items():
        direction = official["normalise_direction"](raw_direction)
        if direction not in pairs:
            continue
        for line in lines:
            for item, assessments in zip(line["item"], line["annotation"], strict=True):
                domain, doc, idx = official["split_item_id"](item["item_id"])
                key = direction, domain + "_###_" + doc
                if key not in group_keys:
                    continue
                for model in pairs[direction]:
                    rating = assessments.get(model)
                    if not isinstance(rating, dict) or not isinstance(item["tgt"].get(model), str):
                        continue
                    score = official["_finite_score"](rating.get("score"))
                    if score is not None:
                        observations[key, idx, model].append((line.get("user_id"), score,
                                                             official["count_spans"](rating, "major")))
    independent, original = [], []
    for row in suffix:
        key = row["direction"], row["doc"]
        models = pairs[key[0]]
        editors = {e for model in models for e, _, _ in observations[key, 0, model]}
        if not editors or not all(isinstance(e, str) and e for e in editors):
            continue
        answers = {}
        for model in models:
            values = observations[key, row["segment"], model]
            if mean(v[1] for v in values) != row["answers"][model]["score"]:
                raise ValueError("editor observations differ from published mean")
            disjoint = [v for v in values if v[0] and v[0] not in editors]
            if disjoint:
                answers[model] = dict(score=mean(v[1] for v in disjoint), major=mean(v[2] for v in disjoint))
        if len(answers) == 2:
            independent.append({**row, "answers": answers})
            original.append(row)
    result = {"eligible_suffixes": len(suffix), "retained_suffixes": len(independent),
              "source_documents": len({r["doc"] for r in independent})}
    if independent:
        for name, cohort in (("independent", independent), ("original", original)):
            summary = {}
            for policy in ("two_reviews", "direction"):
                selected = [r["answers"][r["choices"][policy]] for r in cohort]
                summary[policy] = {k: mean(a[k] for a in selected) for k in ("score", "major")}
            if result["source_documents"] > 1:
                summary["interval"] = paired_interval(cohort, "two_reviews", "direction")
            result[name] = summary
    return result
