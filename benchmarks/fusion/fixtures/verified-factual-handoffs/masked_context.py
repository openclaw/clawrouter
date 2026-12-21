"""Compare separate context and identity views of source-grounded entity menus."""

import argparse
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import partial
from pathlib import Path

from category_blank_qwen import sources as category_sources
from category_evidence import SNAPSHOT, card_packet, menu, words
from category_handoff import bind_overlay
from contextual_entity import choice_request
from entity_cards_trial import packet as description_packet
from entity_cards_trial import sources as description_sources
from lexical_handoff_transfer import read_source, report
from local_receipts import checked_run, key
from qampari import FAMILIES, cost
from resolve_entity import decode, make_request
from retrieval_width import paired, validate_cached_reading
from serving_crossover import digest
from shadowlink import Case, norm

HIDDEN = "[?]"


def context_view(packet):
    surfaces = {packet["mention"], *(c["title"] for c in packet["candidates"])}
    alternatives = [
        r"\s+".join(re.escape(w) for w in surface.split())
        for surface in sorted(surfaces, key=lambda s: (-len(s), s))
    ]
    mask = re.compile(
        r"(?<!\w)(?:" + "|".join(alternatives) + r")(?!\w)", re.IGNORECASE
    )

    def redact(text):
        return mask.sub(lambda _: HIDDEN, text)

    return {
        "before": redact(packet["before"]),
        "mention": HIDDEN,
        "after": redact(packet["after"]),
        "candidates": [
            {
                "id": v["id"],
                "title": HIDDEN,
                "description": redact(v.get("description", "")),
            }
            for v in packet["candidates"]
        ],
    }


def evidence_winner(view):
    context = words(view["before"] + " " + view["after"])
    matches = {v["id"]: words(v["description"]) & context for v in view["candidates"]}
    frequencies = Counter(w for hits in matches.values() for w in hits)
    scores = {u: sum(frequencies[w] == 1 for w in hits) for u, hits in matches.items()}
    best = max(scores.values())
    winners = [u for u, s in scores.items() if s == best]
    return winners[0] if best and len(winners) == 1 else None


@dataclass
class Row:
    panel: str
    case: Case
    stages: dict
    winner: str | None
    ambiguous: set


def build_row(panel, case, packet):
    view = context_view(packet)
    descriptions = {
        v["id"]: " ".join(v["description"].casefold().split())
        for v in view["candidates"]
    }
    frequency = Counter(descriptions.values())
    ambiguous = {u for u, s in descriptions.items() if frequency[s] > 1}
    stages = {}
    for family in ("llama", "qwen"):
        named = make_request(packet, family, reverse=True, cards=True)
        choices = [
            (v["id"], {"title": HIDDEN, "description": v["description"]})
            for v in reversed(view["candidates"])
        ]
        hidden = choice_request(family, view["before"], HIDDEN, view["after"], choices)
        if named[1] != hidden[1]:
            raise ValueError("name masking changed the menu")
        stages["named_" + family] = named
        stages["masked_" + family] = hidden
    return Row(panel, case, stages, evidence_winner(view), ambiguous)


def sources(cache):
    pins = {
        name: report(name)["journal_sha256"]
        for name in (
            "category-handoff",
            "category-handoff-no-stubs",
            "entity-card",
            "entity-blank-card",
        )
    }
    (cat_rows, _), prior = category_sources(
        cache,
        cache / "category-handoff-v1.jsonl",
        cache / "category-handoff-no-stubs-v1.jsonl",
        [pins["category-handoff"], pins["category-handoff-no-stubs"]],
    )
    pages = json.loads(SNAPSHOT.read_bytes())
    rows = [
        build_row("categories", c, card_packet(menu(c), pages, omit_stubs=True))
        for c, _, _, _ in cat_rows
    ]
    pairs, cards = description_sources(cache)
    other = [
        build_row("descriptions", c, description_packet(c, cards))
        for pair in pairs
        for c in pair
    ]
    for extract in (
        lambda c: {c.name},
        lambda c: set(c.options),
        lambda c: {norm(c.before + c.mention + c.after)},
    ):
        if set().union(*(extract(r.case) for r in rows)) & set().union(
            *(extract(r.case) for r in other)
        ):
            raise ValueError("overlapping source panels")
    for name, path in (
        ("entity-card", "entity-cards-v1"),
        ("entity-blank-card", "empty-entity-cards-v1"),
    ):
        additional = read_source(cache / (path + ".jsonl"), pins[name])
        if prior.keys() & additional.keys():
            raise ValueError("duplicate records in prior journals")
        prior.update(additional)
    if any(
        key(row.stages["named_llama"][0]) not in prior for row in rows + other
    ) or any(key(row.stages["named_qwen"][0]) not in prior for row in rows):
        raise ValueError("missing known named-reader source")
    return rows + other, prior, pins


GATES = {
    "masked_mixed": "masked_qwen",
    "named_mixed": "named_qwen",
    "masked_same": "masked_llama",
}


def score(rows, records):
    routes = defaultdict(Counter)
    choices = defaultdict(list)
    by_kind = defaultdict(Counter)
    counts = Counter()
    for row in rows:
        values = {}
        for arm, stage in row.stages.items():
            receipt = records[key(stage[0])]
            value = decode(receipt, stage)
            if arm.startswith("masked_") and value in row.ambiguous:
                counts[arm + "_ambiguous_choices"] += 1
                value = None
            values[arm] = (value, [receipt])
        anchor, heavy = values["named_llama"]
        expected = row.winner
        counts["positive_unique_evidence"] += expected is not None
        counts["cases"] += 1
        counts["gold_available"] += (
            row.case.gold in row.stages["named_llama"][1].values()
        )
        counts["menus_with_indistinguishable_options"] += bool(row.ambiguous)
        values["evidence_only_gate"] = (
            (expected, []) if expected is not None else (anchor, heavy)
        )
        for arm, worker in GATES.items():
            if expected is None:
                values[arm] = (anchor, heavy)
            else:
                answer, first = values[worker]
                if answer == expected:
                    values[arm] = (answer, first)
                    counts[arm + "_accepted"] += 1
                else:
                    values[arm] = (anchor, first + heavy)
        for arm, (answer, reads) in values.items():
            choices[arm].append(answer)
            by_kind[row.case.kind][arm] += answer == row.case.gold
            routes[arm].update(cost(reads))
            routes[arm].update(
                correct=answer == row.case.gold,
                invalid=answer is None,
                dense_reads=sum(r["model"] == FAMILIES["llama"] for r in reads),
            )
        named = {values[arm][0] for arm in ("named_llama", "named_qwen")}
        masked = {values[arm][0] for arm in ("masked_llama", "masked_qwen")}
        counts["both_named_missed"] += row.case.gold not in named
        counts["masked_only_recovery"] += (
            row.case.gold not in named and row.case.gold in masked
        )
        counts["all_four_missed"] += row.case.gold not in named | masked
    cases = [r.case for r in rows]
    comparisons = [
        ("masked_mixed", k)
        for k in (
            "named_llama",
            "named_qwen",
            "masked_qwen",
            "masked_llama",
            "named_mixed",
            "masked_same",
            "evidence_only_gate",
        )
    ]
    comparisons += [("masked_" + f, "named_" + f) for f in ("qwen", "llama")]
    return {
        "counts": counts,
        "routes": routes,
        "correct_by_kind": by_kind,
        "paired": {
            a + "_vs_" + b: paired(cases, choices[b], choices[a])
            for a, b in comparisons
        },
    }


def evaluate(data, journal, *, binding):
    rows, prior, pins = data
    bind_overlay(journal, digest(pins), binding)
    requests = {key(req): req for r in rows for req, _ in r.stages.values()}
    missing = requests.keys() - prior.keys()
    if not journal.done.keys() <= missing:
        raise ValueError("foreign or duplicate masked-context reading")
    records = {k: prior[k] for k in requests.keys() & prior.keys()}
    for k, r in (records | journal.done).items():
        validate_cached_reading(r, requests[k]["model"])
    for k in sorted(missing, key=lambda k: (requests[k]["model"], k)):
        records[k] = journal.ask(requests[k])
    return {
        "source_journals": pins,
        "reused_requests": len(requests) - len(missing),
        "acquisition": cost(list(journal.done.values())),
        "panels": {
            p: score([r for r in rows if r.panel == p], records)
            for p in sorted({r.panel for r in rows})
        },
        "pooled": score(rows, records),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    print(
        json.dumps(
            checked_run(
                sources(a.cache),
                a.journal,
                a.mode,
                a.expect_sha256,
                evaluate=partial(
                    evaluate,
                    binding=a.journal.with_name(a.journal.name + ".sources.sha256"),
                ),
                models=FAMILIES.values(),
            ),
            sort_keys=True,
            indent=2,
        )
    )
