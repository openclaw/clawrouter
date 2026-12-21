"""Test observable color counts as a trigger on matched frontier submissions."""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from fractions import Fraction
from pathlib import Path

from replay import MODELS, admissible, exact, shape

KEYS = ("gpt1", "gpt2", "claude1", "claude2")


def counts(grid):
    return Counter(x for row in grid for x in row)


def conservation(examples, query):
    pairs = [(counts(e["input"]), counts(e["output"])) for e in examples]
    wanted = counts(query)
    return {
        k: n
        for k, n in wanted.items()
        if len({a[k] for a, _ in pairs if a[k] > 0}) >= 2
        and all(a[k] == b[k] for a, b in pairs)
    }


def signs(examples, query, wanted, answer):
    valid = shape(answer) is not None
    observed = counts(answer) if valid else {}
    return {
        "structure": admissible(examples, query, answer),
        "conserves": valid and all(observed.get(k, 0) == n for k, n in wanted.items()),
    }


def read_file(root, name, hashes):
    b = (root / name).read_bytes()
    hashes[name] = hashlib.sha256(b).hexdigest()
    return json.loads(b)


def align(pairs, task, length, model):
    if not isinstance(pairs, list) or len(pairs) != length:
        raise ValueError("invalid submitted board count")
    aligned = {}
    for pair in pairs:
        indices = set()
        for key in ("attempt_1", "attempt_2"):
            r = pair.get(key)
            if r is None:
                continue
            m = r["metadata"]
            if m["model"] != model:
                raise ValueError("unexpected archive model")
            i = m["pair_index"]
            if m["task_id"] != task or type(i) is not int or not 0 <= i < length:
                raise ValueError("board metadata does not match task")
            indices.add(i)
        if len(indices) > 1:
            raise ValueError("attempts refer to distinct boards")
        # Both missing has no metadata. Resolve only via other unambiguous IDs.
        if not indices:
            continue
        i = indices.pop()
        if i in aligned:
            raise ValueError("duplicate board")
        aligned[i] = pair
    return aligned


def aligned_boards(cache):
    hashes = {}
    paths = sorted(
        p
        for p in (cache / "tasks").glob("*.json")
        if re.fullmatch("[a-f0-9]{8}", p.stem)
    )
    if len(paths) != 120:
        raise ValueError("expected official 120-task inventory")
    boards = []
    for path in paths:
        if not all(
            (cache / MODELS[m] / path.name).is_file() for m in ("gpt", "claude")
        ):
            continue
        task = read_file(cache, "tasks/" + path.name, hashes)
        tests = task["test"]
        train = task["train"]
        attempts = {
            m: align(
                read_file(cache, MODELS[m] + "/" + path.name, hashes),
                path.stem,
                len(tests),
                {"gpt": "galapagos-pro-alpha", "claude": "claude-opus-4-8"}[m],
            )
            for m in ("gpt", "claude")
        }
        batch = []
        complete = True
        for i, case in enumerate(tests):
            query = case["input"]
            options = {}
            for k in KEYS:
                attempt = attempts[k[:-1]].get(i, {}).get("attempt_" + k[-1])
                answer = attempt["answer"] if attempt is not None else None
                correct = exact(case["output"], answer)
                if (
                    attempt
                    and type(attempt.get("correct")) is bool
                    and attempt["correct"] != correct
                ):
                    raise ValueError("upstream grade mismatch")
                options[k] = answer
                complete &= answer is not None
            batch.append(
                {
                    "task": path.stem,
                    "index": i,
                    "train": train,
                    "query": query,
                    "gold": case["output"],
                    "options": options,
                }
            )
        boards.extend({**r, "complete": complete} for r in batch)
    return boards, hashlib.sha256(
        json.dumps(hashes, sort_keys=True).encode()
    ).hexdigest()


def source(cache):
    aligned, digest = aligned_boards(cache)
    boards = []
    for board in aligned:
        train, query, gold = board["train"], board["query"], board["gold"]
        wanted = conservation(train, query)
        options = {
            name: {
                "gate": signs(train, query, wanted, answer),
                "returned": answer is not None,
                "correct": exact(gold, answer),
            }
            for name, answer in board["options"].items()
        }
        boards.append(
            {
                "task": board["task"],
                "index": board["index"],
                "complete": board["complete"],
                "eligible": bool(wanted),
                "gold_breaks_count": bool(wanted)
                and not signs(train, query, wanted, gold)["conserves"],
                "options": options,
            }
        )
    return boards, digest


def select(rule, eligible, first, peer):
    if rule == "structure":
        trigger = not first["structure"]
        accept = peer["structure"]
    elif rule == "counts":
        trigger = eligible and not first["conserves"]
        accept = peer["structure"] and peer["conserves"]
    elif rule == "both":
        trigger = not first["structure"] or (eligible and not first["conserves"])
        accept = peer["structure"] and (not eligible or peer["conserves"])
    else:
        raise ValueError("invalid rule")
    return trigger, trigger and accept


def score(boards):
    panels = defaultdict(lambda: defaultdict(list))
    totals = defaultdict(Counter)
    for row in boards:
        opts = row["options"]
        first = opts["gpt1"]
        policies = {k: (o["correct"], False, False) for k, o in opts.items()}
        for alternative in ("gpt2", "claude1"):
            peer = opts[alternative]
            policies["oracle/" + alternative] = (
                first["correct"] or peer["correct"],
                True,
                False,
            )
            for rule in ("structure", "counts", "both"):
                trigger, switch = select(
                    rule, row["eligible"], first["gate"], peer["gate"]
                )
                policies[rule + "/" + alternative] = (
                    (peer if switch else first)["correct"],
                    trigger,
                    switch,
                )
                diagnostic = totals[rule + "/" + alternative]
                can_rescue = not first["correct"] and peer["correct"]
                diagnostic.update(
                    {
                        "trigger_on_correct": int(trigger and first["correct"]),
                        "rescue_outside_trigger": int(can_rescue and not trigger),
                        "rescue_rejected_by_gate": int(
                            can_rescue and trigger and not switch
                        ),
                    }
                )
        for name, (correct, trigger, switch) in policies.items():
            panels[name][row["task"]].append(correct)
            t = totals[name]
            t.update(
                {
                    "exact": int(correct),
                    "extra_reads": int(trigger),
                    "switches": int(switch),
                    "rescues": int(correct and not first["correct"]),
                    "harms": int(first["correct"] and not correct),
                }
            )
    per_task = {
        name: {t: Fraction(sum(v), len(v)) for t, v in p.items()}
        for name, p in panels.items()
    }
    comparisons = {}
    for rule in ("structure", "counts", "both", "oracle"):
        a, b = (per_task[rule + "/" + k] for k in ("claude1", "gpt2"))
        comparisons[rule] = {
            "wins": sum(a[t] > b[t] for t in a),
            "losses": sum(a[t] < b[t] for t in a),
        }
    return {
        "tasks": len(per_task["gpt1"]),
        "boards": len(boards),
        "gold_breaks_count": sum(r["gold_breaks_count"] for r in boards),
        "mixed_vs_repeat": comparisons,
        "policies": {
            n: {
                **totals[n],
                "task_balanced_pct": round(100 * float(sum(by.values()) / len(by)), 4),
            }
            for n, by in per_task.items()
        },
    }


def study(cache):
    boards, pin = source(cache)
    return {
        "source_digest": pin,
        "panels": {
            label: score(rows)
            for label, rows in (
                ("all", boards),
                ("complete", [r for r in boards if r["complete"]]),
                ("eligible", [r for r in boards if r["eligible"]]),
                (
                    "complete_eligible",
                    [r for r in boards if r["complete"] and r["eligible"]],
                ),
            )
        },
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(json.dumps(study(p.parse_args().cache), sort_keys=True, indent=2))
