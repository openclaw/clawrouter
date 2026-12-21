"""Evaluate factual disagreement and selective answering from pinned archived calls."""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

from confirm import NEW_TOPICS
from replay import TOPICS, aligned, asks_for_help, normalize, panel, usable
from trillion import CHECK as LEAD
from trillion import FIRST as WITNESS
from trillion import FLAGSHIP

MODELS = (LEAD, WITNESS, FLAGSHIP)
HELD = "Science and technology"
TOKEN = re.compile(r"[+-]?(?:\d+(?:[.,]\d+)*|[.,]\d+)%?|[^\W\d_]+")
STOP = {
    "a",
    "according",
    "also",
    "an",
    "and",
    "answer",
    "are",
    "as",
    "at",
    "be",
    "been",
    "being",
    "by",
    "for",
    "from",
    "had",
    "has",
    "have",
    "he",
    "her",
    "his",
    "how",
    "in",
    "is",
    "it",
    "its",
    "of",
    "on",
    "or",
    "question",
    "she",
    "that",
    "the",
    "their",
    "they",
    "this",
    "to",
    "was",
    "were",
    "what",
    "when",
    "where",
    "which",
    "who",
    "with",
}


def tokens(text):
    return TOKEN.findall(normalize(text).replace("−", "-"))


@dataclass(frozen=True)
class Answer:
    ready: bool
    length: int
    evidence: frozenset


def describe(text, question_tokens):
    if not text or asks_for_help(text):
        return Answer(False, 0, frozenset())
    words = tokens(text)
    return Answer(True, len(words), frozenset(words) - STOP - question_tokens)


def overlap(a, b):
    common = a.evidence & b.evidence
    return Fraction(len(common), len(a.evidence | b.evidence)) if common else 0


def needs_flagship(lead, witness):
    return not lead.ready or (
        bool(lead.evidence and witness.evidence) and not overlap(lead, witness)
    )


def supported(lead, witness, flagship):
    return flagship.ready and (
        not lead.ready or overlap(witness, flagship) > overlap(lead, flagship)
    )


def grade(row):
    return row["prediction"] if usable(row) else "missing"


def paired(candidates, baseline):
    return {
        "gains": sum(
            a == "A" and b != "A" for a, b in zip(candidates, baseline, strict=True)
        ),
        "losses": sum(
            b == "A" and a != "A" for a, b in zip(candidates, baseline, strict=True)
        ),
    }


def summarize(grades, calls):
    counts = Counter(grades)
    usage = {model: len(rows) for model, rows in calls.items()}
    requests = [r for rows in calls.values() for r in rows]
    return {
        "correct": counts["A"],
        "incorrect": counts["B"],
        "unattempted": counts["C"],
        "missing": counts["missing"],
        "withheld": counts["withheld"],
        "requests_by_model": usage,
        "tokens": sum(r["prompt_tokens"] + r["completion_tokens"] for r in requests),
        "recorded_usd": str(
            sum((Decimal(str(r["cost"])) for r in requests), Decimal(0))
        ),
    }


def study_rows(rows):
    count = len(rows)
    # Inputs stay separate from grades and prices until after decisions.
    questions = [normalize(o["problem"]) for o, _ in rows]
    question_tokens = [set(tokens(q)) for q in questions]
    records = {m: [a["test", m] for _, a in rows] for m in MODELS}
    texts = {
        m: [r["raw_output"] if usable(r) else "" for r in records[m]] for m in MODELS
    }
    views = {
        m: [describe(t, q) for t, q in zip(texts[m], question_tokens, strict=True)]
        for m in MODELS
    }
    leads, peers, flagships = (views[m] for m in MODELS)
    asked = [i for i in range(count) if needs_flagship(leads[i], peers[i])]
    changes = {i for i in asked if supported(leads[i], peers[i], flagships[i])}
    direct = {i for i in asked if flagships[i].ready}
    grades = {m: [grade(r) for r in records[m]] for m in MODELS}
    fixed = {m: summarize(grades[m], {m: records[m]}) for m in MODELS}
    cascade_calls = {
        LEAD: records[LEAD],
        WITNESS: records[WITNESS],
        FLAGSHIP: [records[FLAGSHIP][i] for i in asked],
    }
    substitutions = {}
    for name, switches in (("all_available", direct), ("supported", changes)):
        outcomes = [
            grades[FLAGSHIP if i in switches else LEAD][i] for i in range(count)
        ]
        substitutions[name] = {
            **summarize(outcomes, cascade_calls),
            "switched": len(switches),
            "vs_lead": paired(outcomes, grades[LEAD]),
        }
    # Uniformly substitute the same number among the same available proposals.
    delta = sum((grades[FLAGSHIP][i] == "A") - (grades[LEAD][i] == "A") for i in direct)
    random_expected = fixed[LEAD]["correct"] + (
        len(changes) * delta / len(direct) if direct else 0
    )

    groups = defaultdict(list)
    for i, (official, _) in enumerate(rows):
        groups[official["topic"]].append(i)
    shuffled = [None] * count
    for indices in groups.values():
        if len(indices) < 2:
            raise ValueError(
                "a mismatched peer requires two or more questions in each topic"
            )
        indices.sort(key=questions.__getitem__)
        for i, other in zip(indices, indices[1:] + indices[:1], strict=True):
            shuffled[i] = describe(texts[WITNESS][other], question_tokens[i])

    hashes = [hashlib.sha256(q.encode()).digest() for q in questions]

    def ranking(model, witnesses=None, hash_only=False):
        def key(i):
            a = views[model][i]
            return (
                not a.ready,
                -overlap(a, witnesses[i]) if witnesses is not None else 0,
                0 if hash_only else a.length,
                hashes[i],
            )

        return sorted(range(count), key=key)

    rankings = {m: (m, ranking(m), {m: records[m]}) for m in MODELS}
    rankings["lead_hash"] = (LEAD, ranking(LEAD, hash_only=True), {LEAD: records[LEAD]})
    pair_calls = {LEAD: records[LEAD], WITNESS: records[WITNESS]}
    rankings["agreement"] = (LEAD, ranking(LEAD, peers), pair_calls)
    rankings["mismatched_agreement"] = (LEAD, ranking(LEAD, shuffled), pair_calls)
    quotas = {}
    for percent in (50, 80):
        n = count * percent // 100
        outcomes = {}
        for name, (m, order, _) in rankings.items():
            selected = set(order[:n])
            outcomes[name] = [
                g if i in selected else "withheld" for i, g in enumerate(grades[m])
            ]
        quotas[percent] = {
            name: {
                **summarize(outcomes[name], calls),
                "vs_lead_concision": paired(outcomes[name], outcomes[LEAD]),
                "vs_mismatched_agreement": paired(
                    outcomes[name], outcomes["mismatched_agreement"]
                ),
            }
            for name, (_, _, calls) in rankings.items()
        }
    return {
        "cases": count,
        "fixed": fixed,
        "substitutions": substitutions,
        "matched_random_expected_correct": round(random_expected, 3),
        # Diagnostic only. These bounds use grades after routing.
        "opportunity": {
            name: {
                "gpt_only_correct": sum(
                    grades[FLAGSHIP][i] == "A" and grades[LEAD][i] != "A"
                    for i in indices
                ),
                "lead_only_correct": sum(
                    grades[LEAD][i] == "A" and grades[FLAGSHIP][i] != "A"
                    for i in indices
                ),
            }
            for name, indices in (
                ("all", range(count)),
                ("requested", asked),
                ("switched", changes),
            )
        },
        "selective": quotas,
    }


def study(cache):
    previous = TOPICS | NEW_TOPICS | {"Other"}
    keys, source, reserved = panel(
        cache, topics=previous | {HELD}, models=(*MODELS, "claude-sonnet-4")
    )
    result = {}
    for name, topics in (("previous", previous), ("held", {HELD})):
        eligible = {k: o for k, o in keys.items() if o["topic"] in topics}
        rows, excluded = aligned(
            eligible, source, reserved, False, MODELS, required_text=set()
        )
        result[name] = {
            "verified": len(eligible),
            "reserved": len(eligible.keys() & reserved),
            "exclusions": excluded,
            **study_rows(rows),
        }
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(study(parser.parse_args().cache), indent=2))
