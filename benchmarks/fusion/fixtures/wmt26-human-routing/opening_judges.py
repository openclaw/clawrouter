"""Measure automatic review of the opening against human scores on later translations."""
import json
import math
from pathlib import Path
from statistics import mean

from prefix_choice import route
from replay import MODELS, paired_interval, verify


def read_openings(root, wanted):
    import pyarrow.parquet as pq
    names = {"evaluation-gpt_56_sol_medium_no_ref-official.parquet": "Sol medium",
             "evaluation-gpt56_terra_no_ref-official.parquet": "Terra"}
    manifest = json.loads(Path(__file__).with_name("opening-judge-sources.json").read_text())
    candidates, judges = {}, {}
    for name, digest in manifest.items():
        path = root / name
        verify(path, digest)
        is_judge = path.parent.name == "baselines"
        columns = (["variant", "task", "item_id", "system", "t2_score"] if is_judge else
                   ["collection", "item_id", "system", "src", "hyp"])
        target = judges.setdefault(names[path.name], {}) if is_judge else candidates
        for row in pq.read_table(path, columns=columns).to_pylist():
            key = row["item_id"], row["system"]
            if key[0] not in wanted or key[1] not in MODELS:
                continue
            if is_judge:
                if row["variant"] != "official" or row["task"] != "task1":
                    continue
                value = row["t2_score"]
                if not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= 100:
                    raise ValueError("invalid opening judgment")
            else:
                if row["collection"] != "official":
                    continue
                value = (row["src"], row["hyp"])
            if key in target:
                raise ValueError("repeated official candidate or judgment")
            target[key] = value
    return candidates, judges


def compare_judges(root, groups, priors, plans):
    keys = {"_###_".join(("official", *d.split("---"), doc, "0")): (d, doc) for d, doc in groups}
    candidates, judges = read_openings(root, keys)
    choices = {}
    suffix = []
    incomplete = mismatch = 0
    for item, key in sorted(keys.items()):
        opening = groups[key][0]["answers"]
        if any((item, m) not in lookup for lookup in [candidates, *judges.values()] for m in MODELS):
            incomplete += 1
            continue
        if len({candidates[item, m][0] for m in MODELS}) != 1:
            raise ValueError("opening candidates use different source text")
        if any(candidates[item, m][1] != opening[m]["text"] for m in MODELS):
            mismatch += 1
            continue
        d, _ = key
        pair = route(priors, d)["review"]
        selected = {**{m: m for m in MODELS}, "direction": pair[0], "human": plans[key]["two_reviews"]}
        for name, scores in judges.items():
            selected[name] = route(priors, d, {m: scores[item, m] for m in pair})["model"]
        choices[key] = selected
        suffix.extend({**row, "choices": selected} for i, row in sorted(groups[key].items()) if i > 0)
    policies = {}
    for name in (*MODELS, "direction", "human", *judges):
        if not suffix:
            break
        values = [r["answers"][r["choices"][name]] for r in suffix]
        policies[name] = dict(score=mean(v["score"] for v in values), major=mean(v["major"] for v in values),
                              switches=sum(d[name] != d["direction"] for d in choices.values()),
                              interval=paired_interval(suffix, name, "direction"))
    return dict(eligible=len(keys), groups=len(choices), suffix=len(suffix), directions=len({d for d, _ in choices}),
                docs=len({doc for _, doc in choices}), incomplete=incomplete, text_mismatch=mismatch, policies=policies)
