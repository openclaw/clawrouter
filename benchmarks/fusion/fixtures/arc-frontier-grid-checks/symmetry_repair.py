"""Compose actual frontier grid submissions using symmetries shared by demonstrations."""

import argparse
import json
from collections import Counter, defaultdict
from fractions import Fraction
from pathlib import Path

from color_conservation import aligned_boards
from replay import exact, shape

NAMES = ("rows", "columns", "half", "diagonal", "anti-diagonal")


def transform(name, r, c, h, w):
    if name == "rows":
        return h - 1 - r, c
    if name == "columns":
        return r, w - 1 - c
    if name == "half":
        return h - 1 - r, w - 1 - c
    if name == "diagonal":
        return c, r
    if name == "anti-diagonal":
        return w - 1 - c, h - 1 - r
    raise ValueError(name)


def applicable(name, h, w):
    if name == "rows":
        return h > 1
    if name == "columns":
        return w > 1
    if name == "half":
        return h * w > 1
    return h == w and h > 1


def infer(examples):
    outputs = [e["output"] for e in examples]
    if any(not shape(g) for g in outputs):
        raise ValueError("invalid demonstration")
    distinct = {
        tuple(map(tuple, g)) for g in outputs if len({x for row in g for x in row}) > 1
    }
    if len(distinct) < 2:
        return []
    return [name for name in NAMES if all(preserves(grid, name) for grid in outputs)]


def preserves(grid, name):
    h, w = shape(grid)
    if not applicable(name, h, w):
        return False
    for r in range(h):
        for c in range(w):
            rr, cc = transform(name, r, c, h, w)
            if grid[r][c] != grid[rr][cc]:
                return False
    return True


def conflicts(grid, rules):
    dims = shape(grid)
    if dims is None or not rules:
        return []
    h, w = dims
    active = [n for n in rules if applicable(n, h, w)]
    seen = set()
    broken = []
    for r in range(h):
        for c in range(w):
            if (r, c) in seen:
                continue
            orbit = [(r, c)]
            seen.add((r, c))
            for y, x in orbit:
                for rule in active:
                    z = transform(rule, y, x, h, w)
                    if z not in seen:
                        seen.add(z)
                        orbit.append(z)
            if len({grid[y][x] for y, x in orbit}) > 1:
                broken.append(orbit)
    return broken


def compose(first, broken, other=None, majority=False):
    if not broken or (not majority and shape(first) != shape(other)):
        return first
    out = [row.copy() for row in first]
    votes = first if majority else other
    for orbit in broken:
        counts = Counter(votes[r][c] for r, c in orbit)
        value, n = counts.most_common(1)[0]
        if (majority and n * 2 > len(orbit)) or (not majority and n == len(orbit)):
            for r, c in orbit:
                out[r][c] = value
    return out


def decisions(rules, submissions, lead):
    anchor = submissions[lead]
    broken = conflicts(anchor, rules)
    plans = {
        "direct": (anchor, False, None),
        "majority": (compose(anchor, broken, majority=True), False, None),
    }
    same, peer = ("gpt2", "claude1") if lead == "gpt1" else ("claude2", "gpt1")
    for label, other in (("same", same), ("peer", peer)):
        alt = submissions[other] if broken else None
        plans[label + "/compose"] = (compose(anchor, broken, alt), bool(broken), other)
        whole = (
            bool(broken) and shape(alt) == shape(anchor) and not conflicts(alt, rules)
        )
        plans[label + "/whole"] = (alt if whole else anchor, bool(broken), other)
    return plans


def load(cache):
    aligned, digest = aligned_boards(cache)
    pin = json.loads((Path(__file__).with_name("color-results.json")).read_bytes())[
        "source_digest"
    ]
    if digest != pin:
        raise ValueError("archive digest changed")
    return [{**b, "rules": infer(b["train"])} for b in aligned], digest


def cell_ceiling(rows):
    pairs = (("gpt1", "claude1"), ("gpt1", "gpt2"), ("claude1", "claude2"))
    result = {}
    for first, second in pairs:
        categories = dict.fromkeys(
            (
                "whole_exact",
                "additional_cell_cover",
                "unavailable_shape",
                "missing_color_at_coordinate",
            ),
            0,
        )
        additions = []
        for row in rows:
            gold = row["gold"]
            a, b = (row["options"][k] for k in (first, second))
            if exact(gold, a) or exact(gold, b):
                categories["whole_exact"] += 1
            elif shape(a) != shape(gold) or shape(b) != shape(gold):
                categories["unavailable_shape"] += 1
            elif all(
                v in (a[r][c], b[r][c])
                for r, line in enumerate(gold)
                for c, v in enumerate(line)
            ):
                categories["additional_cell_cover"] += 1
                additions.append(
                    {
                        "task": row["task"],
                        "board": row["index"],
                        "triggered": {
                            k: bool(conflicts(row["options"][k], row["rules"]))
                            for k in (first, second)
                            if k.endswith("1")
                        },
                    }
                )
            else:
                categories["missing_color_at_coordinate"] += 1
        assert sum(categories.values()) == len(rows)
        result[first + "/" + second] = {**categories, "additions": additions}
    return result


def score(rows):
    totals = defaultdict(Counter)
    per_task = defaultdict(lambda: defaultdict(list))
    examples = []
    for board in rows:
        task, i = board["task"], board["index"]
        rules, options, gold = board["rules"], board["options"], board["gold"]
        for lead in ("gpt1", "claude1"):
            anchor = options[lead]
            original_ok = exact(gold, anchor)
            for name, (result, called, other) in decisions(
                rules, options, lead
            ).items():
                label = lead + "/" + name
                ok = exact(gold, result)
                alternate = options[other] if other else None
                novel = (
                    called
                    and shape(alternate) is not None
                    and result != anchor
                    and result != alternate
                )
                delta = int(ok) - int(original_ok)
                totals[label].update(
                    {
                        "boards_exact": int(ok),
                        "extra_reads": int(called),
                        "changes": int(result != anchor),
                        "rescues": int(delta > 0),
                        "harms": int(delta < 0),
                        "novel_outputs": int(novel),
                        "novel_exact": int(novel and ok),
                    }
                )
                per_task[label][task].append(ok)
                if delta:
                    examples.append(
                        {
                            "task": task,
                            "board": i,
                            "policy": label,
                            "delta": delta,
                            "novel": novel,
                        }
                    )
    metrics = {}
    by_task = {}
    for label, panel in per_task.items():
        values = {k: Fraction(sum(v), len(v)) for k, v in panel.items()}
        metrics[label] = {
            **totals[label],
            "task_balanced_pct": round(
                float(100 * sum(values.values()) / len(values)), 4
            ),
        }
        by_task[label] = values
    pairs = {}
    for lead in ("gpt1", "claude1"):
        a, b = (by_task[lead + "/" + n + "/compose"] for n in ("peer", "same"))
        pairs[lead] = {
            "mixed_wins": sum(a[t] > b[t] for t in a),
            "mixed_losses": sum(a[t] < b[t] for t in a),
        }
    return {
        "tasks": len({r["task"] for r in rows}),
        "boards": len(rows),
        "boards_with_demonstrated_symmetry": sum(bool(r["rules"]) for r in rows),
        "gold_violations": sum(bool(conflicts(r["gold"], r["rules"])) for r in rows),
        "policies": metrics,
        "mixed_vs_same_puzzles": pairs,
        "transitions": examples,
        "outcome_oracle": cell_ceiling(rows),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    rows, digest = load(parser.parse_args().cache)
    print(
        json.dumps(
            {
                "source_digest": digest,
                "all": score(rows),
                "complete": score([r for r in rows if r["complete"]]),
            },
            indent=2,
            sort_keys=True,
        )
    )
