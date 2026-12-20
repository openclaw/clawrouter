"""Compare translation candidates while restricting which systems can supply the answer."""
import argparse
import json
import math
from itertools import combinations
from pathlib import Path
from statistics import mean

from replay import MODELS, agreement, fit_priors, ngrams, paired_interval, project


def candidate_signals(texts, order):
    """Only text is visible here. Direction rank breaks ties for the nominated pair."""
    grams = {m: ngrams(texts[m]) for m in order}
    similarities = {m: {} for m in order}
    for a, b in combinations(order, 2):
        value = agreement(grams[a], grams[b])
        similarities[a][b] = similarities[b][a] = value
    first, second, *witnesses = order
    margins = [similarities[second][w] - similarities[first][w] for w in witnesses]
    return margins[0], mean(margins), {m: math.fsum(values.values()) for m, values in similarities.items()}


def plan(priors, slopes, direction, kind):
    expected = priors["directions"].get(direction, priors["global"])
    order = sorted(priors["rank"], key=expected.get, reverse=True)
    if kind == "three":
        order = order[:3]
    elif kind != "four":
        raise ValueError("choose a three- or four-model policy")
    gap = expected[order[0]] - expected[order[1]]
    # Every agreement is in [0, 1]. Even unanimous witnesses cannot beat this gap.
    if slopes[kind] <= gap:
        return order[:1]
    return order


def bounded_choice(models, expected, slope, texts):
    if len(models) == 1:
        return models[0]
    first, second = models[:2]
    _, margin, _ = candidate_signals(texts, models)
    return second if expected[second] - expected[first] + slope * margin > 0 else first


def prepare(row, rank, expected):
    order = sorted(rank, key=expected.get, reverse=True)
    incumbent, challenger = order[:2]
    first_margin, both_margin, utilities = candidate_signals(
        {m: row["answers"][m]["text"] for m in rank}, order)
    return dict(first=incumbent, second=challenger, offset=expected[challenger] - expected[incumbent],
                three=first_margin, four=both_margin, unrestricted=max(rank, key=utilities.get))


def fit_slope(dev, signals, kind):
    numerator, denominator = [], []
    for row, signal in zip(dev, signals, strict=True):
        scores = row["answers"]
        difference = scores[signal["second"]]["score"] - scores[signal["first"]]["score"]
        z = signal[kind]
        numerator.append(z * (difference - signal["offset"]))
        denominator.append(z * z)
    squared = math.fsum(denominator)
    return max(0, math.fsum(numerator) / squared) if squared else 0.


def choice(signal, margin):
    return signal["second"] if margin > 0 else signal["first"]


def describe(test, policy, outputs):
    scores, major, gains = [], [], []
    switches = 0
    for row in test:
        incumbent = row["choices"]["direction"]
        model = row["choices"][policy]
        answer = row["answers"][model]
        scores.append(answer["score"])
        major.append(answer["major"])
        if model != incumbent:
            switches += 1
            gains.append(answer["score"] - row["answers"][incumbent]["score"])
    return dict(score=mean(scores), major=mean(major), switched=switches,
                improved=sum(d > 0 for d in gains), worsened=sum(d < 0 for d in gains),
                tied=sum(d == 0 for d in gains), interval_vs_direction=paired_interval(test, policy, "direction"),
                candidate_segments=len(test) * outputs if outputs is not None else None)


def evaluate(rows):
    complete = [r for r in rows if all(m in r["answers"] for m in MODELS)]
    dev = [r for r in complete if r["dev"]]
    test = [dict(r) for r in complete if not r["dev"]]
    rank, overall, directions = fit_priors(dev)
    priors = {"rank": rank, "directions": directions, "global": overall}
    if priors != json.loads(Path(__file__).with_name("prefix-priors.json").read_bytes()):
        raise ValueError("development scores differ from the published policy")

    signals = [prepare(r, rank, directions.get(r["direction"], overall)) for r in dev]
    slopes = {k: fit_slope(dev, signals, k) for k in ("three", "four")}
    stored = json.loads(Path(__file__).with_name("witness-slopes.json").read_bytes())
    if not all(math.isclose(slopes[k], stored[k], rel_tol=1e-10) for k in slopes):
        raise ValueError("development coefficients differ from the published policy")
    output_counts = dict(three=0, four=0)
    singles = dict(three=0, four=0)
    for row in test:
        signal = prepare(row, rank, directions.get(row["direction"], overall))
        a, b = signal["first"], signal["second"]
        choices = dict(direction=a, fixed=rank[0], unrestricted=signal["unrestricted"],
                       witnesses=choice(signal, signal["four"]))
        for k in slopes:
            choices["calibrated_" + k] = choice(signal, signal["offset"] + slopes[k] * signal[k])
            models = plan(priors, stored, row["direction"], k)
            expected = directions.get(row["direction"], overall)
            texts = {m: row["answers"][m]["text"] for m in models}
            if bounded_choice(models, expected, stored[k], texts) != choices["calibrated_" + k]:
                raise ValueError("preflight changed the dense policy decision")
            output_counts[k] += len(models)
            singles[k] += len(models) == 1
        # Only the diagnostic upper bound sees held-out grades when choosing.
        choices["pair_oracle"] = max((a, b), key=lambda m: row["answers"][m]["score"])
        row["choices"] = choices
    outputs = dict(direction=1, fixed=1, unrestricted=4, witnesses=4,
                   calibrated_four=4, calibrated_three=3, pair_oracle=None)
    return dict(development=len(dev), test=len(test), documents=len({r["doc"] for r in test}),
                directions=len({r["direction"] for r in test}), slopes=slopes,
                policies={k: describe(test, k, n) for k, n in outputs.items()},
                bounded_candidate_segments=output_counts, one_output_segments=singles,
                witnesses_vs_unrestricted=paired_interval(test, "witnesses", "unrestricted"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("annotations", type=Path)
    parser.add_argument("builder", type=Path)
    args = parser.parse_args()
    print(json.dumps(evaluate(project(args.annotations, args.builder)), indent=2))
