"""Repeat the shipped Qwen-first packet strategies on 48 other passages."""

import argparse
import json
from collections import Counter
from pathlib import Path

from contextual_entity import rank
from evidence_critique import cohort, collect
from local_receipts import checked_run, key
from qampari import FAMILIES, cost
from resolve_entity import decode, planned, resolve
from retrieval_width import paired, validate_cached_reading
from title_choice_transfer import packet_for

MODES = ("strict", "titles", "schema")


def source(cases, journal):
    seen = set()

    def ask(req):
        seen.add(key(req))
        return journal.ask(req)

    rows = collect(cases, ask)
    if seen != set(journal.done):
        raise ValueError("unexpected source critique receipt")
    return {
        "anchors": [row["anchor"] for row in rows],
        "wider_correct": sum(
            row.get("wide", row["anchor"])[0] == c.gold
            for c, row in zip(cases, rows, strict=True)
        ),
    }


def summarize(cases, baseline, answers):
    result = paired(cases, baseline, answers)
    result["previously_linked_changed"] = sum(
        a is not None and a != b for a, b in zip(baseline, answers, strict=True)
    )
    result["new_correct"] = sum(
        a is None and b == c.gold
        for c, a, b in zip(cases, baseline, answers, strict=True)
    )
    result["new_wrong"] = sum(
        a is None and b not in (None, c.gold)
        for c, a, b in zip(cases, baseline, answers, strict=True)
    )
    return result


def evaluate(data, journal):
    cases, prior = data
    plans = {}
    packets = []
    for i, c in enumerate(cases):
        packet = {**packet_for(c), "preferred": rank(c, "semantic_pop")[0][0]}
        packets.append(packet)
        for schema in (False, True):
            stages = planned(packet, "qwen_quorum", qwen_label_schema=schema)
            if key(stages[1][0]) != prior["anchors"][i][1]["key"]:
                raise ValueError("packet and original anchor differ")
            plans[i, schema] = stages
    ids = {key(v[0][0]) for v in plans.values()}
    if len(ids) != 2 * len(cases) or not journal.done.keys() <= ids:
        raise ValueError("duplicate or foreign replication request")
    for r in journal.done.values():
        validate_cached_reading(r, FAMILIES["qwen"])
    fresh = {tag: journal.ask(stages[0][0]) for tag, stages in plans.items()}
    values, performance = {}, {}
    for mode in MODES:
        metrics = {}
        for i, (c, packet) in enumerate(zip(cases, packets, strict=True)):
            tag = i, mode == "schema"
            stages = plans[tag]
            _, heavy = prior["anchors"][i]
            cheap = fresh[tag]
            q = decode(cheap, stages[0], mode == "titles")
            by_key = {r["key"]: r for r in (heavy, cheap)}

            def ask(req, by_key=by_key):
                return by_key[key(req)]

            chosen, quorum_charged = resolve(
                packet, "qwen_quorum", stages, ask, accept_exact_title=mode == "titles"
            )
            handoff = resolve(
                packet, "qwen_handoff", stages, ask, accept_exact_title=mode == "titles"
            )
            for arm, (v, charged) in {
                "direct": (q, [cheap]),
                "quorum": (chosen, quorum_charged),
                "handoff": handoff,
            }.items():
                values.setdefault((mode, arm), []).append(v)
                m = metrics.setdefault(arm, Counter())
                m["correct"] += v == c.gold
                m["wrong"] += v is not None and v != c.gold
                m["deferred"] += v is None
                m["llama_calls"] += sum(
                    r["model"] == FAMILIES["llama"] for r in charged
                )
                m.update(cost(charged))
        performance[mode] = metrics
    return {
        "cases": len(cases),
        "modes": performance,
        "changes_from_strict": {
            mode: {
                arm: summarize(cases, values["strict", arm], values[mode, arm])
                for arm in performance[mode]
            }
            for mode in ("titles", "schema")
        },
        "direct_llama_correct": sum(
            v == c.gold for c, (v, _) in zip(cases, prior["anchors"], strict=True)
        ),
        "conditional_wider_llama_correct": prior["wider_correct"],
        "acquisition": cost(list(journal.done.values())),
    }


def combined(result):
    first = json.loads(
        Path(__file__).with_name("title-choice-transfer-results.json").read_bytes()
    )["confirmation"]
    arms = first["fusion_with_original_llama"]
    schema = first["schema_control"]["fusion_with_original_llama"]
    old = {"strict": arms["labels"], "titles": arms["titles"], "schema": schema}
    fields = ("correct", "wrong", "deferred", "llama_calls", "calls", "tokens")
    return {
        "cases": first["cases"] + result["cases"],
        "direct_llama_correct": first["direct_llama_correct"]
        + result["direct_llama_correct"],
        "modes": {
            mode: {
                arm: {
                    f: old[mode][arm][f] + result["modes"][mode][arm][f] for f in fields
                }
                for arm in ("quorum", "handoff")
            }
            for mode in MODES
        },
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    cases = cohort(a.cache)
    pin = json.loads(
        Path(__file__).with_name("evidence-critique-results.json").read_bytes()
    )["journal_sha256"]
    prior = checked_run(
        cases, a.cache / "evidence-critique-v1.jsonl", "replay", pin, evaluate=source
    )
    result = checked_run(
        (cases, prior),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=[FAMILIES["qwen"]],
    )
    print(
        json.dumps(
            {"replication": result, "both_confirmation_panels": combined(result)},
            sort_keys=True,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
