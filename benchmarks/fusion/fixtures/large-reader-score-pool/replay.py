"""Replay answer-level pooling of four archived large readers on matched MMLU items."""

import argparse
import json
import math
from collections import Counter
from fractions import Fraction
from pathlib import Path

from fetch import MANIFEST, check

MODELS = ("qwen", "mixtral", "dbrx", "falcon")
SUBJECTS = (
    "management",
    "econometrics",
    "public_relations",
    "high_school_microeconomics",
    "high_school_macroeconomics",
)
OPTIONS = range(4)


def winner(values):
    return max(range(len(values)), key=values.__getitem__)


def probabilities(scores):
    exp = [math.exp(s - max(scores)) for s in scores]
    return [x / sum(exp) for x in exp]


def decisions(vectors):
    probs = []
    ranks = []
    votes = []
    width = len(vectors[0])
    for scores in vectors:
        if (
            width < 2
            or len(scores) != width
            or not all(
                type(v) in (float, int) and math.isfinite(v) and v <= 0 for v in scores
            )
        ):
            raise ValueError("expected aligned finite continuation log likelihoods")
        votes.append(winner(scores))
        probs.append(probabilities(scores))
        # The mean position of tied options is 1 + larger + (equal - 1)/2.
        ranks.append(
            [
                Fraction(
                    2, 1 + sum(v == s for v in scores) + 2 * sum(v > s for v in scores)
                )
                for s in scores
            ]
        )
    out = dict(zip(MODELS, votes, strict=True))
    counts = Counter(votes)
    out["plurality"] = max(votes, key=counts.__getitem__)
    out["rank_pool"] = winner([sum(col) for col in zip(*ranks, strict=True)])
    out["soft_pool"] = winner([math.fsum(col) for col in zip(*probs, strict=True)])
    return out


def decoded(value):
    return json.loads(value) if isinstance(value, str) else value


def question_key(text):
    # The older harness collapses whitespace in some source strings.
    return " ".join(text.split())


def labels(rows, subject):
    result = {}
    inventory = Counter()
    raw = {}
    for row in rows:
        choices = row["choices"]
        gold = row["answer"]
        if (
            row["subject"] != subject
            or len(choices) != 4
            or type(gold) is not int
            or gold not in OPTIONS
        ):
            raise ValueError("invalid official answer row")
        prompt = (
            row["question"]
            + "\n"
            + "\n".join(
                letter + ". " + choice
                for letter, choice in zip("ABCD", choices, strict=True)
            )
            + "\nAnswer:"
        )
        k = question_key(prompt)
        if raw.setdefault(k, prompt) != prompt or result.setdefault(k, gold) != gold:
            raise ValueError("ambiguous normalized gold question")
        inventory[k] += 1
    return result, inventory


def readings(rows, truth, inventory):
    counts = Counter()
    data = {}
    for row in rows:
        example = row["example"]
        prompt = row["full_prompt"]
        k = question_key(example)
        if k not in truth or not prompt.endswith(example):
            raise ValueError("unmatched candidate menu or few-shot prompt")
        gold = truth[k]
        tokens = decoded(row["cont_tokens"])
        if (
            decoded(row["num_asked_few_shots"]) != 5
            or decoded(row["num_effective_few_shots"]) != 5
            or decoded(row["truncated"]) != [0] * 4
            or len(tokens) != 4
            or any(len(t) != 1 for t in tokens)
            or len({t[0] for t in tokens}) != 4
        ):
            raise ValueError(
                "expected four distinct single-token labels in a five-shot prompt"
            )
        vector = decoded(row["predictions"])
        native = decoded(row["metrics"]["acc"] if "metrics" in row else row["acc"])
        if (
            decoded(row["gold"]) not in ([], gold)
            or len(vector) != 4
            or native not in (0, 1)
            or native != int(winner(vector) == gold)
        ):
            raise ValueError(
                "candidate scores or gold disagree with the recorded decision"
            )
        value = (prompt, tuple(vector), tuple(t[0] for t in tokens))
        if data.setdefault(k, value) != value:
            raise ValueError("repeated source question has inconsistent evidence")
        counts[k] += 1
    if counts != inventory or len({v[2] for v in data.values()}) != 1:
        raise ValueError(
            "incomplete question inventory or inconsistent label token order"
        )
    return data


def load_rows(cache, manifest, model, subject):
    import pyarrow as pa
    import pyarrow.parquet as pq

    blob = (cache / f"{model}-{subject}.parquet").read_bytes()
    check(blob, manifest[model]["files"][subject])
    return pq.read_table(pa.BufferReader(blob)).to_pylist()


def panel(cache, manifest, subject):
    truth, inventory = labels(load_rows(cache, manifest, "gold", subject), subject)
    readers = [
        readings(load_rows(cache, manifest, m, subject), truth, inventory)
        for m in MODELS
    ]
    items = []
    for k, copies in inventory.items():
        evidence = [r[k] for r in readers]
        if len({row[0] for row in evidence}) != 1:
            raise ValueError("models did not receive identical prompt text")
        items.append((truth[k], [row[1] for row in evidence], copies))
    return items, set(inventory)


def panels_for(cache, manifest, subjects, seen):
    panels = {}
    for subject in subjects:
        items, keys = panel(cache, manifest, subject)
        if seen & keys:
            raise ValueError("overlapping subject questions")
        panels[subject] = items
        seen.update(keys)
    return panels


def report(rows, unique=False, *, policies=None):
    primary = "weighted" if policies else "soft_pool"
    correct = Counter()
    paired = {}
    total = novel = recoverable = 0
    for gold, vectors, copies in rows:
        answer = decisions(vectors)
        if policies:
            probs = [probabilities(v) for v in vectors]
            for arm, weights in policies.items():
                answer[arm] = winner(
                    [
                        math.fsum(w * p[i] for w, p in zip(weights, probs, strict=True))
                        for i in OPTIONS
                    ]
                )
        weight = 1 if unique else copies
        total += weight
        represented = any(answer[m] == gold for m in MODELS)
        recoverable += weight * represented
        hit = answer[primary] == gold
        novel += weight * (hit and not represented)
        for arm, value in answer.items():
            right = value == gold
            correct[arm] += weight * right
            if arm != primary:
                delta = paired.setdefault(arm, {"rescued": 0, "spoiled": 0})
                delta["rescued"] += weight * (hit and not right)
                delta["spoiled"] += weight * (right and not hit)
    for delta in paired.values():
        wins, losses = delta["rescued"], delta["spoiled"]
        n = wins + losses
        delta["exact_p"] = min(
            1,
            Fraction(
                2 * sum(math.comb(n, i) for i in range(min(wins, losses) + 1)), 2**n
            ),
        )
        delta["exact_p"] = float(delta["exact_p"])
    return {
        "items": total,
        "correct": correct,
        primary + "_vs": paired,
        "any_member_correct": recoverable,
        "correct_outside_all_first_choices": novel,
        "archived_model_score_vectors": len(MODELS) * total,
        "vectors_used_by_primary": total
        * (sum(w > 0 for w in policies[primary]) if policies else len(MODELS)),
    }


TRANSFER = (
    "astronomy",
    "prehistory",
    "logical_fallacies",
    "philosophy",
    "high_school_statistics",
)


def fit(rows):
    # Expand the Brier objective into a quadratic once for the entire weight grid.
    # Exact sums of the represented probabilities preserve ties across grid points.
    linear = [Fraction(0)] * 4
    gram = [[Fraction(0)] * 4 for _ in MODELS]
    counts = [0] * 4
    for gold, vectors, _ in rows:
        probs = [list(map(Fraction, probabilities(v))) for v in vectors]
        for i, a in enumerate(probs):
            counts[i] += winner(vectors[i]) == gold
            linear[i] += a[gold]
            for j, b in enumerate(probs):
                gram[i][j] += sum(x * y for x, y in zip(a, b, strict=True))

    def order(weights):
        loss = sum(
            w * v * gram[i][j]
            for i, w in enumerate(weights)
            for j, v in enumerate(weights)
        ) - 20 * sum(w * v for w, v in zip(weights, linear, strict=True))
        return loss, sum(w > 0 for w in weights), tuple(-w for w in weights)

    grid = (
        (i, j, k, 10 - i - j - k)
        for i in range(11)
        for j in range(11 - i)
        for k in range(11 - i - j)
    )
    weights = min(grid, key=order)
    top = sorted(range(4), key=counts.__getitem__, reverse=True)
    return {
        "weighted": weights,
        "top_two": [5 if i in top[:2] else 0 for i in range(4)],
        "training_single": [10 if i == top[0] else 0 for i in range(4)],
    }


def evaluate(cache, *, fit_only=False):
    manifest = json.loads(MANIFEST.read_bytes())
    seen = set()
    panels = panels_for(cache, manifest, SUBJECTS, seen)
    rows = [row for group in panels.values() for row in group]
    policies = fit(rows)
    if fit_only:
        return policies
    transfer = panels_for(cache, manifest, TRANSFER, seen)
    held = [row for group in transfer.values() for row in group]
    return {
        "weights_in_tenths": policies,
        "transfer": {
            "pooled": report(held, policies=policies),
            "pooled_unique": report(held, unique=True, policies=policies),
            "subjects": {s: report(v, policies=policies) for s, v in transfer.items()},
        },
        "pooled": report(rows),
        "pooled_unique": report(rows, unique=True),
        "subjects": {s: report(v) for s, v in panels.items()},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--fit-only", action="store_true")
    args = parser.parse_args()
    print(
        json.dumps(
            evaluate(args.cache, fit_only=args.fit_only), sort_keys=True, indent=2
        )
    )
