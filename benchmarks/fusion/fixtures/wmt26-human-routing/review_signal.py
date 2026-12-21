"""Measure whether the trigger or the frontier reviewer misses a human-preferred translation."""
import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import mean

from bounded_review import reviewed_translation
from frontier_numbers import MODELS, joint_sources, screen_text
from mqm_numbers import decide
from opening_judges import read_openings
from replay import filtered_release, paired_interval
from submitted_workflows import average_reviewers

FIRST, PEER = MODELS
ARMS = ("solo", "numeric", "sol", "confirmed", "numeric_sol", "numeric_confirmed", "under80_confirmed")


def choose(arm, check, exact, sol, terra):
    """Count the model stages this policy would request. Scores are archived observations."""
    calls = Counter(translations=1, sol_ratings=0, terra_ratings=0)
    if arm not in ARMS:
        raise ValueError("Unknown review policy")
    if arm == "solo" or (arm.startswith("numeric") and not check):
        return FIRST, calls
    if arm == "numeric":
        calls["translations"] += 1
        return (PEER if exact else FIRST), calls
    calls["sol_ratings"] += 1
    if arm == "under80_confirmed" and sol[0] >= 80:
        return FIRST, calls
    calls["translations"] += 1
    calls["sol_ratings"] += 1
    if sol[1] - sol[0] < 10:
        return FIRST, calls
    if arm.endswith("confirmed"):
        calls["terra_ratings"] += 2
        if terra[1] - terra[0] < 10:
            return FIRST, calls
    return PEER, calls


def canonical_source(raw):
    visible = screen_text(raw)
    return None if visible is None else " ".join(visible.split())


def collect(official, filtered, judge_root):
    joint, sources, displayed = joint_sources(official, filtered)
    items = {"_###_".join(("official", *key[0].split("---"), key[1], str(key[2]))): key for key in joint}
    if len(items) != len(joint):
        raise ValueError("Identifier collision")
    candidates, scores = read_openings(judge_root, items)
    coverage = Counter(joint_items=len(joint))
    rows = []
    for item, key in items.items():
        src = canonical_source(sources[key])
        texts = [screen_text(displayed[(*key, m)]) for m in MODELS]
        if src is None or None in texts:
            coverage["media"] += 1
            continue
        ids = [(item, m) for m in MODELS]
        if any(k not in store for k in ids for store in (candidates, *scores.values())):
            coverage["missing_submission_or_review"] += 1
            continue
        if any(candidates[k][1] != displayed[(*key, m)] for k, m in zip(ids, MODELS, strict=True)):
            coverage["target_mismatch"] += 1
            continue
        if any(canonical_source(candidates[k][0]) != src for k in ids):
            coverage["source_mismatch"] += 1
            continue
        check, exact, _ = decide(src, *texts)
        rows.append(dict(doc=key[1], direction=key[0], check=check, exact=exact,
                         sol=tuple(scores["Sol medium"][k] for k in ids),
                         terra=tuple(scores["Terra"][k] for k in ids),
                         answers=average_reviewers(joint[key])))
    coverage["graded"] = len(rows)
    return rows, coverage


def bounded_costs(rows):
    results = {}
    for primary, secondary in (("sol", "terra"), ("terra", "sol")):
        for early in (False, True):
            counts = Counter()
            for row in rows:
                def generate(model):
                    counts["translations"] += 1
                    return model

                def reviewer(name):
                    def score(model):
                        counts[name + "_ratings"] += 1
                        return row[name][MODELS.index(model)]
                    return score

                picked = reviewed_translation(FIRST, PEER, generate=generate, judge=reviewer(primary),
                                              confirm=reviewer(secondary), precheck_confirmation=early)
                expected = PEER if all(row[n][1] - row[n][0] >= 10 for n in ("sol", "terra")) else FIRST
                if picked != expected:
                    raise ValueError("Reordered reviews changed a decision")
                counts["switches"] += picked == PEER
            results[primary + ("_early" if early else "_late")] = dict(counts)
    return results


def evaluate(rows):
    if not rows:
        return {}
    costs = {arm: Counter() for arm in ARMS}
    scored = []
    for row in rows:
        choices = {}
        for arm in ARMS:
            choices[arm], calls = choose(arm, row["check"], row["exact"], row["sol"], row["terra"])
            costs[arm].update(calls)
        human = row["answers"]
        oracle = PEER if human[PEER]["score"] > human[FIRST]["score"] else FIRST
        choices.update(peer=PEER, oracle=oracle, numeric_oracle=oracle if row["check"] else FIRST,
                       under80_oracle=oracle if row["sol"][0] < 80 else FIRST)
        scored.append({**row, "choices": choices})
    report = {}
    for arm in scored[0]["choices"]:
        picks = [r["answers"][r["choices"][arm]] for r in scored]
        bases = [r["answers"][FIRST] for r in scored]
        deltas = [p["score"] - b["score"] for p, b in zip(picks, bases, strict=True)]
        report[arm] = dict(quality=round(mean(x["score"] for x in picks), 4), delta=round(mean(deltas), 4),
                           interval=paired_interval(scored, arm, "solo"), flags=sum(p["major"] > 0 for p in picks),
                           better=sum(d > 0 for d in deltas), worse=sum(d < 0 for d in deltas),
                           switches=sum(r["choices"][arm] == PEER for r in scored))
        if arm in costs:
            report[arm]["stages"] = dict(costs[arm])
    return dict(documents=len({r["doc"] for r in scored}), directions=len({r["direction"] for r in scored}),
                bounded=bounded_costs(scored), arms=report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    parser.add_argument("judge_root", type=Path)
    args = parser.parse_args()
    rows, coverage = collect(*filtered_release(args.annotations, args.builder), args.judge_root)
    print(json.dumps(dict(coverage=dict(coverage), **evaluate(rows)), indent=2))
