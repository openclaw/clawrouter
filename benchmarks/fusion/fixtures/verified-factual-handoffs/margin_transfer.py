"""Compare frozen dense-read allocations on previously unseen ambiguous names."""

import argparse
import json
from collections import Counter
from pathlib import Path

from choice_margin import allocate, annotated_plan, cell, observation
from lexical_handoff_transfer import plans_for, read_source, report
from local_receipts import DURATIONS, checked_run, key
from margin_trials import cases_for
from margin_trials import evaluate as replay_trials
from plan_shortlist_batch import plan as depth_plan
from qampari import FAMILIES, cost
from resolve_entity import decode
from retrieval_width import paired, validate_cached_reading
from serving_crossover import digest


def widening_rank(packet):
    winners = set(packet["lexical_winners"])
    return next(
        (
            i
            for i, candidate in enumerate(packet["ranking"][8:12], 9)
            if candidate in winners
        ),
        None,
    )


def reserve_slots(ranks, ids, quota):
    eligible = [i for i, r in enumerate(ranks) if r is not None]
    return set(sorted(eligible, key=lambda i: (ranks[i], ids[i], i))[:quota])


def verified_policy(calibration, campaign):
    if digest(calibration) != campaign["context"]["policy_sha256"]:
        raise ValueError("transfer calibration differs from the measured policy")
    return calibration["policy"]


def sources(cache, *, directory=None, trials_report=None):
    directory = cache / "choice-margin-trials-v1" if directory is None else directory
    published = (
        report("choice-margin-trials")
        if trials_report is None
        else json.loads(trials_report.read_bytes())
    )
    trials = replay_trials(cache, directory, "replay", published["measurement_sha256"])
    if digest(trials) != digest(published):
        raise ValueError("published timings differ from the sealed campaign")
    fitted = report("choice-margin-calibration")
    policy = verified_policy(fitted, trials["campaign"])
    cases = cases_for(cache)
    rows, missing, timings = [], {}, []
    seen = set()
    for b, block in enumerate(trials["blocks"], 1):
        measured = {
            arm: read_source(directory / f"{b}-{arm}.jsonl", trial["journal_sha256"])
            for arm, trial in block["arms"].items()
        }
        timings.append(
            {
                arm: {
                    field: sum(r["native_ns"][field] for r in entries.values())
                    for field in DURATIONS
                    if all(field in r.get("native_ns", {}) for r in entries.values())
                }
                for arm, entries in measured.items()
            }
        )
        for c in cases[(b - 1) * 24 : b * 24]:
            plans = plans_for(c)
            packet = plans["qwen_handoff"][0]
            cheap, dense = annotated_plan(packet)
            wide = plans["lexical_width"][1][0]
            q = measured["margin"][key(cheap[0])]
            obs = observation(cheap, q)
            if obs["id"] in seen:
                raise ValueError("duplicate held Qwen request")
            seen.add(obs["id"])
            direct = measured["direct"][key(wide[0])]
            k = key(dense[0])
            first = measured["margin"].get(k)
            second = measured["direct"].get(k)
            original = first or second
            if original is None:
                if len(wide[1]) != 12 or k in missing:
                    raise ValueError("missing dense baseline on an unexpected packet")
                missing[k] = dense[0]
            rows.append(
                {
                    "case": c,
                    "observation": {**obs, "preferred": packet["preferred"]},
                    "ranking": plans["lexical_width"][0]["ranking"][:8],
                    "widening_rank": widening_rank(plans["lexical_width"][0]),
                    "cheap": q,
                    "dense_stage": dense,
                    "original": original,
                    "timed_escalated": first is not None,
                    "direct": direct,
                    "direct_value": decode(direct, wide),
                    "repeated": first is not None and second is not None,
                    "different": first is not None
                    and second is not None
                    and decode(first, dense) != decode(second, dense),
                }
            )
    return rows, missing, trials, policy, timings


def evaluate(data, journal):
    rows, missing, trials, policy, timings = data
    if not journal.done.keys() <= missing.keys():
        raise ValueError("unexpected supplementary reading")
    for k, r in journal.done.items():
        validate_cached_reading(r, missing[k]["model"])
    fresh = {k: journal.ask(q) for k, q in missing.items()}
    return {
        "measurement_sha256": trials["measurement_sha256"],
        "native_ns_by_block": timings,
        "supplementary": cost(list(fresh.values())),
        **score_batches(rows, fresh, policy, timed_blocks=trials["blocks"]),
    }


def score_batches(
    rows, fresh, policy, *, timed_blocks=None, extra_pairs=(), model_usage=False
):
    if (
        not rows
        or len(rows) % 24
        or (timed_blocks is not None and len(timed_blocks) * 24 != len(rows))
    ):
        raise ValueError("expected complete batches of 24")
    answers = {}
    totals = {}
    buckets = {}
    controls = {}
    block_summaries = []
    for offset in range(0, len(rows), 24):
        sub = rows[offset : offset + 24]
        obs = [r["observation"] for r in sub]
        dense = [
            r["original"]
            if r["original"] is not None
            else fresh[key(r["dense_stage"][0])]
            for r in sub
        ]
        heavy = [decode(h, r["dense_stage"]) for h, r in zip(dense, sub, strict=True)]
        gain = [
            int(h == r["case"].gold) - int(o["choice"] == r["case"].gold)
            for h, r, o in zip(heavy, sub, obs, strict=True)
        ]
        by_agreement = {i for i, o in enumerate(obs) if o["choice"] != o["preferred"]}
        selection = {"agreement": by_agreement}
        for label, n in (("matched", len(by_agreement)), ("tight", 6)):
            selection[label + "_fitted"] = allocate(obs, n, policy)
            selection[label + "_margin"] = allocate(obs, n)
            priority = [
                {"id": o["id"], "ranking": r["ranking"], "proposal": o["choice"]}
                for o, r in zip(obs, sub, strict=True)
            ]
            chosen = set(depth_plan(priority, n))
            selection[label + "_depth"] = {
                i for i, o in enumerate(obs) if o["id"] in chosen
            }
            base = sum(
                o["choice"] == r["case"].gold for o, r in zip(obs, sub, strict=True)
            )
            ctrl = controls.setdefault(label, Counter())
            ctrl.update(
                {
                    "dense_packets": n,
                    "uniform_expected_correct": base + n * sum(gain) / len(sub),
                    "oracle_correct": base + sum(sorted(gain, reverse=True)[:n]),
                }
            )
        reserved = reserve_slots(
            [r["widening_rank"] for r in sub], [o["id"] for o in obs], 6
        )
        remaining = [i for i in range(len(obs)) if i not in reserved]
        chosen = allocate([obs[i] for i in remaining], 6 - len(reserved), policy)
        residual = {remaining[j] for j in chosen}
        correct = Counter()
        for i, (o, r) in enumerate(zip(obs, sub, strict=True)):
            cheap = r["cheap"]
            gold = r["case"].gold
            alternatives = {
                "qwen": (o["choice"], [cheap]),
                "dense_eight": (heavy[i], [dense[i]]),
                "lexical_width": (r["direct_value"], [r["direct"]]),
            }
            for name, selected in selection.items():
                alternatives[name] = (
                    (heavy[i], [cheap, dense[i]])
                    if i in selected
                    else (o["choice"], [cheap])
                )
            if i in reserved:
                alternatives["reserve_narrow"] = (heavy[i], [dense[i]])
                alternatives["reserve_wide"] = (r["direct_value"], [r["direct"]])
            else:
                residual_read = (
                    (heavy[i], [cheap, dense[i]])
                    if i in residual
                    else (o["choice"], [cheap])
                )
                alternatives["reserve_narrow"] = residual_read
                alternatives["reserve_wide"] = residual_read
            for name, (value, charged) in alternatives.items():
                answers.setdefault(name, []).append(value)
                m = totals.setdefault(name, Counter())
                m["correct"] += value == gold
                m["wrong"] += value is not None and value != gold
                m["invalid"] += value is None
                m["dense_packets"] += sum(
                    rec["model"] == FAMILIES["llama"] for rec in charged
                )
                if model_usage:
                    for entry in charged:
                        family = (
                            "llama" if entry["model"] == FAMILIES["llama"] else "qwen"
                        )
                        for field in ("prompt_tokens", "output_tokens"):
                            m[family + "_" + field] += entry[field]
                m.update(cost(charged))
                correct[name] += value == gold
            group = (
                ("agree" if o["choice"] == o["preferred"] else "disagree")
                + "_"
                + cell(o, policy["median_margin"])
            )
            buckets.setdefault(group, Counter()).update(
                {
                    "cases": 1,
                    "qwen_correct": o["choice"] == gold,
                    "dense_rescues": gain[i] == 1,
                    "dense_harms": gain[i] == -1,
                }
            )
        if timed_blocks is not None:
            timed = timed_blocks[offset // 24]["arms"]
            if (
                selection["matched_fitted"]
                != {i for i, r in enumerate(sub) if r["timed_escalated"]}
                or correct["matched_fitted"] != timed["margin"]["correct"]
                or correct["lexical_width"] != timed["direct"]["correct"]
                or len(selection["matched_fitted"]) != timed["margin"]["dense_packets"]
            ):
                raise ValueError("counterfactual scoring differs from timed caller")
        block_summaries.append(
            {
                "matched_quota": len(by_agreement),
                "reserved": len(reserved),
                "correct": correct,
            }
        )
    cases = [r["case"] for r in rows]
    comparisons = {}
    for arm, base in (
        ("matched_fitted", "agreement"),
        ("matched_margin", "agreement"),
        ("matched_depth", "agreement"),
        ("tight_fitted", "tight_depth"),
        ("tight_margin", "tight_depth"),
        ("tight_fitted", "tight_margin"),
        ("matched_fitted", "lexical_width"),
        ("tight_fitted", "lexical_width"),
        ("reserve_wide", "reserve_narrow"),
        ("reserve_wide", "tight_fitted"),
        ("reserve_wide", "tight_depth"),
        ("reserve_wide", "lexical_width"),
        *extra_pairs,
    ):
        comparisons[arm + "_vs_" + base] = paired(cases, answers[base], answers[arm])
    return {
        "cases": len(cases),
        "names": len({c.name for c in cases}),
        "repeated_dense": sum(r["repeated"] for r in rows),
        "repeat_disagreements": sum(r["different"] for r in rows),
        "both_narrow_incorrect": sum(
            c.gold not in (a, b)
            for c, a, b in zip(
                cases, answers["qwen"], answers["dense_eight"], strict=True
            )
        ),
        "signals": Counter(r["observation"]["kind"] for r in rows),
        "saturated_chosen": sum(
            r["observation"].get("chosen_logprob") == 0 for r in rows
        ),
        "cells": buckets,
        "routes": totals,
        "quota_controls": controls,
        "blocks": block_summaries,
        "paired": comparisons,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "replay"))
    parser.add_argument("cache", type=Path)
    parser.add_argument("journal", type=Path)
    parser.add_argument("--expect-sha256")
    parser.add_argument(
        "--trials-directory",
        type=Path,
        help="directory containing the eight timed journals",
    )
    parser.add_argument(
        "--trials-report",
        type=Path,
        help="timing report for an independently acquired campaign",
    )
    args = parser.parse_args()
    print(
        json.dumps(
            checked_run(
                sources(
                    args.cache,
                    directory=args.trials_directory,
                    trials_report=args.trials_report,
                ),
                args.journal,
                args.mode,
                args.expect_sha256,
                evaluate=evaluate,
                models=[FAMILIES["llama"]],
            ),
            indent=2,
            sort_keys=True,
        )
    )
