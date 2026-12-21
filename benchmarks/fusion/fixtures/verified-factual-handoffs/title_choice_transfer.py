"""Confirm exact-title decoding on the disjoint third entity-linking panel."""

import argparse
import json
from collections import Counter
from pathlib import Path

from contextual_entity import rank, request, variant
from entity_runoff import prior_reads
from local_receipts import checked_run, key
from qampari import FAMILIES, cost
from reader_transfer import originals
from resolve_entity import decode, planned
from retrieval_width import (
    menu_request,
    paired,
    transfer_cases,
    validate_cached_reading,
)
from shadowlink import title
from shortlist_confirmation import Ballots, routes, shortlist


def packet_for(case):
    return {
        "before": case.before,
        "mention": case.mention,
        "after": case.after,
        "candidates": [{"id": u, "title": title(u)} for u in shortlist(case).options],
    }


def audit(cases, stage_rows, fresh, prior):
    decoded, selections = {}, {}
    for prompt in ("original", "neutral"):
        strict, accepted = [], []
        for i, stages in enumerate(stage_rows):
            stage = stages[prompt]
            receipt = fresh[i] if prompt == "neutral" else prior[i]["qwen", 8][1]
            strict.append(decode(receipt, stage))
            accepted.append(decode(receipt, stage, True))
        selections[prompt] = {"labels": strict, "titles": accepted}
        decoded[prompt] = {
            "strict_correct": sum(
                v == c.gold for v, c in zip(strict, cases, strict=True)
            ),
            "with_titles_correct": sum(
                v == c.gold for v, c in zip(accepted, cases, strict=True)
            ),
            "strict_invalid": strict.count(None),
            "with_titles_invalid": accepted.count(None),
            "paired": paired(cases, strict, accepted),
        }
    fusion = {}
    for policy in ("labels", "titles"):
        outcomes = {}
        for i, c in enumerate(cases):
            top, gap = rank(c, "semantic_pop")
            q = selections["neutral"][policy][i]
            _, lr = prior[i]["llama", 8]
            l = decode(lr, request(shortlist(c), "llama", False), policy == "titles")
            charged = {"llama": lr, "qwen": fresh[i]}
            quorum = routes(Ballots(top[0], gap, l, q), None)["quorum_qwen_first"]
            handoff = (q, ("qwen",)) if q == top[0] else (l, ("qwen", "llama"))
            for name, (v, used) in (("quorum", quorum), ("handoff", handoff)):
                m = outcomes.setdefault(name, Counter())
                m["correct"] += v == c.gold
                m["wrong"] += v is not None and v != c.gold
                m["deferred"] += v is None
                m["llama_calls"] += "llama" in used
                m.update(cost([charged[f] for f in used]))
        fusion[policy] = outcomes
    return {
        "direct_qwen": decoded,
        "fusion_with_original_llama": fusion,
        "direct_llama_correct": sum(
            r["llama", 8][0] == c.gold for r, c in zip(prior, cases, strict=True)
        ),
    }


def evaluate(data, journal):
    cases, prior = data
    stages = []
    for c in cases:
        order = rank(c, "semantic_pop")[0]
        req, mapping = menu_request(c, "qwen", order, 8)
        neutral = planned(packet_for(c), "qwen_neutral")[0]
        if neutral != (variant(req, "neutral"), mapping):
            raise ValueError("resolver and sealed menu differ")
        stages.append({"original": (req, mapping), "neutral": neutral})
    menus = [
        planned(packet_for(c), "qwen_neutral", qwen_label_schema=True)[0] for c in cases
    ]
    expected = {key(s["neutral"][0]) for s in stages} | {key(req) for req, _ in menus}
    if len(expected) != 2 * len(cases) or not journal.done.keys() <= expected:
        raise ValueError("foreign or duplicate title-transfer request")
    for r in journal.done.values():
        validate_cached_reading(r, FAMILIES["qwen"])
    fresh = [journal.ask(s["neutral"][0]) for s in stages]
    schema = [journal.ask(req) for req, _ in menus]
    strict = [decode(r, s["neutral"]) for r, s in zip(fresh, stages, strict=True)]
    titles = [decode(r, s["neutral"], True) for r, s in zip(fresh, stages, strict=True)]
    chosen = [decode(r, menu) for r, menu in zip(schema, menus, strict=True)]
    schema_fusion = audit(cases, stages, schema, prior)["fusion_with_original_llama"][
        "labels"
    ]
    return {
        "cases": len(cases),
        **audit(cases, stages, fresh, prior),
        "schema_control": {
            "fusion_with_original_llama": schema_fusion,
            "correct": sum(v == c.gold for v, c in zip(chosen, cases, strict=True)),
            "invalid": chosen.count(None),
            "usage": cost(schema),
            "generic_json_usage": cost(fresh),
            "vs_strict": paired(cases, strict, chosen),
            "vs_titles": paired(cases, titles, chosen),
        },
        "acquisition": cost(list(journal.done.values())),
    }


def discovery(data, journal):
    cases, rows = data
    stages, fresh = [], []
    expected = set()
    for case in cases:
        for family in FAMILIES:
            req, _ = request(case, family, family == "qwen")
            expected.add(key(variant(req, "neutral")))
        req, labels = request(case, "qwen", True)
        stage = planned(packet_for(case), "qwen_neutral")[0]
        if stage != (variant(req, "neutral"), labels):
            raise ValueError("resolver and discovery menu differ")
        stages.append({"original": (req, labels), "neutral": stage})
        fresh.append(journal.ask(stage[0]))
    if set(journal.done) != expected or len(expected) != len(cases) * len(FAMILIES):
        raise ValueError("unexpected discovery requests")
    prior = [{(f, 8): value for f, value in row.items()} for row in rows]
    return {"cases": len(cases), **audit(cases, stages, fresh, prior)}


def replay_discovery(cache):
    pin = json.loads(
        Path(__file__).with_name("reader-transfer-results.json").read_bytes()
    )["journal_sha256"]
    return checked_run(
        originals(cache),
        cache / "neutral-reader-transfer-v1.jsonl",
        "replay",
        pin,
        evaluate=discovery,
    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    old = replay_discovery(a.cache)
    cases = transfer_cases(a.cache)
    pin = json.loads(
        Path(__file__).with_name("retrieval-width-results.json").read_bytes()
    )["journal_sha256"]
    prior = checked_run(
        cases, a.cache / "retrieval-width-v1.jsonl", "replay", pin, evaluate=prior_reads
    )["rows"]
    out = checked_run(
        (cases, prior),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=[FAMILIES["qwen"]],
    )
    print(json.dumps({"discovery": old, "confirmation": out}, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
