"""Score the prespecified role assignment and revision trial on 40 further puzzles."""
import argparse
from collections import Counter, defaultdict
import json
from math import comb
from pathlib import Path

from crossings import combine, grade
from replay import ARMS, HERE, MODELS, compact, messages_key, request_key, require, sha, source, validate_slots

TRANSFER_SHA = "d0e8f7f79711566a7be0c45facd13a6eb102fbca5bbc30d1bf5fc43ab9a06cdc"
POOLS = {"large_B": [("large", "B")],
         "large_AB": [("large", "A"), ("large", "B")], "peer_AB": [("peer", "A"), ("peer", "B")],
         "mixed": [("large", "A"), ("peer", "B")], "reverse": [("peer", "A"), ("large", "B")]}
REVISED = ("reverse", "large_AB", "peer_AB")


def sign_test(wins, losses):
    """Exact two-sided binomial test, excluding ties."""
    n = wins + losses
    return min(1, 2 * sum(comb(n, i) for i in range(min(wins, losses) + 1)) / 2**n)


def check_receipt(receipt, arm, fingerprint):
    require(receipt["request"] == fingerprint, "request differs from recorded prompt")
    validate_slots(receipt, arm)


def predict(row, clues, prompts, revision_prompt):
    runs = row["runs"]
    require(set(runs) == set(MODELS) and set(row["revisions"]) == set(REVISED), "missing model or revision")
    for size, arms in runs.items():
        require(set(arms) == set(ARMS) - ({"direct"} if size == "peer" else set()), "missing local ballot")
        for arm, r in arms.items():
            check_receipt(r, arm, request_key(prompts, size, arm, clues))

    boards = {"large_direct": runs["large"]["direct"]["slots"]}
    usage = {"large_direct": [runs["large"]["direct"]]}
    for name, participants in POOLS.items():
        ballots, calls = [], []
        for size, prompt in participants:
            pair = [runs[size][prompt + d] for d in ("h", "v")]
            calls.extend(pair)
            ballots.append(pair[0]["slots"] + pair[1]["slots"])
        boards[name], usage[name] = combine(ballots), calls
    for name in REVISED:
        inputs = {"across": clues[:5], "down": clues[5:], "proposed_rows": boards[name]}
        messages = [{"role": "system", "content": revision_prompt},
                    {"role": "user", "content": compact(inputs).decode()}]
        receipt = row["revisions"][name]
        check_receipt(receipt, "direct", messages_key("large", messages))
        boards[name + "_revision"] = receipt["slots"]
        usage[name + "_revision"] = [*usage[name], receipt]
    return boards, usage


def transfer(data, puzzles, initial, prompts, revision_prompt):
    prior = {r["source_index"] for r in initial}
    frozen = [{"id": r["id"], "source_index": r["source_index"], "clues": puzzles[r["source_index"]][0]} for r in data]
    require(len(initial) == len(prior) == 60, "original panel incomplete")
    require(len(data) == 40 and not prior.intersection(r["source_index"] for r in data), "transfer panel overlap")
    require(sha(compact(frozen)) == TRANSFER_SHA, "transfer panel differs from frozen selection")
    results = [predict(row, puzzle["clues"], prompts, revision_prompt) for row, puzzle in zip(data, frozen)]
    stats = defaultdict(Counter)
    pairs = {
        "four_calls": ("reverse", "large_AB"), "five_calls": ("reverse_revision", "large_AB_revision"),
        "mixed_revision_gain": ("reverse_revision", "reverse"), "large_revision_gain": ("large_AB_revision", "large_AB"),
    }
    contrasts = defaultdict(Counter)
    for row, (boards, usage) in zip(data, results):
        letters = "".join(puzzles[row["source_index"]][1]).upper()
        gold = [letters[i:i+5] for i in range(0, 25, 5)]
        scores = {name: grade(b, gold) for name, b in boards.items()}
        for name, calls in usage.items():
            stats[name].update(scores[name])
            stats[name].update({"puzzles": 1, "calls": len(calls), "input": sum(r["input"] for r in calls),
                                "output": sum(r["output"] for r in calls)})
        for name, (candidate, baseline) in pairs.items():
            diff = scores[candidate]["words"] - scores[baseline]["words"]
            contrasts[name]["wins" if diff > 0 else "losses" if diff < 0 else "ties"] += 1
            contrasts[name]["word_difference"] += diff
    for contrast in contrasts.values():
        contrast["two_sided_sign_p"] = sign_test(contrast["wins"], contrast["losses"])
    return {"totals": stats, "paired_words": contrasts,
            "prediction_sha256": sha(compact([b for b, _ in results]))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--puzzles", required=True, type=Path)
    args = parser.parse_args()
    def read_lines(name):
        return [json.loads(line) for line in (HERE / name).read_text().splitlines()]
    result = transfer(read_lines("transfer-ballots.jsonl"), source(args.puzzles, "puzzles"), read_lines("ballots.jsonl"),
                      json.loads((HERE / "prompts.json").read_text()), json.loads((HERE / "revision-prompt.json").read_text()))
    print(json.dumps(result, indent=2, sort_keys=True))
