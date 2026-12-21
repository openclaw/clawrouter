"""Replay a confidence-triggered 405B handoff on the native reader cohort."""

import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

from local_labels import (
    LABELS,
    NAMES,
    cases,
    discordant_p,
    key,
    observed,
    packed_observations,
    read_observations,
    requests_for,
    stage,
)

HERE = Path(__file__).resolve().parent
DENSE = HERE.parent / "helm-large-model-votes" / "dense-peer"
sys.path.append(str(DENSE))
from panel import project, read_lines

PRIMARY = "gated_405b"
ACCEPT_PROBABILITY = 0.90
FAMILIES = {
    "small": "8b",
    "medium": "70b",
    "llama": "405b",
    "gpt": "gpt",
    "claude": "claude",
}


def signature(subject, question, options, normalize=False):
    strings = (question, *options)
    return (
        subject,
        *((" ".join(s.split()) for s in strings) if normalize else strings),
    )


def align(cohort, archive):
    exact, loose = defaultdict(list), defaultdict(list)
    for row in archive:
        fields = (row["subject"], row["question"], row["options"])
        exact[signature(*fields)].append(row)
        loose[signature(*fields, normalize=True)].append(row)

    native_keys = Counter(
        signature(c.subject, c.question, c.choices, normalize=True) for c in cohort
    )
    pairs, counts = [], Counter()
    for case in cohort:
        fields = (case.subject, case.question, case.choices)
        matches = exact.get(signature(*fields))
        kind = "exact"
        if not matches:
            lookup = signature(*fields, normalize=True)
            if native_keys[lookup] > 1:
                counts["ambiguous_menu"] += 1
                continue
            matches = loose.get(lookup, [])
            kind = "whitespace"
        if not matches:
            counts["unmatched"] += 1
            continue
        # Whitespace alone cannot choose between two distinct source menus.
        if (
            len({signature(r["subject"], r["question"], r["options"]) for r in matches})
            != 1
        ):
            counts["ambiguous_menu"] += 1
            continue
        first = matches[0]
        if any(
            r["gold"] != first["gold"] or r["answers"] != first["answers"]
            for r in matches
        ):
            counts["conflicting_duplicates"] += 1
            continue
        if first["gold"] != [LABELS[case.gold]]:
            counts["reference_mismatch"] += 1
            continue
        counts[kind] += 1
        if len(matches) > 1:
            counts["matched_duplicate_items"] += 1
        peers = {
            FAMILIES[m]: (LABELS.index(a) if a is not None else None)
            for m, a in first["answers"].items()
        }
        pairs.append((case, peers))
    return pairs, counts


def reading(rows, case, family, reverse):
    request, order = stage(case, family, reverse)
    return observed(rows[key(request)], order)


def gate(anchor, support):
    return anchor is None or support is None or support[anchor] < ACCEPT_PROBABILITY


def summarize(pairs, rows):
    correct, reads, fallback, event = Counter(), Counter(), Counter(), Counter()
    differences = defaultdict(Counter)
    for case, historical in pairs:
        anchor, support = reading(rows, case, "qwen", case.primary)
        native_llama, _ = reading(rows, case, "llama", 1 - case.primary)
        primary_llama, _ = reading(rows, case, "llama", case.primary)
        other_qwen, _ = reading(rows, case, "qwen", 1 - case.primary)
        peers = dict(historical, native_llama_other=native_llama)
        ask = gate(anchor, support)
        event["escalations"] += ask
        event["gated_anchor_misses"] += ask and anchor != case.gold
        event["missed_anchor_errors"] += not ask and anchor != case.gold
        event["anchor_and_405b_wrong"] += case.gold not in (anchor, historical["405b"])
        event["anchor_wrong_405b_right"] += (
            anchor != case.gold and historical["405b"] == case.gold
        )
        event["anchor_right_405b_wrong"] += (
            anchor == case.gold and historical["405b"] != case.gold
        )
        values = {
            "qwen": anchor,
            "native_llama_primary": primary_llama,
            "other_qwen": other_qwen,
            **peers,
        }
        for name in values:
            reads[name] += 1
        for name, peer in peers.items():
            arm = "gated_" + name
            values[arm] = peer if ask and peer is not None else anchor
            reads[arm] += 1 + int(ask)
            fallback[arm] += ask and peer is None
        primary_hit = values[PRIMARY] == case.gold
        for arm, choice in values.items():
            hit = choice == case.gold
            correct[arm] += hit
            if arm != PRIMARY:
                differences[arm].update(
                    rescued=primary_hit and not hit, spoiled=hit and not primary_hit
                )
    for record in differences.values():
        record["exact_p"] = discordant_p(record["rescued"], record["spoiled"])
    return {
        "items": len(pairs),
        "correct": correct,
        "logical_reads": reads,
        "invalid_peer_fallback": fallback,
        "paired_405b_gate_vs": differences,
        **event,
    }


def verify_observations(rows, expected):
    checksum = hashlib.sha256(packed_observations(rows)).hexdigest()
    if checksum != expected:
        raise ValueError("native observations differ from the frozen study")
    return checksum


def study(gold, helm, observations):
    cohort = cases(gold)
    rows = read_observations(observations, requests_for(cohort))
    checksum = verify_observations(
        rows,
        json.loads((HERE / "local-labels-results.json").read_bytes())[
            "observations_sha256"
        ],
    )
    archive, parity = project(helm, read_lines(DENSE / "sources.jsonl"))
    if parity["same_five_requests"] != len(archive):
        raise ValueError("historical controls did not receive matched requests")
    pairs, matches = align(cohort, archive)
    return {
        "cohort": len(cohort),
        "anchor_accept_probability": ACCEPT_PROBABILITY,
        "join": matches,
        "matched_historical_requests": parity,
        "observations_sha256": checksum,
        "overall": summarize(pairs, rows),
        "subjects": {
            s: summarize([p for p in pairs if p[0].subject == s], rows) for s in NAMES
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gold", type=Path)
    parser.add_argument("helm", type=Path)
    parser.add_argument(
        "observations",
        type=Path,
        nargs="?",
        default=HERE / "local-labels-observations.jsonl",
    )
    args = parser.parse_args()
    print(
        json.dumps(
            study(args.gold, args.helm, args.observations), sort_keys=True, indent=2
        )
    )
