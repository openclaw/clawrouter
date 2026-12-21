"""Replay cell-level repairs supported by demonstrations and independent frontier models."""

import argparse
import hashlib
import json
import re
import tarfile
from collections import Counter, defaultdict
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

from replay import shape

MODELS = ("gpt-5", "claude-sonnet-4", "qwen3-235b-a22b-2507")
DIRECTIONS = ((MODELS[0], MODELS[1]), (MODELS[0], MODELS[2]), (MODELS[2], MODELS[0]))
SOURCES = {
    "bench-release.tar.gz": "b79f8cde1a6f029c2efa663a3a3b6f7748defb22341fe59f328cebef6648c8f1",
    "arc-agi-399030444e0a.tar.gz": "cd77474113239c5a0a69a2192988ae6c8038b181d6d4cff17b8acaa70b56a15b",
}


def constraints(examples):
    colors = defaultdict(set)
    support = Counter()
    for ex in examples:
        before, after = ex["input"], ex["output"]
        if not shape(before) or shape(before) != shape(after):
            return {}
        present = set()
        for source, target in zip(before, after, strict=True):
            for a, b in zip(source, target, strict=True):
                colors[a].add(b)
                present.add(a)
        support.update(present)
    return {
        a: next(iter(bs))
        for a, bs in colors.items()
        if len(bs) == 1 and support[a] >= 2
    }


def violations(rule, query, primary):
    if shape(primary) is None or shape(primary) != shape(query):
        return []
    return [
        (i, j, rule[color])
        for i, row in enumerate(query)
        for j, color in enumerate(row)
        if color in rule and primary[i][j] != rule[color]
    ]


def repair(primary, changes, witness=None, *, require_witness):
    if not changes or (require_witness and shape(witness) != shape(primary)):
        return primary
    result = [list(row) for row in primary]
    for i, j, value in changes:
        if not require_witness or witness[i][j] == value:
            result[i][j] = value
    return result


def prompt_boards(prompt):
    grids = []
    for block in re.findall(r"(?m)^(?:[0-9](?: [0-9])*\n)+", prompt + "\n"):
        grids.append([[int(n) for n in line.split()] for line in block.splitlines()])
    return grids


def read_sources(root, *, observe_response=None):
    for name, pin in SOURCES.items():
        with (root / name).open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() != pin:
                raise ValueError(f"source checksum mismatch: {name}")
    tasks = {}
    with tarfile.open(root / "arc-agi-399030444e0a.tar.gz") as tar:
        for member in tar:
            m = re.fullmatch(r"[^/]+/data/evaluation/([a-f0-9]{8})\.json", member.name)
            if m and member.isfile():
                if m[1] in tasks:
                    raise ValueError("duplicate official evaluation task")
                tasks[m[1]] = json.load(tar.extractfile(member))
    if len(tasks) != 400:
        raise ValueError("expected all 400 official evaluation tasks")
    panels = defaultdict(dict)
    prompts = {}
    with tarfile.open(root / "bench-release.tar.gz", "r|gz", bufsize=1 << 20) as tar:
        for member in tar:
            parts = member.name.split("/")
            if (
                len(parts) != 5
                or parts[:3] != ["bench-release", "arc-agi", "v1"]
                or not member.isfile()
            ):
                continue
            model = parts[3]
            if model not in MODELS or not member.name.endswith(".json"):
                continue
            data = json.load(tar.extractfile(member))
            if (
                data["model_name"],
                data["dataset_name"],
                data["split"],
                data["demo"],
            ) != (model, "arc-agi", "v1", False):
                raise ValueError("unexpected evaluation metadata")
            for row in data["records"]:
                m = re.fullmatch(r"ARC-AGI Task ([a-f0-9]{8})", row["origin_query"])
                if not m or m[1] not in tasks or model in panels[m[1]]:
                    raise ValueError("unexpected or duplicate model task")
                key = m[1]
                task = tasks[key]
                gold = [s["output"] for s in task["test"]]
                if row["ground_truth"] != gold:
                    raise ValueError("archive and official keys differ")
                prompt = row["prompt"]
                digest = hashlib.sha256(prompt.encode()).digest()
                if key not in prompts:
                    expected = [
                        ex[k] for ex in task["train"] for k in ("input", "output")
                    ]
                    if prompt_boards(prompt) != expected + [
                        ex["input"] for ex in task["test"]
                    ]:
                        raise ValueError(f"prompt and official boards differ on {key}")
                    prompts[key] = digest
                if prompts[key] != digest:
                    raise ValueError("models received different prompts")
                raw = row["prediction"]
                valid_count = isinstance(raw, list) and len(raw) == len(gold)
                answers = (
                    [g if shape(g) else None for g in raw]
                    if valid_count
                    else [None] * len(gold)
                )
                usage = [row[k] for k in ("prompt_tokens", "completion_tokens")]
                cost = Decimal(str(row["cost"]))
                if (
                    any(type(n) is not int or n < 0 for n in usage)
                    or not cost.is_finite()
                    or cost < 0
                ):
                    raise ValueError("invalid recorded usage")
                panels[key][model] = (answers, sum(usage), cost)
                if observe_response is not None:
                    observe_response(
                        key, model, answers, raw, row["raw_output"], usage, cost
                    )
    if set(tasks) != set(panels) or any(set(p) != set(MODELS) for p in panels.values()):
        raise ValueError("incomplete puzzle or model coverage")
    return tasks, panels


def evaluate(tasks, panels, lead, peer):
    totals = defaultdict(Counter)
    score = defaultdict(Fraction)
    cost = defaultdict(Decimal)
    trigger_tasks = trigger_boards = 0
    scope = Counter(
        reachable_by_some_allowed_edits=0, reachable_by_some_confirmed_edits=0
    )
    for key, task in tasks.items():
        panel = panels[key]
        primary, secondary = panel[lead][0], panel[peer][0]
        rules = constraints(task["train"])
        changes = [
            violations(rules, ex["input"], a)
            for ex, a in zip(task["test"], primary, strict=True)
        ]
        trigger_tasks += any(changes)
        trigger_boards += sum(bool(c) for c in changes)
        answers = {
            n: []
            for n in (
                "lead",
                "peer",
                "rules_only",
                "whole_peer",
                "confirmed_cells",
                "either_oracle",
            )
        }
        for a, b, diff, example in zip(
            primary, secondary, changes, task["test"], strict=True
        ):
            gold = example["output"]
            if diff:
                scope["trigger_wrong_primary"] += a != gold
                scope["trigger_correct_primary"] += a == gold
                if a != gold and shape(a) == shape(gold):
                    edits = {(i, j, value) for i, j, value in diff}
                    required = {
                        (i, j, value)
                        for i, row in enumerate(gold)
                        for j, value in enumerate(row)
                        if a[i][j] != value
                    }
                    if required <= edits:
                        scope["reachable_by_some_allowed_edits"] += 1
                        if shape(b) == shape(a) and all(
                            b[i][j] == value for i, j, value in required
                        ):
                            scope["reachable_by_some_confirmed_edits"] += 1
            values = {
                "lead": a,
                "peer": b,
                "rules_only": repair(a, diff, require_witness=False),
                "whole_peer": b if diff and b is not None else a,
                "confirmed_cells": repair(a, diff, b, require_witness=True),
                "either_oracle": a if a == gold else b,
            }
            for name, board in values.items():
                metric = totals[name]
                answers[name].append(board == gold)
                metric["invalid_boards"] += board is None
                metric["changed_boards"] += board != a
                metric["rescued_boards"] += a != gold and board == gold
                metric["lost_boards"] += a == gold and board != gold
                if name == "confirmed_cells" and board != a and board != b:
                    metric["novel_boards"] += 1
                    metric["novel_exact"] += board == gold
        for name, correctness in answers.items():
            n = len(correctness)
            metric = totals[name]
            metric["exact_boards"] += sum(correctness)
            metric["boards"] += n
            metric["all_correct_tasks"] += all(correctness)
            metric["improved_tasks"] += sum(correctness) > sum(answers["lead"])
            metric["worsened_tasks"] += sum(correctness) < sum(answers["lead"])
            score[name] += Fraction(sum(correctness), n)
            called = [peer] if name == "peer" else [lead]
            if name == "either_oracle" or (
                name in ("whole_peer", "confirmed_cells") and any(changes)
            ):
                called.append(peer)
            metric["calls"] += len(called)
            metric["tokens"] += sum(panel[m][1] for m in called)
            cost[name] += sum(panel[m][2] for m in called)
    return {
        "puzzles": len(tasks),
        "trigger_tasks": trigger_tasks,
        "trigger_boards": trigger_boards,
        "repairable": dict(scope),
        "routes": {
            n: {
                **v,
                "puzzle_balanced_pct": round(float(100 * score[n] / len(tasks)), 4),
                "recorded_cost_usd": str(cost[n]),
            }
            for n, v in totals.items()
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    tasks, panels = read_sources(parser.parse_args().cache)
    print(
        json.dumps(
            {a + "/" + b: evaluate(tasks, panels, a, b) for a, b in DIRECTIONS},
            indent=2,
        )
    )
