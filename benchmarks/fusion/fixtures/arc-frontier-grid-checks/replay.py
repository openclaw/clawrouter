"""Replay fixed one- and two-answer policies on aligned ARC Prize attempts."""
import argparse
import csv
from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction
import json
import math
from pathlib import Path
import re


MODELS = {
    "gpt": "gpt-5-4-pro-xhigh",
    "claude": "claude-opus-4-8-high",
    "gemini": "gemini-3-1-pro-preview",
}
FIELDS = ["task", "pair", "worker", "attempt", "admissible", "correct", "cost", "tokens"]
ATTEMPTS = [(worker, i) for worker in MODELS for i in (1, 2)]


def shape(grid):
    if not isinstance(grid, list) or not 1 <= len(grid) <= 30:
        return None
    if not isinstance(grid[0], list) or not 1 <= len(grid[0]) <= 30:
        return None
    width = len(grid[0])
    for row in grid:
        if not isinstance(row, list) or len(row) != width:
            return None
        if any(type(value) is not int or not 0 <= value <= 9 for value in row):
            return None
    return len(grid), width


def palette(grid):
    return {value for row in grid for value in row}


def admissible(examples, query, answer):
    actual = shape(answer)
    if actual is None:
        return False
    query_shape = shape(query)
    pairs = [(shape(ex["input"]), shape(ex["output"])) for ex in examples]
    if not pairs or not query_shape or any(not a or not b for a, b in pairs):
        raise ValueError("invalid ARC demonstrations or input")
    options = set()
    if all(a == b for a, b in pairs):
        options.add(query_shape)
    if all(a[::-1] == b for a, b in pairs):
        options.add(query_shape[::-1])
    fixed = pairs[0][1]
    if all(b == fixed for _, b in pairs):
        options.add(fixed)
    preserves_palette = all(palette(ex["output"]) <= palette(ex["input"]) for ex in examples)
    return (not options or actual in options) and (
        not preserves_palette or palette(answer) <= palette(query)
    )


def exact(expected, answer):
    return shape(answer) is not None and answer == expected


def source_rows(root):
    tasks = sorted(p for p in (root / "tasks").glob("*.json") if re.fullmatch("[0-9a-f]{8}", p.stem))
    if len(tasks) != 120:
        raise ValueError("expected all 120 pinned evaluation tasks")
    coverage = Counter()
    rows = []
    for path in tasks:
        task = json.loads(path.read_text())
        records = []
        for worker, directory in MODELS.items():
            file = root / directory / path.name
            if not file.exists():
                coverage[f"{worker}_missing_file"] += 1
                continue
            pairs = json.loads(file.read_text())
            if len(pairs) != len(task["test"]) or any(
                not isinstance(pair, dict) or any(not isinstance(pair.get(f"attempt_{i}"), dict) for i in (1, 2))
                for pair in pairs
            ):
                coverage[f"{worker}_incomplete_file"] += 1
                continue
            seen = set()
            for pair in pairs:
                indices = set()
                for i in (1, 2):
                    attempt = pair[f"attempt_{i}"]
                    meta = attempt["metadata"]
                    index = meta["pair_index"]
                    if meta["task_id"] != path.stem or type(index) is not int or not 0 <= index < len(task["test"]):
                        raise ValueError(f"misaligned source {file.name} {worker}")
                    indices.add(index)
                    query = task["test"][index]
                    answer = attempt["answer"]
                    accepted = admissible(task["train"], query["input"], answer)
                    correct = exact(query["output"], answer)
                    if type(attempt.get("correct")) is bool and attempt["correct"] != correct:
                        raise ValueError(f"source grade differs for {file.name} {worker} {index} {i}")
                    price = (meta.get("cost") or {}).get("total_cost")
                    if price is not None and (not math.isfinite(price) or price < 0):
                        raise ValueError("invalid recorded cost")
                    tokens = (meta.get("usage") or {}).get("total_tokens")
                    if type(tokens) is not int or tokens < 0:
                        raise ValueError("invalid recorded token count")
                    records.append([path.stem, index, worker, i, int(accepted), int(correct), price, tokens])
                if len(indices) != 1 or seen & indices:
                    raise ValueError(f"duplicate or mismatched board in {file.name}")
                seen |= indices
        if len(records) == len(task["test"]) * len(ATTEMPTS):
            coverage["complete_tasks"] += 1
            rows.extend(records)
    return sorted(rows), dict(sorted(coverage.items()))


@dataclass(frozen=True)
class Result:
    admissible: bool
    correct: bool
    cost: Decimal | None
    tokens: int


def read_rows(path):
    boards = defaultdict(dict)
    with path.open(newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != FIELDS:
            raise ValueError("unexpected columns")
        for row in reader:
            task = row["task"]
            index = int(row["pair"])
            k = (row["worker"], int(row["attempt"]))
            board = boards[task, index]
            if not re.fullmatch("[0-9a-f]{8}", task) or index < 0 or k not in ATTEMPTS or k in board:
                raise ValueError("unexpected or duplicate observation")
            if {row["admissible"], row["correct"]} - {"0", "1"}:
                raise ValueError("invalid indicator")
            cost = Decimal(row["cost"]) if row["cost"] else None
            if cost is not None and (not cost.is_finite() or cost < 0):
                raise ValueError("invalid recorded cost")
            tokens = int(row["tokens"])
            if tokens < 0:
                raise ValueError("invalid recorded token count")
            board[k] = Result(row["admissible"] == "1", row["correct"] == "1", cost, tokens)
    if not boards or any(set(board) != set(ATTEMPTS) for board in boards.values()):
        raise ValueError("incomplete panel")
    return boards


def choose(mode, primary, peer):
    if mode == "single":
        return [primary], [primary]
    if mode == "two":
        return [primary, peer], [primary, peer]
    if mode == "gate":
        if primary.admissible:
            return [primary], [primary]
        return [peer if peer.admissible else primary], [primary, peer]
    raise ValueError("unknown policy")


def evaluate(boards, worker, mode, alternate):
    scores = defaultdict(list)
    stats = Counter()
    spend = Decimal(0)
    for (task, _), board in boards.items():
        primary = board[worker, 1]
        peer = board[alternate] if alternate else None
        delivered, called = choose(mode, primary, peer)
        passed = any(r.correct for r in delivered)
        scores[task].append(passed)
        stats["boards_solved"] += passed
        stats["rescues"] += passed and not primary.correct
        stats["harms"] += primary.correct and not passed
        stats["switches"] += mode == "gate" and delivered[0] is not primary
        stats["accepted_wrong_primary"] += primary.admissible and not primary.correct
        stats["wrong_primary"] += not primary.correct
        stats["calls"] += len(called)
        for r in called:
            stats["total_tokens"] += r.tokens
            if r.cost is None:
                stats["missing_cost"] += 1
            elif r.cost == 0:
                stats["zero_cost"] += 1
            else:
                spend += r.cost
    task_scores = {task: Fraction(sum(r), len(r)) for task, r in scores.items()}
    summary = dict(stats, solved_tasks=sum(s == 1 for s in task_scores.values()),
                   task_balanced_percent=round(100 * float(sum(task_scores.values()) / len(task_scores)), 4),
                   positive_recorded_cost_usd=str(spend))
    return summary, task_scores


def report(boards):
    output = {}
    comparisons = {}
    def add(name, worker, mode, alternate=None):
        output[name], comparisons[name] = evaluate(boards, worker, mode, alternate)
    for worker in MODELS:
        add(worker, worker, "single")
        add(worker + "_twice", worker, "two", (worker, 2))
    for peer, attempt in [("gpt", 2), ("claude", 1), ("gemini", 1)]:
        add("gate_" + peer, "gpt", "gate", (peer, attempt))
        if peer != "gpt":
            add("gpt_plus_" + peer, "gpt", "two", (peer, attempt))
    pairs = {}
    for name, scores in comparisons.items():
        controls = ["gpt"]
        if name.startswith("gpt_plus_"):
            controls = ["gpt_twice", name.removeprefix("gpt_plus_") + "_twice"]
        elif name.startswith("gate_") and name != "gate_gpt":
            controls += ["gate_gpt", name.removeprefix("gate_")]
        for control in controls:
            if name == control:
                continue
            deltas = [score - comparisons[control][t] for t, score in scores.items()]
            pairs[f"{name} vs {control}"] = [sum(d > 0 for d in deltas), sum(d < 0 for d in deltas)]
    return {"tasks": len({t for t, _ in boards}), "boards": len(boards), "policies": output,
            "paired_task_wins_losses": pairs}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--csv", type=Path, default=Path(__file__).with_name("observations.csv"))
    p.add_argument("--rebuild", type=Path, help="pinned source root with tasks/ and each model directory")
    args = p.parse_args()
    if args.rebuild:
        rows, coverage = source_rows(args.rebuild)
        with args.csv.open("w", newline="") as f:
            writer = csv.writer(f, lineterminator="\n")
            writer.writerow(FIELDS)
            writer.writerows(rows)
        print(json.dumps({"coverage": coverage}, sort_keys=True))
    print(json.dumps(report(read_rows(args.csv)), indent=2))


if __name__ == "__main__":
    main()
