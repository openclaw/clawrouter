"""Choose an entity from a caller's candidates using a local large-model reader."""

import argparse
import json
from functools import partial
from pathlib import Path

from contextual_entity import choice_request, fallback_to_archive, parse, variant
from local_receipts import validate_receipt
from qampari import cost
from retrieval_menu import lexical_width, menu_ids
from shadowlink import norm
from shortlist_confirmation import quorum
from source_maps import unique_object
from synthesize import checked_run, key

QWEN_SINGLE = ("qwen_neutral", "qwen_cards")
QWEN_FIRST = (*QWEN_SINGLE, "qwen_quorum", "qwen_handoff")

STRATEGIES = (
    "lead",
    *QWEN_FIRST,
    "lexical_width",
    "lexical_handoff",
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


def make_request(packet, family, *, reverse=False, cards=False, neutral=False):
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
    if neutral:
        req = variant(req, "neutral")
    if sum(len(m["content"].encode()) for m in req["messages"]) > 7400:
        raise ValueError("candidate packet exceeds the supported prompt size")
    return req, labels


def constrained(stage):
    req, labels = stage
    schema = {
        "type": "object",
        "properties": {"choice": {"type": "string", "enum": list(labels)}},
        "required": ["choice"],
        "additionalProperties": False,
    }
    return {**req, "format": schema}, labels


def planned(packet, strategy, *, qwen_label_schema=False):
    if strategy not in STRATEGIES:
        raise ValueError("unknown strategy")
    if qwen_label_schema and strategy not in QWEN_FIRST:
        raise ValueError("Qwen label schema requires a Qwen-first strategy")
    adaptive = strategy in ("lexical_width", "lexical_handoff")
    validate(
        packet,
        require_preferred=not (
            adaptive or strategy in QWEN_SINGLE or strategy.endswith("_defer")
        ),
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
            width = lexical_width(order, winners)
            ids = menu_ids(candidates, order, width)
            selected = {**packet, "candidates": [candidates[i] for i in ids]}
            if strategy == "lexical_width" or width == 12:
                return [make_request(selected, "llama")]
            return planned({**selected, "preferred": order[0]}, "qwen_handoff")
    if strategy in QWEN_FIRST:
        cards = strategy == "qwen_cards"
        qwen = make_request(
            packet, "qwen", reverse=True, cards=cards, neutral=not cards
        )
        if qwen_label_schema:
            qwen = constrained(qwen)
        return (
            [qwen] if strategy in QWEN_SINGLE else [qwen, make_request(packet, "llama")]
        )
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
    if strategy == "lexical_handoff":
        return first != packet["ranking"][0]
    return first != packet["preferred"]


def decode(receipt, stage, accept_exact_title=False):
    req, labels = stage
    candidates = (
        json.loads(req["messages"][1]["content"])["candidates"]
        if accept_exact_title
        else None
    )
    return parse(receipt, labels, candidates=candidates)


def resolve(packet, strategy, stages, ask, *, accept_exact_title=False):
    receipts = [ask(stages[0][0])]
    first = decode(receipts[0], stages[0], accept_exact_title)
    if len(stages) == 1 or not needs_confirmation(packet, strategy, first):
        return first, receipts
    receipts.append(ask(stages[1][0]))
    second = decode(receipts[1], stages[1], accept_exact_title)
    if strategy in ("qwen_handoff", "lexical_handoff"):
        return second, receipts
    if strategy == "qwen_quorum":
        return quorum(packet["preferred"], first, second), receipts
    if strategy.endswith("_defer"):
        return (first if first == second else None), receipts
    if strategy.endswith("_ranked"):
        return fallback_to_archive(first, second, packet["ranking"]), receipts
    return second or first or packet["preferred"], receipts


def run(data, journal, *, accept_exact_title=False, qwen_label_schema=False):
    packet, strategy = data
    stages = planned(packet, strategy, qwen_label_schema=qwen_label_schema)
    expected = {key(req) for req, _ in stages}
    if not set(journal.done) <= expected:
        raise ValueError("journal contains requests for another resolver input")
    prior = journal.done.get(key(stages[0][0]))
    if journal.done and prior is None:
        raise ValueError("journal is missing the first reading")
    if len(journal.done) > 1 and not needs_confirmation(
        packet, strategy, decode(prior, stages[0], accept_exact_title)
    ):
        raise ValueError("journal contains an unused escalation")
    result, receipts = resolve_result(
        packet, strategy, stages, journal.ask, accept_exact_title, qwen_label_schema
    )
    if set(journal.done) != {r["key"] for r in receipts}:
        raise ValueError("journal contains an unused escalation")
    return result


def resolve_result(
    packet, strategy, stages, ask, accept_exact_title, qwen_label_schema
):
    chosen, receipts = resolve(
        packet, strategy, stages, ask, accept_exact_title=accept_exact_title
    )
    result = {"candidate_id": chosen, "strategy": strategy, "usage": cost(receipts)}
    if qwen_label_schema:
        result["qwen_label_schema"] = True
    if accept_exact_title:
        result["accept_exact_title"] = True
    if strategy in ("lexical_width", "lexical_handoff"):
        result["menu_size"] = len(stages[0][1])
    if strategy == "qwen_quorum" or strategy.endswith("_defer"):
        result["decision"] = "link" if chosen is not None else "defer"
    return result, receipts


def prepare_batch(packets, strategy, qwen_label_schema):
    if (
        not isinstance(packets, list)
        or not packets
        or not all(isinstance(p, dict) for p in packets)
    ):
        raise ValueError("a batch must be a nonempty array of packet objects")
    return [
        (p, planned(p, strategy, qwen_label_schema=qwen_label_schema)) for p in packets
    ]


def cached_order(plans, journal, strategy, order, accept_exact_title):
    if order == "grouped":
        for _, stages in plans:
            yield key(stages[0][0])
    for packet, stages in plans:
        first = key(stages[0][0])
        yield first
        receipt = journal.done.get(first)
        if (
            len(stages) > 1
            and receipt is not None
            and needs_confirmation(
                packet, strategy, decode(receipt, stages[0], accept_exact_title)
            )
        ):
            yield key(stages[1][0])


def run_batch(
    plans,
    journal,
    *,
    strategy,
    order,
    accept_exact_title=False,
    qwen_label_schema=False,
):
    if order not in ("packet", "grouped"):
        raise ValueError("unknown batch order")
    if journal.done:
        models = {key(req): req["model"] for _, stages in plans for req, _ in stages}
        for k, r in journal.done.items():
            if (
                k not in models
                or models[k] != r.get("model")
                or "elapsed_ns" not in r
                or "stop" not in r
            ):
                raise ValueError("foreign or malformed batch receipt")
            validate_receipt(r)
        sequence = dict.fromkeys(
            cached_order(plans, journal, strategy, order, accept_exact_title)
        )
        if list(journal.done) != list(sequence)[: len(journal.done)]:
            raise ValueError(
                "cached reading order differs from the requested batch order"
            )

    if order == "grouped":
        for _, stages in plans:
            journal.ask(stages[0][0])
    results = []
    used = set()
    for packet, stages in plans:
        result, receipts = resolve_result(
            packet, strategy, stages, journal.ask, accept_exact_title, qwen_label_schema
        )
        results.append(result)
        used.update(r["key"] for r in receipts)
    if journal.done.keys() != used:
        raise ValueError("unused batch receipt")
    return {
        "results": results,
        "batch_order": order,
        "usage": cost(list(journal.done.values())),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("packet", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--strategy", choices=STRATEGIES, required=True)
    p.add_argument(
        "--accept-exact-title",
        action="store_true",
        help="also accept an exact, unambiguous displayed candidate title",
    )
    p.add_argument(
        "--qwen-label-schema",
        action="store_true",
        help="constrain the first Qwen reading to the displayed labels",
    )
    p.add_argument(
        "--batch-order",
        choices=("packet", "grouped"),
        help="read a JSON array in packet order or group first-stage calls",
    )
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    packet = json.loads(a.packet.read_bytes(), object_pairs_hook=unique_object)
    options = {
        "accept_exact_title": a.accept_exact_title,
        "qwen_label_schema": a.qwen_label_schema,
    }
    if a.batch_order:
        data = prepare_batch(packet, a.strategy, a.qwen_label_schema)
        models = {req["model"] for _, stages in data for req, _ in stages}
        evaluator = partial(
            run_batch, strategy=a.strategy, order=a.batch_order, **options
        )
    else:
        if not isinstance(packet, dict):
            p.error("packet must be an object")
        data = (packet, a.strategy)
        models = {
            req["model"]
            for req, _ in planned(
                packet, a.strategy, qwen_label_schema=a.qwen_label_schema
            )
        }
        evaluator = partial(run, **options)
    print(
        json.dumps(
            checked_run(
                data,
                a.journal,
                a.mode,
                a.expect_sha256,
                evaluate=evaluator,
                models=models,
            ),
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
