"""Choose an entity from a caller's candidates using a local large-model reader."""

import argparse
import json
from pathlib import Path

from contextual_entity import choice_request, fallback_to_archive, parse
from qampari import FAMILIES, cost
from retrieval_menu import lexical_width, menu_ids
from shadowlink import norm
from source_maps import unique_object
from synthesize import checked_run, key

STRATEGIES = (
    "lead",
    "lexical_width",
    "cards",
    "same_titles",
    "cross_titles",
    "same_defer",
    "cross_defer",
    "same_ranked",
    "cross_ranked",
    "same_cards",
    "cross_cards",
)


def validate(packet, *, require_preferred=True, full_pool=False):
    for field in ("before", "mention", "after"):
        if not isinstance(packet.get(field), str):
            raise TypeError(f"{field} must be text")
    if not packet["mention"].strip():
        raise ValueError("empty mention")
    candidates = packet.get("candidates")
    if not isinstance(candidates, list) or len(candidates) < 2:
        raise ValueError("supply at least two candidates")
    if not full_pool and len(candidates) > 12:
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
    preferred = packet.get("preferred")
    if (require_preferred or "preferred" in packet) and (
        not isinstance(preferred, str) or preferred not in ids
    ):
        raise ValueError("preferred must identify a supplied candidate")


def make_request(packet, family, *, reverse=False, cards=False):
    options = packet["candidates"][::-1] if reverse else packet["candidates"]
    distinct = {
        (norm(c["title"]), norm(c.get("description", "")) if cards else "")
        for c in options
    }
    if len(distinct) != len(options):
        raise ValueError("candidate choices must be distinguishable in each reading")
    choices = [
        (
            c["id"],
            {"title": c["title"], "description": c.get("description", "")}
            if cards
            else c["title"],
        )
        for c in options
    ]
    req, labels = choice_request(
        family, packet["before"], packet["mention"], packet["after"], choices
    )
    if sum(len(m["content"].encode()) for m in req["messages"]) > 7400:
        raise ValueError("candidate packet exceeds the supported prompt size")
    return req, labels


def planned(packet, strategy):
    if strategy not in STRATEGIES:
        raise ValueError("unknown strategy")
    adaptive = strategy == "lexical_width"
    validate(
        packet,
        require_preferred=not (adaptive or strategy.endswith("_defer")),
        full_pool=adaptive,
    )
    if adaptive or strategy.endswith("_ranked"):
        order = packet.get("ranking")
        candidates = {c["id"]: c for c in packet["candidates"]}
        if (
            not isinstance(order, list)
            or not all(isinstance(x, str) for x in order)
            or len(order) != len(candidates)
            or set(order) != candidates.keys()
            or ("preferred" in packet and order[0] != packet["preferred"])
        ):
            raise ValueError(
                "ranking must list every candidate ID once, preferred first"
            )
        if adaptive:
            winners = packet.get("lexical_winners")
            if (
                not isinstance(winners, list)
                or len(winners) != 2
                or not all(isinstance(v, str) and v in candidates for v in winners)
            ):
                raise ValueError(
                    "lexical_winners must identify both rankers' top candidates"
                )
            ids = menu_ids(candidates, order, lexical_width(order, winners))
            selected = {**packet, "candidates": [candidates[i] for i in ids]}
            return [make_request(selected, "llama")]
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


def needs_confirmation(packet, strategy, first):
    if strategy.endswith("_defer"):
        return first is not None
    return first != packet["preferred"]


def resolve(packet, strategy, stages, ask):
    req, labels = stages[0]
    receipts = [ask(req)]
    first = parse(receipts[0], labels)
    if len(stages) == 1 or not needs_confirmation(packet, strategy, first):
        return first, receipts
    req, labels = stages[1]
    receipts.append(ask(req))
    second = parse(receipts[1], labels)
    if strategy.endswith("_defer"):
        return (first if first == second else None), receipts
    if strategy.endswith("_ranked"):
        return fallback_to_archive(first, second, packet["ranking"]), receipts
    return second or first or packet["preferred"], receipts


def run(data, journal):
    packet, strategy = data
    stages = planned(packet, strategy)
    expected = {key(req) for req, _ in stages}
    if not set(journal.done) <= expected:
        raise ValueError("journal contains requests for another resolver input")
    first_req, labels = stages[0]
    prior = journal.done.get(key(first_req))
    if journal.done and prior is None:
        raise ValueError("journal is missing the first reading")
    if len(journal.done) > 1 and not needs_confirmation(
        packet, strategy, parse(prior, labels)
    ):
        raise ValueError("journal contains an unused escalation")
    chosen, receipts = resolve(packet, strategy, stages, journal.ask)
    if set(journal.done) != {r["key"] for r in receipts}:
        raise ValueError("journal contains an unused escalation")
    result = {"candidate_id": chosen, "strategy": strategy, "usage": cost(receipts)}
    if strategy == "lexical_width":
        result["menu_size"] = len(stages[0][1])
    if strategy.endswith("_defer"):
        result["decision"] = "link" if chosen is not None else "defer"
    return result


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
