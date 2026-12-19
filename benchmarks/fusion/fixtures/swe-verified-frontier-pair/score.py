"""Replay model selection from published SWE-bench Verified outcomes and metered calls."""
import argparse
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
MODELS = ("opus", "gpt")


def read_records(path, sha):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError(f"wrong submission file: {path.name}")
    rows = json.loads(data, parse_float=Decimal)
    if len(rows) != 500 or any(type(row["resolved"]) is not bool or row["cost"] < 0
                               or type(row["api_calls"]) is not int or row["api_calls"] < 0
                               for row in rows.values()):
        raise ValueError("incomplete submission")
    return rows


def is_train(task):
    digest = hashlib.sha256(("fusion-pool-v1:" + task).encode()).digest()
    return int.from_bytes(digest, "big") % 10 < 6


def repository(task):
    match = re.fullmatch(r"(.+__.+)-[0-9]+", task)
    if not match:
        raise ValueError("unexpected instance ID")
    return match[1]


def overlap(arms, tasks):
    cells = Counter((arms["opus"][t]["resolved"], arms["gpt"][t]["resolved"]) for t in tasks)
    return {"n": len(tasks), "both": cells[True, True], "opusOnly": cells[True, False],
            "gptOnly": cells[False, True], "neither": cells[False, False]}


def score_choices(arms, choices, default, mode):
    resolved = recovered = lost = switched = 0
    cost = Decimal(0)
    other = next(model for model in MODELS if model != default)
    for task, model in choices.items():
        winner = arms[model][task]
        original = arms[default][task]
        resolved += winner["resolved"]
        switched += model != default
        recovered += winner["resolved"] and not original["resolved"]
        lost += original["resolved"] and not winner["resolved"]
        if mode == "single":
            cost += winner["cost"]
        else:
            cost += original["cost"]
            if mode == "paired" or model != default:
                cost += arms[other][task]["cost"]
    return {"resolved": resolved, "publishedRunCostUSD": cost,
            "switched": switched, "recovered": recovered, "lost": lost}


def fit_effort(arms, default, train, test, mode):
    other = next(model for model in MODELS if model != default)
    ordered = {model: sorted(rows[t]["api_calls"] for t in train) for model, rows in arms.items()}

    def rank(model, task):
        # Numerator of the empirical midrank; both models share denominator 2 * len(train).
        calls = arms[model][task]["api_calls"]
        return bisect_left(ordered[model], calls) + bisect_right(ordered[model], calls)

    def run(ids, cutoff):
        choices = {}
        for task in ids:
            switch = False
            if cutoff is not None:
                limit = 2 * len(train) * cutoff
                if mode == "cascade":
                    switch = 10 * rank(default, task) >= limit
                else:
                    switch = 10 * (rank(default, task) - rank(other, task)) > limit
            choices[task] = other if switch else default
        return score_choices(arms, choices, default, mode)

    candidates = []
    for cutoff in [None, *range(11)]:
        row = run(train, cutoff)
        key = (row["resolved"], -row["publishedRunCostUSD"], -row["switched"], 11 if cutoff is None else cutoff)
        candidates.append((key, cutoff, row))
    _, cutoff, fitted = max(candidates, key=lambda candidate: candidate[0])
    return {"threshold": None if cutoff is None else cutoff / 10, "train": fitted, "test": run(test, cutoff)}


def evaluate(opus, gpt):
    if opus.keys() != gpt.keys():
        raise ValueError("unpaired submissions")
    tasks = sorted(opus)
    train = [t for t in tasks if is_train(t)]
    test = [t for t in tasks if not is_train(t)]
    if not train or not test:
        raise ValueError("empty split")
    arms = {"opus": opus, "gpt": gpt}
    def wins(model, ids):
        return sum(arms[model][t]["resolved"] for t in ids)

    default = "opus" if wins("opus", train) >= wins("gpt", train) else "gpt"
    other = next(model for model in MODELS if model != default)
    grouped = defaultdict(list)
    for task in train:
        grouped[repository(task)].append(task)
    switches = {repo: other for repo, rows in grouped.items()
                if len(rows) >= 10 and wins(other, rows) - wins(default, rows) >= 2}
    choices = {t: switches.get(repository(t), default) for t in test}
    held_out = {m: score_choices(arms, dict.fromkeys(test, m), default, "single") for m in MODELS}
    held_out["repositoryRule"] = score_choices(arms, choices, default, "single")
    return {"all": overlap(arms, tasks), "train": overlap(arms, train), "test": overlap(arms, test),
            "default": default, "trainedSwitches": switches, "heldOut": held_out,
            "effortPolicies": {mode: fit_effort(arms, default, train, test, mode) for mode in ("cascade", "paired")}}


def dollars(value):
    if not isinstance(value, Decimal):
        raise TypeError("unexpected non-JSON value")
    return str(value.quantize(Decimal(".000001")))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("opus", type=Path, help="Claude Opus 4.6 per_instance_details.json")
    parser.add_argument("gpt", type=Path, help="GPT-5.2 high per_instance_details.json")
    args = parser.parse_args()
    pins = json.loads((HERE / "pins.json").read_text())
    result = evaluate(read_records(args.opus, pins["opus"]), read_records(args.gpt, pins["gpt"]))
    encoded = json.dumps(result, default=dollars, indent=2)
    if json.loads(encoded) != json.loads((HERE / "expected.json").read_text()):
        raise ValueError("score differs from recorded result")
    print(encoded)
