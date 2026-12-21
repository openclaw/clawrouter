"""Repeat the fixed dense-read allocation on two disjoint earlier entity cohorts."""

import argparse
import json
from collections import Counter
from pathlib import Path

from choice_margin import annotated_plan, observation, reading
from lexical_handoff_transfer import input_panels, plans_for, read_source, report
from local_receipts import checked_run, key
from margin_transfer import score_batches, sources, widening_rank
from qampari import FAMILIES, cost
from resolve_entity import decode
from retrieval_width import validate_cached_reading
from shadowlink import norm


def unique_panels(panels):
    ids = set()
    passages = set()
    for cases in panels:
        counts = Counter(c.name for c in cases)
        names = set(counts)
        texts = {norm(c.before + c.mention + c.after) for c in cases}
        if (
            set(counts.values()) != {2}
            or ids & names
            or len(texts) != len(cases)
            or passages & texts
        ):
            raise ValueError("partial or overlapping name groups")
        ids.update(names)
        passages.update(texts)


def prepare(cache):
    cohorts = input_panels(cache)
    held, missing, trials, policy, _ = sources(cache)
    narrow_extra = read_source(
        cache / "choice-margin-supplement-v1.jsonl",
        report("choice-margin-transfer")["journal_sha256"],
    )
    if missing.keys() != narrow_extra.keys():
        raise ValueError("held supplementary inventory differs")
    for k, r in narrow_extra.items():
        validate_cached_reading(r, missing[k]["model"])
    wide_extra = read_source(
        cache / "lexical-handoff-transfer-v1.jsonl",
        report("lexical-handoff-transfer")["journal_sha256"],
    )
    if (
        trials["measurement_sha256"]
        != report("choice-margin-transfer")["measurement_sha256"]
    ):
        raise ValueError("incorrect held measurements")
    names = ("confirmation_critique", "confirmation_serving")
    unique_panels(
        [
            cohorts["development"][0],
            [r["case"] for r in held],
            *(cohorts[n][0] for n in names),
        ]
    )
    calibration_ids = {
        key(annotated_plan(plans_for(c)["qwen_handoff"][0])[0][0])
        for c in cohorts["development"][0]
    }
    seen = calibration_ids | {r["observation"]["id"] for r in held}
    expected = {}
    groups = {}
    for name in names:
        cases, prior = cohorts[name]
        groups[name] = []
        for c in cases:
            plans = plans_for(c)
            packet = plans["qwen_handoff"][0]
            full = plans["lexical_width"][0]
            stage, dense = annotated_plan(packet)
            original = plans["qwen_handoff"][1][0]
            wide = plans["lexical_width"][1][0]
            k = key(stage[0])
            if k in seen or k in expected:
                raise ValueError("repeated margin observation")
            expected[k] = stage
            anchor = prior[key(dense[0])]
            plain = prior[key(original[0])]
            kw = key(wide[0])
            direct = prior[kw] if kw in prior else wide_extra[kw]
            for s, r in ((original, plain), (dense, anchor), (wide, direct)):
                validate_cached_reading(r, s[0]["model"])
            groups[name].append(
                {
                    "case": c,
                    "stage": stage,
                    "preferred": packet["preferred"],
                    "ordinary": decode(plain, original),
                    "dense_stage": dense,
                    "original": anchor,
                    "direct": direct,
                    "direct_value": decode(direct, wide),
                    "ranking": full["ranking"][:8],
                    "widening_rank": widening_rank(full),
                    "repeated": False,
                    "different": False,
                }
            )
    if len(expected) != 96 or len(held) != 96:
        raise ValueError("incorrect qualification denominator")
    return groups, expected, held, narrow_extra, policy


def summary(rows, extra, policy):
    additional = (
        ("tight_margin", "agreement"),
        ("tight_fitted", "agreement"),
        ("tight_margin", "lexical_width"),
    )
    scores = score_batches(
        rows, extra, policy, extra_pairs=additional, model_usage=True
    )
    misses = dict.fromkeys(("correct_alternate", "available_unselected", "absent"), 0)
    for row in rows:
        gold = row["case"].gold
        if row["direct_value"] == gold:
            continue
        dense = row["dense_stage"]
        receipt = row["original"] or extra[key(dense[0])]
        stage = plans_for(row["case"])["lexical_width"][1][0]
        if key(stage[0]) != row["direct"]["key"]:
            raise ValueError("adaptive reader menu differs from archived request")
        if gold in (row["observation"]["choice"], decode(receipt, dense)):
            misses["correct_alternate"] += 1
        elif gold in stage[1].values():
            misses["available_unselected"] += 1
        else:
            misses["absent"] += 1
    arms = (
        "qwen",
        "dense_eight",
        "lexical_width",
        "agreement",
        "matched_margin",
        "tight_margin",
        "tight_fitted",
        "tight_depth",
        "reserve_narrow",
        "reserve_wide",
    )
    return {
        "cases": scores["cases"],
        "direct_misses": misses,
        "names": scores["names"],
        "signals": scores["signals"],
        "tight_control": scores["quota_controls"]["tight"],
        "routes": {
            name: {
                field: scores["routes"][name][field]
                for field in (
                    "correct",
                    "wrong",
                    "invalid",
                    "calls",
                    "dense_packets",
                    "tokens",
                )
            }
            for name in arms
        },
        "usage_by_reader": {
            arm: {
                family: {
                    k: scores["routes"][arm][family + "_" + k]
                    for k in ("prompt_tokens", "output_tokens")
                }
                for family in FAMILIES
            }
            for arm in ("tight_margin", "tight_fitted", "agreement", "lexical_width")
        },
        "paired": {
            name: {
                field: result[field]
                for field in (
                    "gained_correct",
                    "lost_correct",
                    "names_won",
                    "names_lost",
                    "name_sign_p",
                    "case_exact_p",
                )
            }
            for name, result in scores["paired"].items()
        },
    }


def evaluate(data, journal):
    groups, expected, held, extra, policy = data
    if not journal.done.keys() <= expected.keys():
        raise ValueError("foreign replication request")
    for k, r in journal.done.items():
        observation(expected[k], r)
    all_rows = []
    reports = {}
    changes = Counter()
    for name, rows in groups.items():
        filled = []
        for r in rows:
            obs, receipt = reading(r["stage"], journal)
            changes[name] += obs["choice"] != r["ordinary"]
            filled.append(
                {
                    **r,
                    "cheap": receipt,
                    "observation": {**obs, "preferred": r["preferred"]},
                }
            )
        reports[name] = summary(filled, {}, policy)
        all_rows.extend(filled)
    replication = summary(all_rows, {}, policy)
    combined = summary(held + all_rows, extra, policy)
    return {
        "panels": reports,
        "replication": replication,
        "all_post_fit": combined,
        "different_from_ordinary": changes,
        "acquisition": cost(list(journal.done.values())),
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
                prepare(a.cache),
                a.journal,
                a.mode,
                a.expect_sha256,
                evaluate=evaluate,
                models=[FAMILIES["qwen"]],
            ),
            sort_keys=True,
            indent=2,
        )
    )
