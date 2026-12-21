"""Test a conservative corroboration gate on a disjoint set of verified factual topics."""

import argparse
import json
import re
from collections import Counter
from decimal import Decimal
from pathlib import Path

from replay import TOPICS, aligned, asks_for_help, normalize, panel

LEAD = "claude-sonnet-4"
PROPOSER = "gpt-5"
WITNESS = "gemini-2.5-pro"
NEW_TOPICS = {"Politics", "History"}
HEDGE = re.compile(
    r"\b(?:not|no|never|or|perhaps|possibly|maybe|uncertain|unsure|probably|unknown|instead|however|but|cannot|unable|unlikely|think|believe)\b|n['’]t\b"
)


def answer_tokens(text, limit):
    text = normalize(text).replace("*", "").replace("`", "")
    if HEDGE.search(text) or asks_for_help(text):
        return ()
    text = re.sub(r"^(?:the answer is|answer:)\s+", "", text)
    tokens = tuple(re.findall(r"[^\W_]+", text))
    return tokens if 0 < len(tokens) <= limit else ()


def confirms(candidate, witness):
    if not candidate:
        return False
    words = answer_tokens(witness, 30)
    n = len(candidate)
    return any(words[i : i + n] == candidate for i in range(len(words) - n + 1))


def compare(rows):
    counts = Counter()
    transitions = Counter()
    distribution = Counter()
    routes = {
        k: Counter() for k in ("lead", "fixed_gpt", "direct_handoff", "corroborated")
    }
    cost = Counter()
    for _, panel_rows in rows:
        a, b, c = (panel_rows["test", model] for model in (LEAD, PROPOSER, WITNESS))
        flagged = asks_for_help(a["raw_output"])
        candidate = answer_tokens(b["raw_output"], 12) if flagged else ()
        reviewed = bool(candidate)
        accepted = reviewed and confirms(candidate, c["raw_output"])
        counts["flagged"] += flagged
        counts["witness_requested"] += reviewed
        counts["substituted"] += accepted
        if accepted:
            transitions[a["prediction"] + "_to_" + b["prediction"]] += 1
        if flagged:
            for v in ("A", "B", "C"):
                distribution[v] += (b["prediction"] == v) - (a["prediction"] == v)
        for name, final, used in (
            ("lead", a, [a]),
            ("fixed_gpt", b, [b]),
            ("direct_handoff", b if flagged else a, [a, b] if flagged else [a]),
            (
                "corroborated",
                b if accepted else a,
                [a] + ([b] if flagged else []) + ([c] if reviewed else []),
            ),
        ):
            v = final["prediction"]
            totals = routes[name]
            totals[{"A": "correct", "B": "incorrect", "C": "unattempted"}[v]] += 1
            totals["correct_minus_wrong"] += (v == "A") - (v == "B")
            totals["calls"] += len(used)
            totals["tokens"] += sum(
                r["prompt_tokens"] + r["completion_tokens"] for r in used
            )
            cost[name] += sum(Decimal(str(r["cost"])) for r in used)
    accepted_rate = (
        counts["substituted"] / counts["flagged"] if counts["flagged"] else 0
    )
    return {
        "cases": len(rows),
        **counts,
        "accepted_transitions": transitions,
        "random_same_substitutions": {
            name: round(routes["lead"][name] + accepted_rate * distribution[tag], 3)
            for name, tag in (("correct", "A"), ("incorrect", "B"))
        },
        "routes": {k: {**v, "recorded_usd": str(cost[k])} for k, v in routes.items()},
    }


def study(cache):
    models = (LEAD, PROPOSER, WITNESS)
    keys, rows, subset = panel(cache, topics=TOPICS | NEW_TOPICS, models=models)
    out = {}
    for name, group in (("previous_topics", TOPICS), ("new_topics", NEW_TOPICS)):
        source = {k: v for k, v in keys.items() if v["topic"] in group}
        matched, exclusions = aligned(source, rows, subset, False, models)
        out[name] = {
            "verified": len(source),
            "exclusions": exclusions,
            **compare(matched),
        }
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(study(parser.parse_args().cache), indent=2))
