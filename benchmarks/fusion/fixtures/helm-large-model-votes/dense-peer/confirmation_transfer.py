"""Transfer two-order challenger confirmation to the remaining HELM subjects' cases."""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

from panel import HERE, TEST, cohorts, project, read_lines, select_disagreements
from rank import MODEL, confirm_challenger, select

sys.path.insert(0, str(HERE.parents[1] / "verified-factual-handoffs"))
from local_receipts import checked_run, discordant_p, key, validate_receipt


def panel(cache):
    rows, parity = project(cache, read_lines(HERE / "sources.jsonl"))
    if parity["all"] != parity["same_five_requests"]:
        raise ValueError("native requests differ across models")
    eligible, _ = cohorts(rows)
    frozen = {r["id"] for r in select_disagreements(eligible, TEST)}
    previous = {
        r["id"]
        for r in read_lines(HERE / "decisions.jsonl")
        if r["source"]["subject"] in TEST
    }
    if len(frozen) != 35 or previous != frozen:
        raise ValueError("discovery IDs differ")
    held = [r for r in eligible if r["subject"] in TEST and r["id"] not in frozen]
    if (
        len(held) != 657
        or sum(r["answers"]["gpt"] != r["answers"]["claude"] for r in held) != 60
    ):
        raise ValueError("held-out coverage differs")
    return held


def judge_case(row):
    return {
        "question": row["question"],
        "options": row["options"],
        "suggestions": [row["answers"]["claude"], row["answers"]["gpt"]],
    }


def response(receipt):
    return {
        "model": receipt["model"],
        "done": True,
        "done_reason": receipt["stop"],
        "message": {"role": receipt.get("message_role"), "content": receipt["answer"]},
        "prompt_eval_count": receipt["prompt_tokens"],
        "eval_count": receipt["output_tokens"],
    }


def verify_resume(rows, journal):
    seen = set()

    def cached(body):
        h = key(body)
        seen.add(h)
        if h not in journal.done:
            return {"model": MODEL, "done": False}
        receipt = journal.done[h]
        if (
            receipt.get("model") != MODEL
            or "stop" not in receipt
            or "elapsed_ns" not in receipt
        ):
            raise ValueError("invalid cached ranking receipt")
        validate_receipt(receipt)
        return response(receipt)

    for row in rows:
        confirm_challenger(judge_case(row), MODEL, cached)
    if not journal.done.keys() <= seen:
        raise ValueError("unused or foreign ranking receipt")


def evaluate(rows, journal):
    disagreements = [r for r in rows if r["answers"]["gpt"] != r["answers"]["claude"]]
    verify_resume(disagreements, journal)
    scopes = {"population": Counter(), "disagreements": Counter()}
    by_subject = {}
    switches = Counter()
    usage = Counter()
    gate = Counter()
    for r in rows:
        a, b = r["answers"]["claude"], r["answers"]["gpt"]
        actual = r["gold"][0]
        decision = one = a
        calls = []
        if a != b:
            run = confirm_challenger(
                judge_case(r), MODEL, lambda req: response(journal.ask(req))
            )
            calls = run["calls"]
            decision = run["answer"]
            one = select(calls[0]["ranking"], [a, b]) if calls else a
            switches["position_dependent"] += run["position_dependent"]
            switches["asked_twice"] += len(calls) == 2
            switches["changed_incumbent"] += decision != a
            switches["invalid_ballots"] += sum(c["ranking"] is None for c in calls)
            usage["calls"] += len(calls)
            for c in calls:
                usage["tokens"] += c["input_tokens"] + c["output_tokens"]
        gated = r["answers"]["small"] == a
        delivered = a if gated else decision
        gate["small_calls"] += 1
        gate["claude_calls"] += 1
        gate["gpt_calls"] += not gated
        gate["judge_calls"] += 0 if gated else len(calls)
        gate["judge_tokens"] += (
            0 if gated else sum(c["input_tokens"] + c["output_tokens"] for c in calls)
        )
        gate["correct"] += delivered == actual
        gate["gated_direct_gpt_correct"] += (a if gated else b) == actual
        gate["rescued_vs_claude"] += delivered == actual and a != actual
        gate["spoiled_vs_claude"] += delivered != actual and a == actual
        gate["gained_vs_ungated"] += delivered == actual and decision != actual
        gate["lost_vs_ungated"] += delivered != actual and decision == actual
        groups = [scopes["population"], by_subject.setdefault(r["subject"], Counter())]
        if a != b:
            groups.append(scopes["disagreements"])
        for group in groups:
            group["cases"] += 1
            for n, v in (
                ("claude", a),
                ("gpt", b),
                ("first_ballot", one),
                ("stable", decision),
            ):
                group[n] += v == actual
            archived = r["answers"]["llama"]
            group["archived_405b_graded"] += archived is not None
            group["archived_405b_correct"] += archived == actual
            group["rescued"] += a != actual and decision == actual
            group["spoiled"] += a == actual and decision != actual
            group["shared_wrong"] += a == b and a != actual
    if len(journal.done) != usage["calls"]:
        raise ValueError("receipt count differs from consumed ballots")
    return {
        "scores": scopes,
        "eight_b_gate": gate,
        "by_subject": by_subject,
        "judgments": switches,
        "judge_usage": usage,
        "stable_vs_claude_p": discordant_p(
            scopes["population"]["rescued"], scopes["population"]["spoiled"]
        ),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    print(
        json.dumps(
            checked_run(
                panel(a.cache),
                a.journal,
                a.mode,
                a.expect_sha256,
                evaluate=evaluate,
                models=[MODEL],
            ),
            indent=2,
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
