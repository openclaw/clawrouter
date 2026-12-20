"""Score recorded order-reversed ballots; optionally verify the public frontier answers."""
import argparse
from collections import Counter
import csv
import json
from math import comb
from pathlib import Path
import re

from replay import shape

HERE = Path(__file__).resolve().parent
MODELS = {
    "evidence": ("gpt-5-4-pro-xhigh", "gemini-3-1-pro-preview"),
    "compact": ("gemini-3-1-pro-preview", "claude-opus-4-8-high"),
    "choice": ("gemini-3-deep-think-preview", "gpt-5-4-high"),
}
SIZES = {"evidence": 24, "compact": 15, "choice": 16, "compact-control": 3, "choice-control": 3}


def selected_worker(primary_position, vote1, vote2):
    """The second presentation reverses both positions. Abstain on an inconsistent pair."""
    if vote1 not in ("1", "2") or vote2 not in ("1", "2") or vote1 == vote2:
        return None
    return "primary" if int(vote1) == primary_position else "peer"


def verify_source(source, row):
    task, board = row["task"], int(row["board"])
    expected = json.loads((source / "tasks" / f"{task}.json").read_text())["test"][board]["output"]
    answers = []
    for model, field in zip(MODELS[row["panel"]], ("primary_correct", "peer_correct")):
        records = json.loads((source / model / f"{task}.json").read_text())
        matches = [r["attempt_1"] for r in records if r["attempt_1"]["metadata"]["pair_index"] == board]
        if len(matches) != 1 or matches[0]["metadata"]["task_id"] != task:
            raise ValueError(f"misaligned {model} attempt for {task}")
        answer = matches[0]["answer"]
        if shape(answer) is None or int(answer == expected) != int(row[field]):
            raise ValueError(f"incorrect {model} grade for {task}")
        answers.append(answer)
    if answers[0] == answers[1]:
        raise ValueError(f"identical candidates on {task}")


def score(rows, source=None):
    by_panel = {name: Counter() for name in SIZES}
    cases = set()
    frontier = set()
    for row in rows:
        panel, task = row["panel"], row["task"]
        if panel not in by_panel or (panel, task) in cases:
            raise ValueError("unknown panel or duplicate puzzle")
        cases.add((panel, task))
        position = int(row["primary_position"])
        votes = (row["vote_1"], row["vote_2"])
        flags = (row["primary_correct"], row["peer_correct"])
        if (position not in (1, 2) or any(v not in ("1", "2", "abstain", "length") for v in votes)
                or any(v not in ("0", "1") for v in flags) or flags == ("1", "1") or int(row["board"]) < 0):
            raise ValueError("invalid vote or grade")
        if panel in MODELS:
            if not re.fullmatch("[0-9a-f]{8}", task) or task in frontier:
                raise ValueError("invalid or overlapping frontier task")
            frontier.add(task)
            if source:
                verify_source(source, row)
        elif task not in ("recolor", "mirror", "repeat") or flags != ("1", "0") or int(row["board"]) != 0:
            raise ValueError("invalid positive control")
        primary, peer = map(int, flags)
        choice = selected_worker(position, *votes)
        c = by_panel[panel]
        c["boards"] += 1
        c["primary"] += primary
        c["peer"] += peer
        c["oracle"] += max(primary, peer)
        c["consistent"] += choice is not None
        c["switched"] += choice == "peer"
        c["rescues"] += choice == "peer" and peer > primary
        c["harms"] += choice == "peer" and primary > peer
        c["policy"] += peer if choice == "peer" else primary
        c["peer_first_policy"] += primary if choice == "primary" else peer
        c["length_votes"] += votes.count("length")
        c["explicit_abstentions"] += votes.count("abstain")
        c["correct_control_votes"] += (int(votes[0] == str(position)) +
                                       int(votes[1] == str(3 - position))) if panel not in MODELS else 0
        for field in ("input_tokens", "output_tokens"):
            tokens = int(row[field])
            if tokens < 0:
                raise ValueError("negative usage")
            c[field] += tokens
    if any(c["boards"] != SIZES[name] for name, c in by_panel.items()):
        raise ValueError("incomplete panel")
    results = {}
    for name, counts in by_panel.items():
        n = counts["rescues"] + counts["harms"]
        tail = sum(comb(n, i) for i in range(min(counts["rescues"], counts["harms"]) + 1))
        results[name] = {**counts, "paired_p": min(1, 2 * tail / 2**n)}
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="optional directory with pinned ARC task and attempt files")
    args = parser.parse_args()
    with (HERE / "local-judge.csv").open(newline="") as f:
        print(json.dumps(score(csv.DictReader(f), args.source), indent=2))
