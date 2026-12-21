"""Test retrieval-first widening against fixed-width handoff and direct Llama."""

import argparse
import json
from collections import Counter
from pathlib import Path

from contextual_entity import rank
from evidence_critique import cohort
from local_receipts import checked_run, key
from qampari import FAMILIES, cost
from resolve_entity import decode, planned, resolve
from retrieval_width import paired, transfer_cases, validate_cached_reading
from shadowlink import title
from title_choice_transfer import packet_for

ROUTES = ("lead", "qwen_handoff", "lexical_width", "lexical_handoff")


def plans_for(c):
    order = rank(c, "semantic_pop")[0]
    narrow = {**packet_for(c), "preferred": order[0]}
    full = {
        **narrow,
        "ranking": order,
        "lexical_winners": [rank(c, method)[0][0] for method in ("vsm", "tvsm")],
        "candidates": [{"id": u, "title": title(u)} for u in c.options],
    }
    return {
        strategy: (packet, planned(packet, strategy))
        for strategy in ROUTES
        for packet in (full if strategy.startswith("lexical") else narrow,)
    }


def report(name):
    return json.loads(Path(__file__).with_name(name + "-results.json").read_bytes())


def read_source(path, pin, model=None):
    return checked_run(
        None,
        path,
        "replay",
        pin,
        evaluate=lambda _, journal: {
            "entries": {
                k: r
                for k, r in journal.done.items()
                if model is None or r["model"] == model
            }
        },
    )["entries"]


def input_panels(cache):
    from serving_crossover import cases_for

    width = read_source(
        cache / "retrieval-width-v1.jsonl",
        report("retrieval-width")["journal_sha256"],
        FAMILIES["llama"],
    )
    width.update(
        read_source(
            cache / "title-choice-confirmation-v1.jsonl",
            report("title-choice-transfer")["confirmation"]["journal_sha256"],
            FAMILIES["qwen"],
        )
    )
    critique = read_source(
        cache / "evidence-critique-v1.jsonl",
        report("evidence-critique")["journal_sha256"],
        FAMILIES["llama"],
    )
    critique.update(
        read_source(
            cache / "quorum-replication-v1.jsonl",
            report("quorum-replication")["replication"]["journal_sha256"],
            FAMILIES["qwen"],
        )
    )
    timed = {}
    blocks = report("serving-crossover")["blocks"]
    if len(blocks) != 6:
        raise ValueError("expected six measured blocks")
    for i, block in enumerate(blocks, 1):
        for arm, family in (("direct", "llama"), ("serial", "qwen")):
            entries = read_source(
                cache / "serving-crossover-v1" / f"{i}-{arm}.jsonl",
                block["trials"][arm]["journal_sha256"],
                FAMILIES[family],
            )
            if len(entries) != 8 or timed.keys() & entries.keys():
                raise ValueError("duplicate or incomplete serving source")
            timed.update(entries)
    return {
        "development": (transfer_cases(cache), width),
        "confirmation_critique": (cohort(cache), critique),
        "confirmation_serving": (cases_for(cache), timed),
    }


def prepare(panels):
    rows, missing, names = {}, {}, set()
    for name, (cases, prior) in panels.items():
        group = {c.name for c in cases}
        if group & names:
            raise ValueError("overlapping panels")
        names.update(group)
        rows[name] = []
        for c in cases:
            plans = plans_for(c)
            wide = plans["lexical_width"][1][0][0]
            for _, stages in plans.values():
                for req, _ in stages:
                    k = key(req)
                    if k in prior:
                        validate_cached_reading(prior[k], req["model"])
                    elif (
                        name != "development"
                        and len(plans["lexical_width"][1][0][1]) == 12
                        and k == key(wide)
                    ):
                        missing[k] = req
                    else:
                        raise ValueError(
                            "missing fixed baseline or unexpected source request"
                        )
            rows[name].append((c, plans, prior))
    return rows, missing


def score(rows, fresh):
    totals = {a: Counter() for a in ROUTES}
    answers = {a: [] for a in ROUTES}
    cases = []
    widened = both_wrong = same_wrong = 0
    narrow_errors = Counter()
    for c, plans, prior in rows:
        cases.append(c)
        widened += len(plans["lexical_width"][1][0][1]) == 12

        def ask(req, prior=prior):
            k = key(req)
            return prior[k] if k in prior else fresh[k]

        for arm, (packet, stages) in plans.items():
            result, charged = resolve(packet, arm, stages, ask)
            answers[arm].append(result)
            tally = totals[arm]
            tally["correct"] += result == c.gold
            tally["wrong"] += result not in (None, c.gold)
            tally["deferred"] += result is None
            tally.update(cost(charged))
            for family, model in FAMILIES.items():
                used = [r for r in charged if r["model"] == model]
                tally[family + "_calls"] += len(used)
                tally[family + "_tokens"] += cost(used)["tokens"]
        baseline, route = answers["lead"][-1], answers["lexical_handoff"][-1]
        qwen_stage = plans["qwen_handoff"][1][0]
        cheap = decode(ask(qwen_stage[0]), qwen_stage)
        joint_miss = baseline != c.gold and cheap != c.gold
        narrow_errors["both_incorrect"] += joint_miss
        narrow_errors["same_wrong_link"] += baseline == cheap and cheap not in (
            None,
            c.gold,
        )
        narrow_errors["corrected_by_lexical_handoff"] += joint_miss and route == c.gold
        both_wrong += baseline != c.gold and route != c.gold
        same_wrong += baseline == route and route not in (None, c.gold)
    return {
        "cases": len(cases),
        "widened": widened,
        "routes": totals,
        "narrow_reader_errors": narrow_errors,
        "both_incorrect_with_direct": both_wrong,
        "same_wrong_link_as_direct": same_wrong,
        "vs": {
            a: paired(cases, answers[a], answers["lexical_handoff"])
            for a in ROUTES[:-1]
        },
    }


def evaluate(data, journal):
    rows, missing = data
    if not journal.done.keys() <= missing.keys():
        raise ValueError("unexpected supplementary reading")
    for k, r in journal.done.items():
        validate_cached_reading(r, missing[k]["model"])
    fresh = {k: journal.ask(req) for k, req in missing.items()}
    results = {name: score(panel, fresh) for name, panel in rows.items()}
    results["both_confirmation_panels"] = score(
        rows["confirmation_critique"] + rows["confirmation_serving"], fresh
    )
    return {"panels": results, "supplementary": cost(list(fresh.values()))}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    args = p.parse_args()
    data = prepare(input_panels(args.cache))
    result = checked_run(
        data,
        args.journal,
        args.mode,
        args.expect_sha256,
        evaluate=evaluate,
        models=[FAMILIES["llama"]],
    )
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
