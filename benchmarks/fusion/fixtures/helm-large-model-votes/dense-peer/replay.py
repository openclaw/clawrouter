"""Score sealed native decisions against the exact projected HELM questions."""
import argparse
from collections import Counter
import json
from math import comb
from pathlib import Path

from adjudicate import LETTERS, decision
from panel import DEV, HERE, TEST, cohorts, project, read_lines, require, select_disagreements
from rank import BALLOTS, confirm_rankings, select


def paired(left, right, gold):
    wins = sum(a == g and b != g for a, b, g in zip(left, right, gold))
    losses = sum(a != g and b == g for a, b, g in zip(left, right, gold))
    n = wins + losses
    probability = min(1, 2 * sum(comb(n, i) for i in range(min(wins, losses) + 1)) / 2**n)
    return {"rescues": wins, "harms": losses, "two_sided_p": probability}


def score(rows, observations, *, confirmation=False):
    scores, usage = {}, Counter()
    gold = []
    for row in rows:
        result = observations[row["id"]]
        calls, ballot = result["calls"], result["ballot"]
        ranking = ballot["ranking"]
        require(ranking is None or ranking in BALLOTS, "invalid ranked ballot")
        gold.append(row["gold"][0])
        a = row["answers"]
        pair = [a["gpt"], a["claude"]]
        top = ranking[0] if ranking else None
        choices = {k: a[k] for k in ("gpt", "claude", "llama")}
        choices.update(archived_vote=a["llama"] if a["llama"] in pair else pair[0],
                       rank_top=top, rank_pair=select(ranking, pair),
                       rank_top_or_gpt=top if top in pair else pair[0],
                       rank_top_or_claude=(top if top in pair else pair[1]) if ranking else pair[0])
        arms = {"first"} if calls["first"]["answer"] is None else {"first", "peer", "private"}
        require(set(calls) == arms, "wrong review arms")
        for k in ("first", "peer", "private"):
            choices[k] = decision(calls, k)
        measured = {**calls, "ballot": ballot}
        if confirmation:
            control = result["direct_pair"]
            require(control["answer"] is None or control["answer"] in pair, "pair-only judge returned outside candidate set")
            choices["direct_pair"] = control["answer"] or pair[0]
            measured["direct_pair"] = control
        for k, choice in choices.items():
            scores.setdefault(k, []).append(choice)
        for arm, call in measured.items():
            value = call["ranking"] if arm == "ballot" else call["answer"]
            require(arm == "ballot" or value is None or value in tuple(LETTERS), "invalid native answer")
            require(value is None or call["finish"] == "stop", "incomplete native decision")
            usage[arm + "_calls"] += 1
            usage[arm + "_incomplete"] += value is None
            for key in ("input_tokens", "output_tokens"):
                n = call[key]
                require(type(n) is int and n >= 0, "missing native token count")
                usage[arm + "_" + key] += n
    contrasts = [("rank_pair", other) for other in ("rank_top", "rank_top_or_gpt", "rank_top_or_claude", "gpt", "claude", "llama")]
    contrasts.extend([("peer", "private"), ("peer", "first"), ("private", "first"), ("rank_pair", "peer")])
    if confirmation:
        contrasts.extend([("rank_pair", "direct_pair"), ("direct_pair", "gpt"), ("direct_pair", "claude")])
    shared = [i for i, (r, g) in enumerate(zip(rows, gold))
              if g not in (r["answers"]["gpt"], r["answers"]["claude"])]
    joint = {"n": len(shared), "recovered": {k: sum(v[i] == gold[i] for i in shared) for k, v in scores.items()}}
    return {"n": len(rows), "joint_errors": joint, "correct": {k: sum(a == g for a, g in zip(v, gold)) for k, v in scores.items()},
            "paired": {f"{l}_vs_{r}": paired(scores[l], scores[r], gold) for l, r in contrasts},
            "usage": dict(usage)}


def order_effect(rows, observations):
    native, reverse, gold = [], [], []
    confirmed, incumbents, confirmation_usage = [], [], Counter()
    stable = stable_correct = top_flips = invalid = 0
    usage = Counter()
    for r in rows:
        key = r["id"]
        first = observations[key]["ballot"]["ranking"]
        second = observations[key]["reversed"]
        order = second["ranking"]
        require(order is None or (order in BALLOTS and second["finish"] == "stop"), "invalid reversed ballot")
        pair = [r["answers"]["gpt"], r["answers"]["claude"]]
        new = confirm_rankings(pair[::-1], observations[key]["ballot"], lambda second=second: second)
        confirmed.append(new["answer"])
        incumbents.append(pair[1])
        confirmation_usage["calls"] += len(new["calls"])
        confirmation_usage["tokens"] += sum(c["input_tokens"] + c["output_tokens"] for c in new["calls"])
        native.append(select(first, pair))
        reverse.append(select(order, pair))
        gold.append(r["gold"][0])
        if first and order:
            top_flips += first[0] != order[0]
            if native[-1] == reverse[-1]:
                stable += 1
                stable_correct += native[-1] == gold[-1]
        else:
            invalid += 1
        for k in ("input_tokens", "output_tokens"):
            require(type(second[k]) is int and second[k] >= 0, "missing reversed usage")
            usage[k] += second[k]
    return {"n": len(rows), "reversed_calls": len(rows), "usage": dict(usage),
            "confirmed_challenger": {"correct": sum(a == g for a, g in zip(confirmed, gold)),
                                     **paired(confirmed, incumbents, gold), **confirmation_usage}, "incomplete_pairs": invalid,
            "top_flips_among_complete": top_flips, "decision_flips_including_fallback": sum(a != b for a, b in zip(native, reverse)),
            "stable_completed": stable, "stable_correct": stable_correct,
            "original_correct": sum(a == g for a, g in zip(native, gold)),
            "reversed_correct": sum(a == g for a, g in zip(reverse, gold)),
            "reversed_vs_original": paired(reverse, native, gold)}


def source_fields(row):
    return {"subject": row["subject"], "gold": row["gold"],
            "answers": {key: row["answers"][key] for key in ("gpt", "claude", "llama")}}


def replay(observations, directory=None):
    obs = {r["id"]: r for r in observations}
    require(len(obs) == len(observations), "duplicate sealed decision")
    groups = {"first": [], "confirmation": []}
    for r in observations:
        source = r["source"]
        subject, gold, answers = source["subject"], source["gold"], source["answers"]
        require(subject in DEV + TEST and len(gold) == 1 and gold[0] in tuple(LETTERS), "invalid source grade")
        require(set(answers) == {"gpt", "claude", "llama"} and answers["gpt"] in tuple(LETTERS)
                and answers["claude"] in tuple(LETTERS) and answers["gpt"] != answers["claude"]
                and answers["llama"] in (None, *LETTERS), "invalid archived panel")
        group = "first" if subject in DEV else "confirmation"
        groups[group].append({"id": r["id"], **source})
    require(len(groups["first"]) == 45 and len(groups["confirmation"]) == 35, "frozen split coverage differs")
    if directory is not None:
        rows, _ = project(directory, read_lines(HERE / "sources.jsonl"))
        eligible, initial = cohorts(rows)
        confirmation = select_disagreements(eligible, TEST)
        expected = {r["id"]: source_fields(r) for r in initial + confirmation}
        require(expected == {r["id"]: r["source"] for r in observations}, "released grade or source selection differs")
    results = {}
    for name, group in groups.items():
        results[name] = score(group, obs, confirmation=name == "confirmation")
        results[name]["subjects"] = {}
        for subject in sorted({r["subject"] for r in group}):
            sub = score([r for r in group if r["subject"] == subject], obs, confirmation=name == "confirmation")
            results[name]["subjects"][subject] = {k: sub[k] for k in ("n", "correct", "joint_errors")}
    results["order"] = order_effect(groups["confirmation"], obs)
    return results


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("directory", nargs="?", type=Path, help="also verify the released grades against original HELM objects")
    args = ap.parse_args()
    print(json.dumps(replay(read_lines(HERE / "decisions.jsonl"), args.directory), indent=2))
