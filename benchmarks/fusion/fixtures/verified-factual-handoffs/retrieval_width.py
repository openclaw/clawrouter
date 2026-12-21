"""Test whether four additional retrieval candidates change large-reader accuracy."""

import argparse
import json
from collections import Counter
from pathlib import Path

from contextual_entity import choice_request, parse, rank
from plan_shortlist_batch import plan as plan_batch
from qampari import FAMILIES, cost, hashed
from shadowlink import select, title
from shortlist_confirmation import FAMILIES_IN_ORDER, agree
from synthesize import checked_run, discordant_p, key, validate_receipt

WIDTHS = (8, 12)


def menu_request(case, family, order, width):
    if width not in WIDTHS or len(order) < 12:
        raise ValueError("expected an eight- or twelve-candidate menu from a wide pool")
    first, extra = set(order[:8]), set(order[8:width])
    presentation = case.options[::-1] if family == "qwen" else case.options
    ids = [u for u in presentation if u in first] + [
        u for u in presentation if u in extra
    ]
    return choice_request(
        family, case.before, case.mention, case.after, ((u, title(u)) for u in ids)
    )


def transfer_cases(cache):
    previous, _ = select(cache)
    wide, _ = select(cache, sizes=range(13, 31), exclude=previous)
    pairs = wide[96:144]
    if len(pairs) != 48:
        raise ValueError("incomplete width-transfer cohort")
    return [c for pair in pairs for c in pair]


def validate_cached_reading(receipt, model):
    if (
        receipt.get("model") != model
        or "elapsed_ns" not in receipt
        or "stop" not in receipt
    ):
        raise ValueError("cached reading has the wrong model or missing usage")
    validate_receipt(receipt)


def read_panel(cases, orders, journal):
    plan = {
        (i, f, w): menu_request(c, f, orders[i], w)
        for f in FAMILIES_IN_ORDER
        for i, c in enumerate(cases)
        for w in WIDTHS
    }
    expected = {key(req): req["model"] for req, _ in plan.values()}
    if len(expected) != len(plan) or not journal.done.keys() <= expected.keys():
        raise ValueError("duplicate or unexpected width request")
    for k, receipt in journal.done.items():
        validate_cached_reading(receipt, expected[k])
    rows = [{} for _ in cases]
    for (i, f, w), (req, labels) in plan.items():
        receipt = journal.ask(req)
        rows[i][f, w] = parse(receipt, labels), receipt
    return rows


def routing(case, order, row):
    arms = {f"{f}_{w}": (value, [(f, w)]) for (f, w), (value, _) in row.items()}
    for lw in WIDTHS:
        for qw in WIDTHS:
            l, q = ("llama", lw), ("qwen", qw)
            arms[f"agree_{lw}_{qw}"] = (agree(row[l][0], row[q][0]), [l, q])
    lexical = {rank(case, method)[0][0] for method in ("vsm", "tvsm")}
    chosen = 12 if lexical.intersection(order[8:12]) else 8
    for f in FAMILIES_IN_ORDER:
        arms[f"{f}_lexical_width"] = arms[f"{f}_{chosen}"]
    first = ("qwen", 8)
    for f, w in (("llama", 8), ("llama", 12), ("qwen", 12)):
        second = (f, w)
        route = (
            (row[first][0], [first])
            if row[first][0] == order[0]
            else (row[second][0], [first, second])
        )
        arms[f"handoff_{f}_{w}"] = route
    return arms, chosen


def paired(cases, baseline, candidate):
    counts = Counter()
    names = Counter()
    for c, first, second in zip(cases, baseline, candidate, strict=True):
        change = int(second == c.gold) - int(first == c.gold)
        names[c.name] += change
        counts["gained_correct"] += change == 1
        counts["lost_correct"] += change == -1
        counts["gained_wrong"] += first != second and second not in (None, c.gold)
        counts["removed_wrong"] += first != second and first not in (None, c.gold)
        counts["added_deferrals"] += first is not None and second is None
        counts["removed_deferrals"] += first is None and second is not None
    wins = sum(n > 0 for n in names.values())
    losses = sum(n < 0 for n in names.values())
    return {
        **counts,
        "case_exact_p": discordant_p(counts["gained_correct"], counts["lost_correct"]),
        "names_won": wins,
        "names_lost": losses,
        "names_tied": len(names) - wins - losses,
        "name_sign_p": discordant_p(wins, losses),
    }


def repeat_budget(cases, orders, rows):
    packets = [
        {
            "id": hashed("shortlist-budget", c.before + c.mention + c.after),
            "ranking": order[:8],
            "proposal": row["qwen", 8][0],
        }
        for c, order, row in zip(cases, orders, rows, strict=True)
    ]
    cheap = [r["qwen", 8][0] for r in rows]
    heavy = [r["llama", 8][0] for r in rows]
    results = {}
    for percent in (25, 50):
        quota = len(cases) * percent // 100
        selected = set(plan_batch(packets, quota))
        decisions, receipts = [], []
        for packet, row in zip(packets, rows, strict=True):
            upgrade = packet["id"] in selected
            receipts.append(row["qwen", 8][1])
            if upgrade:
                receipts.append(row["llama", 8][1])
            decisions.append(row["llama" if upgrade else "qwen", 8][0])
        results[str(percent)] = {
            "correct": sum(a == c.gold for c, a in zip(cases, decisions, strict=True)),
            "heavy_calls": quota,
            "uniform_expected_correct": sum(
                (quota * (h == c.gold) + (len(cases) - quota) * (q == c.gold))
                / len(cases)
                for c, h, q in zip(cases, heavy, cheap, strict=True)
            ),
            "vs_qwen": paired(cases, cheap, decisions),
            "vs_llama": paired(cases, heavy, decisions),
            **cost(receipts),
        }
    return results


def evaluate(cases, journal):
    orders = [rank(c, "semantic_pop")[0] for c in cases]
    rows = read_panel(cases, orders, journal)
    totals, answers = {}, {}
    strata = {}
    expanded = 0
    for c, order, row in zip(cases, orders, rows, strict=True):
        tier = (
            "in_eight"
            if c.gold in order[:8]
            else ("added_four" if c.gold in order[8:12] else "outside_twelve")
        )
        group = strata.setdefault(tier, Counter())
        group["cases"] += 1
        arms, chosen = routing(c, order, row)
        expanded += chosen == 12
        for name, (value, used) in arms.items():
            t = totals.setdefault(name, Counter())
            answers.setdefault(name, []).append(value)
            t["correct"] += value == c.gold
            t["wrong"] += value not in (None, c.gold)
            t["deferred"] += value is None
            t["llama_calls"] += sum(f == "llama" for f, _ in used)
            t.update(cost([row[tag][1] for tag in used]))
        for f in FAMILIES_IN_ORDER:
            a, b = row[f, 8][0], row[f, 12][0]
            group[f + "_gained"] += a != c.gold and b == c.gold
            group[f + "_lost"] += a == c.gold and b != c.gold
    comparisons = {}
    for name in totals:
        if name.startswith("agree_"):
            base = "agree_8_8"
        elif name.startswith("handoff_"):
            base = "qwen_8"
        else:
            base = name.partition("_")[0] + "_8"
        if name != base:
            comparisons[f"{name}-vs-{base}"] = paired(
                cases, answers[base], answers[name]
            )
    for second in ("llama_8", "llama_12", "qwen_12"):
        route = "handoff_" + second
        comparisons[f"{route}-vs-{second}"] = paired(
            cases, answers[second], answers[route]
        )
    for base in ("handoff_llama_8", "handoff_qwen_12"):
        comparisons["handoff_llama_12-vs-" + base] = paired(
            cases, answers[base], answers["handoff_llama_12"]
        )
    return {
        "cases": len(cases),
        "groups": sorted({hashed("group", c.name) for c in cases}),
        "lexical_widened": expanded,
        "published_rank_control": repeat_budget(cases, orders, rows),
        "retrieval_strata": strata,
        "routes": totals,
        "comparisons": comparisons,
        "acquisition": cost(list(journal.done.values())),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    result = checked_run(
        transfer_cases(a.cache),
        a.journal,
        a.mode,
        a.expect_sha256,
        models=FAMILIES.values(),
        evaluate=evaluate,
    )
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
