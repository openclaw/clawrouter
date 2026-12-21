"""Test a 1T model and a 235B witness before sending a factual question to GPT-5."""

import argparse
import json
import re
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

from confirm import NEW_TOPICS, answer_tokens, confirms
from replay import TOPICS, aligned, normalize, panel, usable

FIRST, CHECK, FLAGSHIP = POOL = ("kimi-k2-0905", "qwen3-235b-a22b-2507", "gpt-5")


def choose(policy, request):
    if policy in POOL:
        request(policy)
        return policy
    if policy not in ("short", "corroborated"):
        raise ValueError("unknown routing policy")
    first = request(FIRST)
    tokens = answer_tokens(first, 12) if first else ()
    if tokens:
        if policy == "short":
            return FIRST
        witness = request(CHECK)
        if witness and confirms(tokens, witness):
            return FIRST
    request(FLAGSHIP)
    return FLAGSHIP


def deliver(policy, arms):
    used = []

    def request(model):
        if model in used:
            raise ValueError("duplicate model request")
        used.append(model)
        row = arms["test", model]
        return row["raw_output"] if usable(row) else None

    source = choose(policy, request)
    return source, arms["test", source], used


def evaluate(rows):
    totals = defaultdict(Counter)
    calls = defaultdict(Counter)
    price = defaultdict(Decimal)
    failure_counts = Counter()
    for official, arms in rows:
        high = arms["test", FLAGSHIP]["prediction"]
        failure_counts.update(m for m in POOL if not usable(arms["test", m]))
        for policy in (*POOL, "short", "corroborated"):
            source, response, used = deliver(policy, arms)
            outcome = response["prediction"] if usable(response) else "missing"
            metric = totals[policy]
            metric[
                {
                    "A": "correct",
                    "B": "incorrect",
                    "C": "unattempted",
                    "missing": "missing",
                }[outcome]
            ] += 1
            if outcome == "A":
                term = re.escape(normalize(official["answer"]))
                metric["credited_with_literal_verified_answer"] += bool(
                    re.search(
                        r"(?<!\w)" + term + r"(?!\w)", normalize(response["raw_output"])
                    )
                )
            metric["utility"] += (outcome == "A") - (outcome == "B")
            metric["rescues_vs_gpt"] += outcome == "A" and high != "A"
            metric["losses_vs_gpt"] += outcome != "A" and high == "A"
            metric["flagship_skips"] += FLAGSHIP not in used
            metric["requests"] += len(used)
            calls[policy].update(used)
            if source == FIRST and policy == "corroborated":
                metric["accepted_kimi_correct"] += outcome == "A"
            for model in used:
                r = arms["test", model]
                metric["tokens"] += r["prompt_tokens"] + r["completion_tokens"]
                price[policy] += Decimal(str(r["cost"]))
    return {
        "cases": len(rows),
        "missing_responses": failure_counts,
        "routes": {
            k: {**v, "requests_by_model": calls[k], "recorded_usd": str(price[k])}
            for k, v in totals.items()
        },
    }


def study(cache):
    old_topics = TOPICS | NEW_TOPICS
    keys, rows, reserved = panel(
        cache, topics=old_topics | {"Other"}, models=(*POOL, "claude-sonnet-4")
    )
    out = {}
    for name, topics in (("previous_topics", old_topics), ("held_other", {"Other"})):
        verified = {k: v for k, v in keys.items() if v["topic"] in topics}
        matched, excluded = aligned(
            verified, rows, reserved, False, POOL, required_text={FLAGSHIP}
        )
        out[name] = {
            "verified": len(verified),
            "reserved": len(verified.keys() & reserved),
            "exclusions": excluded,
            **evaluate(matched),
        }
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(study(parser.parse_args().cache), indent=2))
