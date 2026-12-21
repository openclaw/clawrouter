"""Settle disagreement between two entity readers with a blinded comparison."""

import argparse
import json
from collections import Counter
from pathlib import Path

from contextual_entity import choice_request, parse, rank, request
from qampari import FAMILIES, cost, hashed
from retrieval_width import paired, read_panel, transfer_cases, validate_cached_reading
from shadowlink import title
from shortlist_confirmation import shortlist
from synthesize import checked_run, key


def judge_requests(before, mention, after, candidates):
    if len(candidates) != 2 or candidates[0][0] == candidates[1][0]:
        raise ValueError("a comparison needs two different candidates")
    ordered = sorted(candidates, key=lambda item: hashed("runoff-order", item[0]))
    return [
        choice_request("llama", before, mention, after, choices)
        for choices in (ordered, ordered[::-1])
    ]


def adjudicate(lead, challenger, judge, *, both_orders=True):
    if lead is None:
        return challenger
    if challenger is None or lead == challenger or judge(0) != challenger:
        return lead
    if both_orders and judge(1) != challenger:
        return lead
    return challenger


def reading(journal, item):
    req, labels = item
    receipt = journal.ask(req)
    return parse(receipt, labels), receipt


def disputes(cases, original, journal):
    reverse = [request(shortlist(c), "llama", True) for c in cases]
    reverse_keys = {key(req) for req, _ in reverse}
    done = set(journal.done)
    if len(reverse_keys) != len(cases) or (
        done - reverse_keys and not reverse_keys <= done
    ):
        raise ValueError("unexpected or duplicate challenger request")
    for receipt in journal.done.values():
        validate_cached_reading(receipt, FAMILIES["llama"])
    plans = {}
    expected = set(reverse_keys)
    challengers = []
    for i, (case, prior) in enumerate(zip(cases, original, strict=True)):
        challenger = {"cross": prior["qwen", 8], "self": reading(journal, reverse[i])}
        challengers.append(challenger)
        lead = prior["llama", 8][0]
        for other, _ in challenger.values():
            if lead is None or other is None or lead == other or (i, other) in plans:
                continue
            plan = judge_requests(
                case.before,
                case.mention,
                case.after,
                [(u, title(u)) for u in (lead, other)],
            )
            plans[i, other] = plan
            expected.update(key(req) for req, _ in plan)
    if not set(journal.done) <= expected:
        raise ValueError("unexpected comparison receipt")
    judgments = {
        k: [reading(journal, item) for item in plan] for k, plan in plans.items()
    }
    return challengers, judgments


def evaluate(data, journal):
    cases, original = data
    challengers, judgments = disputes(cases, original, journal)
    totals, predictions = {}, {}
    diagnostic = {"cross": Counter(), "self": Counter()}
    for i, c in enumerate(cases):
        lead, first = original[i]["llama", 8]
        outcomes = {"lead": (lead, [first])}
        order, _ = rank(shortlist(c), "semantic_pop")
        for arm, (peer, second) in challengers[i].items():
            pair = [first, second]
            outcomes[arm + "_challenger"] = (peer, [second])
            ranked = next((u for u in order if u in (lead, peer)), None)
            outcomes[arm + "_ranked"] = (ranked, pair)
            diag = diagnostic[arm]
            diag["proposal_oracle_correct"] += c.gold in (lead, peer)
            diag["challenger_only_correct"] += peer == c.gold and lead != c.gold
            diag["lead_only_correct"] += lead == c.gold and peer != c.gold
            diag["agree_valid"] += lead is not None and lead == peer
            diag["any_invalid"] += lead is None or peer is None
            votes = judgments.get((i, peer), [])
            if votes:
                diag["disputes"] += 1
                diag["both_chose_challenger"] += all(v == peer for v, _ in votes)
                diag["both_chose_lead"] += all(v == lead for v, _ in votes)
                diag["order_changed_choice"] += votes[0][0] != votes[1][0]
                diag["any_invalid_judgment"] += any(v is None for v, _ in votes)
            for policy in ("single", "stable"):
                charged = list(pair)

                def judge(position, ballots=votes, usage=charged):
                    value, receipt = ballots[position]
                    usage.append(receipt)
                    return value

                value = adjudicate(lead, peer, judge, both_orders=policy == "stable")
                outcomes[f"{arm}_{policy}"] = value, charged
        for name, (answer, used) in outcomes.items():
            predictions.setdefault(name, []).append(answer)
            t = totals.setdefault(name, Counter())
            t["correct"] += answer == c.gold
            t["wrong"] += answer not in (None, c.gold)
            t["invalid"] += answer is None
            t["llama_calls"] += sum(r["model"] == FAMILIES["llama"] for r in used)
            t.update(cost(used))
    comps = {
        name + "-vs-lead": paired(cases, predictions["lead"], values)
        for name, values in predictions.items()
        if name != "lead"
    }
    for base in ("cross_single", "cross_ranked", "cross_challenger", "self_stable"):
        comps["cross_stable-vs-" + base] = paired(
            cases, predictions[base], predictions["cross_stable"]
        )
    return {
        "cases": len(cases),
        "groups": sorted({hashed("group", c.name) for c in cases}),
        "routes": totals,
        "diagnostic": diagnostic,
        "comparisons": comps,
        "additional_acquisition": cost(list(journal.done.values())),
    }


def prior_reads(cases, journal):
    return {
        "rows": read_panel(cases, [rank(c, "semantic_pop")[0] for c in cases], journal)
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for field in ("cache", "width_journal", "journal"):
        p.add_argument(field, type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    cases = transfer_cases(a.cache)
    width_pin = json.loads(
        Path(__file__).with_name("retrieval-width-results.json").read_text()
    )["journal_sha256"]
    prior = checked_run(
        cases, a.width_journal, "replay", width_pin, evaluate=prior_reads
    )
    result = checked_run(
        (cases, prior["rows"]),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=[FAMILIES["llama"]],
    )
    print(
        json.dumps(
            {"width_journal_sha256": width_pin, **result}, indent=2, sort_keys=True
        )
    )


if __name__ == "__main__":
    main()
