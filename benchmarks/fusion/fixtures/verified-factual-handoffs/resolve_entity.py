"""Choose an entity from a caller's candidates using a local large-model reader."""

import argparse
import json
from pathlib import Path

from contextual_entity import INSTRUCTION, parse
from qampari import FAMILIES, cost
from source_maps import unique_object
from synthesize import checked_run, key, payload

STRATEGIES = (
    "lead",
    "cards",
    "same_titles",
    "cross_titles",
    "same_cards",
    "cross_cards",
)


def validate(packet):
    for field in ("before", "mention", "after"):
        if not isinstance(packet.get(field), str):
            raise TypeError(f"{field} must be text")
    if not packet["mention"].strip():
        raise ValueError("empty mention")
    candidates = packet.get("candidates")
    if not isinstance(candidates, list) or not 2 <= len(candidates) <= 12:
        raise ValueError("supply 2–12 candidates")
    ids = set()
    for c in candidates:
        if not isinstance(c, dict) or not all(
            isinstance(c.get(f), str) and c[f].strip() for f in ("id", "title")
        ):
            raise ValueError("each candidate needs an ID and title")
        if c["id"] in ids or not isinstance(c.get("description", ""), str):
            raise ValueError("duplicate ID or invalid description")
        ids.add(c["id"])
    if not isinstance(packet.get("preferred"), str) or packet["preferred"] not in ids:
        raise ValueError("preferred must identify a supplied candidate")


def make_request(packet, family, *, reverse=False, cards=False):
    options = packet["candidates"][::-1] if reverse else packet["candidates"]
    labels = {f"C{i}": c["id"] for i, c in enumerate(options, 1)}
    values = {}
    for label, c in zip(labels, options, strict=True):
        values[label] = (
            {"title": c["title"], "description": c.get("description", "")}
            if cards
            else c["title"]
        )
    req = payload(
        FAMILIES[family],
        INSTRUCTION,
        {
            "before": packet["before"],
            "marked_mention": packet["mention"],
            "after": packet["after"],
            "candidates": values,
        },
        32,
    )
    if sum(len(m["content"].encode()) for m in req["messages"]) > 7400:
        raise ValueError("candidate packet exceeds the supported prompt size")
    req["format"] = "json"
    return req, labels


def planned(packet, strategy):
    validate(packet)
    if strategy not in STRATEGIES:
        raise ValueError("unknown strategy")
    if strategy == "cards":
        return [make_request(packet, "llama", reverse=True, cards=True)]
    first = make_request(packet, "llama")
    if strategy == "lead":
        return [first]
    family, kind = strategy.split("_")
    return [
        first,
        make_request(
            packet,
            "qwen" if family == "cross" else "llama",
            reverse=True,
            cards=kind == "cards",
        ),
    ]


def resolve(preferred, stages, ask):
    req, labels = stages[0]
    receipts = [ask(req)]
    first = parse(receipts[0], labels)
    if len(stages) == 1:
        return first, receipts
    if first == preferred:
        return first, receipts
    req, labels = stages[1]
    receipts.append(ask(req))
    second = parse(receipts[1], labels)
    return second or first or preferred, receipts


def run(data, journal):
    packet, strategy = data
    stages = planned(packet, strategy)
    expected = {key(req) for req, _ in stages}
    if not set(journal.done) <= expected:
        raise ValueError("journal contains requests for another resolver input")
    chosen, receipts = resolve(packet["preferred"], stages, journal.ask)
    if set(journal.done) != {r["key"] for r in receipts}:
        raise ValueError("journal contains an unused escalation")
    return {"candidate_id": chosen, "strategy": strategy, "usage": cost(receipts)}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("packet", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--strategy", choices=STRATEGIES, required=True)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    packet = json.loads(a.packet.read_bytes(), object_pairs_hook=unique_object)
    if not isinstance(packet, dict):
        p.error("packet must be an object")
    models = [FAMILIES["llama"]]
    if a.strategy.startswith("cross_"):
        models.append(FAMILIES["qwen"])
    print(
        json.dumps(
            checked_run(
                (packet, a.strategy),
                a.journal,
                a.mode,
                a.expect_sha256,
                evaluate=run,
                models=models,
            ),
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
