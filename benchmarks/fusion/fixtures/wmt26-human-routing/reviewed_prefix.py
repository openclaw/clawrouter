"""Test whether reviewing opening translations improves system choice for the rest of a document."""
import argparse
import hashlib
import json
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path
from statistics import mean

from prefix_choice import choose
from replay import MODELS, fit_priors, filtered_release, paired_interval, project_filtered


def opening_decisions(openings, rank, global_means, priors):
    by_direction = defaultdict(list)
    for direction, doc in openings:
        by_direction[direction].append(doc)
    plans = {}
    singleton = 0
    for direction, docs in sorted(by_direction.items()):
        expected = priors.get(direction, global_means)
        ranked = sorted(rank, key=expected.get, reverse=True)
        scores = {doc: {m: a["score"] for m, a in openings[direction, doc].items()} for doc in docs}
        docs.sort()
        for doc, other in pairwise(docs + docs[:1]):
            key = direction, doc
            first = openings[key]
            placebo = ranked[0]
            if doc == other:
                singleton += 1
            else:
                placebo = choose(ranked, expected, scores[other], 2)
            plans[key] = {**{m: m for m in MODELS}, "direction": ranked[0],
                          "one_review": ranked[int(first[ranked[0]]["major"] > 0)],
                          "two_reviews": choose(ranked, expected, scores[doc], 2),
                          "four_reviews": choose(ranked, expected, scores[doc], 4),
                          "rotated_reviews": placebo}
    return plans, singleton


def evaluate(rows, reviewer_data=None, published_priors=None, judge_inputs=None):
    groups = defaultdict(dict)
    dev = []
    for row in rows:
        if set(row["answers"]) != set(MODELS):
            continue
        if row["dev"]:
            dev.append(row)
            continue
        group = groups[row["direction"], row["doc"]]
        idx = row["segment"]
        if not isinstance(idx, int) or idx < 0 or idx in group:
            raise ValueError("invalid or repeated segment index")
        group[idx] = row
    if {r["doc"] for r in dev} & {doc for _, doc in groups}:
        raise ValueError("document occurs in both splits")
    groups = {k: g for k, g in groups.items() if 0 in g and len(g) > 1}
    openings = {k: group[0]["answers"] for k, group in groups.items()}
    rank, global_means, priors = fit_priors(dev)
    fitted = {"rank": rank, "directions": priors, "global": global_means}
    if published_priors is not None and published_priors != fitted:
        raise ValueError("development scores differ from the published opening policy")
    plans, singleton = opening_decisions(openings, rank, global_means, priors)
    decisions = json.dumps([[*k, v] for k, v in sorted(plans.items())], sort_keys=True,
                           separators=(",", ":")).encode()
    suffix = [{**row, "choices": plans[k]} for k, g in sorted(groups.items())
              for idx, row in sorted(g.items()) if idx > 0]
    if not suffix:
        raise ValueError("no eligible documents with rated suffixes")
    costs = {"one_review": 1, "two_reviews": 2, "four_reviews": 4, "rotated_reviews": 2}
    counts = Counter(d for d, _ in groups)
    rankings = {d: sorted(rank, key=priors.get(d, global_means).get, reverse=True) for d in counts}
    policies = {}
    for name in (*MODELS, "direction", *costs):
        chosen = [r["answers"][r["choices"][name]] for r in suffix]
        base = [r["answers"][r["choices"]["direction"]] for r in suffix]
        n_reviews = costs.get(name, 0)
        reviewed = [openings[d, doc][m] for d, doc in openings
                    if name != "rotated_reviews" or counts[d] > 1 for m in rankings[d][:n_reviews]]
        policies[name] = dict(score=mean(a["score"] for a in chosen), major=mean(a["major"] for a in chosen),
                              switched_groups=sum(p[name] != p["direction"] for p in plans.values()),
                              flags_removed=sum(b["major"] > 0 and a["major"] == 0 for a, b in zip(chosen, base)),
                              flags_added=sum(a["major"] > 0 and b["major"] == 0 for a, b in zip(chosen, base)),
                              candidate_segments=len(suffix) + len(plans) * max(1, n_reviews),
                              opening_score_inputs=len(reviewed))
        if all("assessments" in a for a in reviewed):
            policies[name]["archived_assessments"] = sum(a["assessments"] for a in reviewed)
    intervals = {other: paired_interval(suffix, "two_reviews", other)
                 for other in ("direction", rank[0], "rotated_reviews")}
    result = dict(development=len(dev), suffix_segments=len(suffix), groups=len(groups),
                source_documents=len({doc for _, doc in groups}), directions=len({d for d, _ in groups}),
                singleton_groups=singleton, development_winner=rank[0], policies=policies,
                decisions_sha256=hashlib.sha256(decisions).hexdigest(), intervals=intervals,
                primary_choices=dict(Counter(p["two_reviews"] for p in plans.values())))
    if reviewer_data is not None:
        from reviewer_overlap import independent_suffix
        pairs = {d: sorted(rank, key=priors.get(d, global_means).get, reverse=True)[:2]
                 for d, _ in groups}
        result["independent_editors"] = independent_suffix(suffix, pairs, *reviewer_data)
    if judge_inputs is not None:
        from opening_judges import compare_judges
        result["opening_judges"] = compare_judges(judge_inputs, groups, fitted, plans)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    parser.add_argument("--independent-editors", action="store_true",
                        help="also grade the suffix using different editors from the opening")
    parser.add_argument("--judge-inputs", type=Path, help="root of the pinned WMT evaluation Parquet files")
    args = parser.parse_args()
    data = filtered_release(args.annotations, args.builder)
    rows = project_filtered(*data)
    priors = json.loads(Path(__file__).with_name("prefix-priors.json").read_text())
    print(json.dumps(evaluate(rows, data if args.independent_editors else None, priors, args.judge_inputs), indent=2))
