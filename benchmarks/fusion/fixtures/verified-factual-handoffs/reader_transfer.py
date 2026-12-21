"""Transfer a neutral output instruction to two sealed eight-title reader panels."""

import argparse
import json
from collections import Counter
from pathlib import Path

from budgeted_shortlist import readings
from contextual_entity import parse, rank, request
from label_example import variant
from local_receipts import checked_run, key
from qampari import FAMILIES, cost, hashed
from retrieval_width import paired, validate_cached_reading
from shadowlink import select
from shortlist_confirmation import FAMILIES_IN_ORDER, Ballots, routes, shortlist

PANELS = ("shortlist-confirmation", "budgeted-shortlist")


def originals(cache):
    previous, _ = select(cache)
    wide, _ = select(cache, sizes=range(13, 31), exclude=previous)
    cases, rows, seen = [], [], set()
    for n, panel in enumerate(PANELS):
        report = json.loads(
            Path(__file__).with_name(panel + "-results.json").read_bytes()
        )
        pairs = wide[n * 48 : (n + 1) * 48]
        groups = [hashed("group", a.name) for a, _ in pairs]
        if (
            len(set(groups)) != 48
            or sorted(groups) != sorted(report["groups"])
            or seen.intersection(groups)
        ):
            raise ValueError("unexpected or overlapping source groups")
        seen.update(groups)
        panel_cases = [shortlist(c) for pair in pairs for c in pair]
        result = checked_run(
            panel_cases,
            cache / (panel + "-v1.jsonl"),
            "replay",
            report["journal_sha256"],
            evaluate=lambda examples, j: {"rows": readings(examples, j)},
        )
        for row in result["rows"]:
            for f, (_, receipt) in row.items():
                validate_cached_reading(receipt, FAMILIES[f])
        cases.extend(panel_cases)
        rows.extend(result["rows"])
    return cases, rows


def fusion(cases, rows, llama_arm, qwen_arm):
    metrics = {}
    coverage = Counter()
    for c, row in zip(cases, rows, strict=True):
        l, lr = row["llama", llama_arm]
        q, qr = row["qwen", qwen_arm]
        order, gap = rank(c, "semantic_pop")
        choices = routes(Ballots(order[0], gap, l, q), None)
        choices["handoff"] = (q, ("qwen",)) if q == order[0] else (l, ("qwen", "llama"))
        name = {
            (True, True): "both_correct",
            (True, False): "llama_only",
            (False, True): "qwen_only",
            (False, False): "both_wrong",
        }[l == c.gold, q == c.gold]
        coverage[name] += 1
        coverage["agree_wrong"] += l is not None and l == q and l != c.gold
        coverage["outside_menu"] += c.gold not in c.options
        for arm in ("qwen_first_agreement", "quorum_qwen_first", "handoff"):
            answer, charged = choices[arm]
            m = metrics.setdefault(arm, Counter())
            m["correct"] += answer == c.gold
            m["wrong"] += answer is not None and answer != c.gold
            m["deferred"] += answer is None
            m["rescues_vs_direct_llama"] += answer == c.gold and l != c.gold
            m["losses_vs_direct_llama"] += answer != c.gold and l == c.gold
            m.update(cost([{"llama": lr, "qwen": qr}[f] for f in charged]))
    return {"proposal_coverage": coverage, "routes": metrics}


def panel_result(cases, rows, labels):
    direct = {}
    for f in FAMILIES_IN_ORDER:
        arms, transitions = {}, Counter()
        answers = {}
        for arm in ("original", "neutral"):
            entries = [r[f, arm] for r in rows]
            values = [v for v, _ in entries]
            answers[arm] = values
            displayed = [
                {v: k for k, v in m[f].items()}.get(v, "invalid")
                for v, m in zip(values, labels, strict=True)
            ]
            arms[arm] = {
                "correct": sum(v == c.gold for v, c in zip(values, cases, strict=True)),
                "labels": Counter(displayed),
                "invalid": displayed.count("invalid"),
                "usage": cost([r for _, r in entries]),
            }
            if arm == "original":
                old = displayed
            else:
                transitions.update(
                    f"{a}_to_{b}" for a, b in zip(old, displayed, strict=True)
                )
        direct[f] = {
            **arms,
            "transitions": transitions,
            "paired": paired(cases, answers["original"], answers["neutral"]),
        }
    return {
        "cases": len(cases),
        "direct": direct,
        "fusion_by_llama_then_qwen_arm": {
            f"{l}_{q}": fusion(cases, rows, l, q)
            for l in ("original", "neutral")
            for q in ("original", "neutral")
        },
    }


def evaluate(data, journal):
    cases, baseline = data
    plan = {}
    expected = {}
    for f in FAMILIES_IN_ORDER:
        for i, c in enumerate(cases):
            req, labels = request(c, f, f == "qwen")
            req = variant(req, "neutral")
            plan[i, f] = req, labels
            expected[key(req)] = FAMILIES[f]
    if len(expected) != len(plan) or not journal.done.keys() <= expected.keys():
        raise ValueError("duplicate or unexpected transfer request")
    for k, receipt in journal.done.items():
        validate_cached_reading(receipt, expected[k])
    rows = [{(f, "original"): v for f, v in r.items()} for r in baseline]
    menus = [{} for _ in cases]
    for (i, f), (req, labels) in plan.items():
        receipt = journal.ask(req)
        rows[i][f, "neutral"] = parse(receipt, labels), receipt
        menus[i][f] = labels
    return {
        "panels": {
            panel: panel_result(cases[s], rows[s], menus[s])
            for panel, s in zip(
                (*PANELS, "pooled"),
                (slice(0, 96), slice(96, 192), slice(None)),
                strict=True,
            )
        },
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
        originals(a.cache),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=FAMILIES.values(),
    )
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
