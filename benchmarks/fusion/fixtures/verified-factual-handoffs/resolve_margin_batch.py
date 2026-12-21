"""Spend a bounded number of dense reads on an independent batch of entity choices."""

import argparse
import json
from functools import partial
from pathlib import Path

from choice_margin import (
    allocate,
    annotated_plan,
    observation,
    reading,
    validate_policy,
)
from local_receipts import checked_run, key
from qampari import cost
from resolve_entity import decode
from retrieval_width import validate_cached_reading
from source_maps import unique_object


def prepare(packets, policy, quota):
    if policy is not None:
        validate_policy(policy)
    if (
        not isinstance(packets, list)
        or not packets
        or not all(isinstance(p, dict) for p in packets)
    ):
        raise ValueError("expected a nonempty array of entity packets")
    if quota != "disagreements" and (
        type(quota) is not int or not 0 <= quota <= len(packets)
    ):
        raise ValueError(
            "quota must be disagreements or an integer within the batch size"
        )
    return [(p, annotated_plan(p)) for p in packets]


def select(rows, quota, policy):
    n = (
        sum(r["choice"] != r["preferred"] for r in rows)
        if quota == "disagreements"
        else quota
    )
    return allocate(rows, n, policy)


def run(plans, journal, *, policy, quota):
    first = {key(s[0][0]): s[0] for _, s in plans}
    expected = list(first)
    for k in first.keys() & journal.done.keys():
        observation(first[k], journal.done[k])
    if first.keys() <= journal.done.keys():
        cached = [
            {
                **observation(s[0], journal.done[key(s[0][0])]),
                "preferred": p["preferred"],
            }
            for p, s in plans
        ]
        selected = select(cached, quota, policy)
        last = {key(s[1][0]): s[1] for i, (_, s) in enumerate(plans) if i in selected}
        expected.extend(last)
        for k in last.keys() & journal.done.keys():
            validate_cached_reading(journal.done[k], last[k][0]["model"])
    if list(journal.done) != expected[: len(journal.done)]:
        raise ValueError("cached reads do not match this batch and allocation")
    rows = []
    for p, (stage, _) in plans:
        obs, _ = reading(stage, journal)
        rows.append({**obs, "preferred": p["preferred"]})
    selected = select(rows, quota, policy)
    results = []
    for i, (_, (_, dense)) in enumerate(plans):
        row = rows[i]
        value = decode(journal.ask(dense[0]), dense) if i in selected else row["choice"]
        results.append(
            {"candidate_id": value, "escalated": i in selected, "signal": row["kind"]}
        )
    return {
        **({"allocation": "margin"} if policy is None else {}),
        "results": results,
        "dense_packets": len(selected),
        "usage": cost(list(journal.done.values())),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("packets", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument(
        "--quota", required=True, help="number of dense packets or disagreements"
    )
    allocation = p.add_mutually_exclusive_group()
    allocation.add_argument(
        "--margin-only",
        action="store_true",
        help="prioritize invalid responses and then small label margins without a fitted policy",
    )
    allocation.add_argument(
        "--calibration",
        type=Path,
        default=Path(__file__).with_name("choice-margin-calibration-results.json"),
    )
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    policy = None
    if not a.margin_only:
        policy = json.loads(
            a.calibration.read_bytes(), object_pairs_hook=unique_object
        )["policy"]
        if policy is None:
            raise ValueError("invalid routing policy in calibration file")
    quota = a.quota if a.quota == "disagreements" else int(a.quota)
    plans = prepare(
        json.loads(a.packets.read_bytes(), object_pairs_hook=unique_object),
        policy,
        quota,
    )
    models = {s[0][0]["model"] for _, s in plans}
    if quota != 0:
        models.update(s[1][0]["model"] for _, s in plans)
    result = checked_run(
        plans,
        a.journal,
        a.mode,
        a.expect_sha256,
        models=models,
        evaluate=partial(run, policy=policy, quota=quota),
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
