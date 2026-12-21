"""Allocate a fixed number of heavy reads using paired development outcomes."""

import argparse
import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from math import comb
from pathlib import Path

from contextual_entity import parse, rank, request
from plan_shortlist_batch import proposal_rank, select_indices
from qampari import FAMILIES, cost, hashed
from shadowlink import select
from shortlist_confirmation import FAMILIES_IN_ORDER, shortlist
from synthesize import checked_run, key

TRAIN_SHA = "85fa1992fbd4d4ff277ec493db7817ab2a1c3ee43ba6e22355bd5e595dd7bdb1"


@dataclass(frozen=True)
class Features:
    archive_rank: int
    lexical_support: bool
    gap: float
    tie: str

    @property
    def bucket(self):
        if self.archive_rank == 1:
            return "first"
        if self.archive_rank <= 3:
            return "second_third"
        return "other" if self.archive_rank <= 8 else "invalid"

    @property
    def cell(self):
        return f"{self.bucket}:{int(self.lexical_support)}"


def observable(c, cheap):
    order, gap = rank(c, "semantic_pop")
    return Features(
        proposal_rank(order, cheap),
        rank(c, "tvsm")[0][0] == cheap,
        gap,
        hashed("shortlist-budget", c.before + c.mention + c.after),
    )


def readings(cases, journal):
    plan = {
        (i, f): request(c, f, f == "qwen")
        for f in FAMILIES_IN_ORDER
        for i, c in enumerate(cases)
    }
    keys = {key(req) for req, _ in plan.values()}
    if len(keys) != len(plan) or not set(journal.done) <= keys:
        raise ValueError("duplicate or unexpected budget request")
    rows = [{} for _ in cases]
    for (i, f), (req, labels) in plan.items():
        receipt = journal.ask(req)
        rows[i][f] = (parse(receipt, labels), receipt)
    return rows


def fit(cases, journal):
    cells = defaultdict(list)
    bins = defaultdict(list)
    outcomes = []
    for c, row in zip(cases, readings(cases, journal), strict=True):
        x = observable(c, row["qwen"][0])
        benefit = int(row["llama"][0] == c.gold) - int(row["qwen"][0] == c.gold)
        cells[x.cell].append(benefit)
        bins[x.bucket].append(benefit)
        outcomes.append(benefit)
    mean = sum(outcomes) / len(outcomes)
    estimates = {}
    for bucket in ("first", "second_third", "other", "invalid"):
        values = bins[bucket]
        parent = (sum(values) + 8 * mean) / (len(values) + 8)
        for flag in (0, 1):
            label = f"{bucket}:{flag}"
            xs = cells[label]
            estimates[label] = (sum(xs) + 8 * parent) / (len(xs) + 8)
    return {
        "estimates": estimates,
        "calibration_cases": len(cases),
        "global_gain": mean,
    }


def schedule(features, priority, quota):
    return set(select_indices([x.tie for x in features], priority, quota))


def pair_outcome(cheap, heavy, gold):
    if cheap == gold:
        return "both_correct" if heavy == gold else "only_qwen_correct"
    if heavy == gold:
        return "only_llama_correct"
    if cheap is None or heavy is None:
        return "both_wrong_with_invalid"
    return "same_wrong_entity" if cheap == heavy else "different_wrong_entities"


def random_tail(gains, quota, observed):
    wins, losses = gains.count(1), gains.count(-1)
    neutral = len(gains) - wins - losses
    count = 0
    for w in range(min(wins, quota) + 1):
        for l in range(min(losses, quota - w) + 1):
            unchanged = quota - w - l
            if unchanged <= neutral and w - l >= observed:
                count += comb(wins, w) * comb(losses, l) * comb(neutral, unchanged)
    return count / comb(len(gains), quota)


def retrieval_ceiling(full_cases, reads):
    counts = Counter()
    for case, row in zip(full_cases, reads, strict=True):
        order, _ = rank(case, "semantic_pop")
        lexical = {rank(case, method)[0][0] for method in ("tvsm", "vsm")}
        if case.gold not in order[:8]:
            counts["outside_eight"] += 1
            counts["recovered_at_twelve"] += case.gold in order[:12]
            counts["recovered_by_adding_lexical_winners"] += case.gold in lexical
        if case.gold not in (row["qwen"][0], row["llama"][0]):
            counts["both_readers_wrong"] += 1
            counts["both_wrong_with_gold_in_eight"] += case.gold in order[:8]
            counts["both_wrong_with_gold_atop_any_ranker"] += (
                case.gold == order[0] or case.gold in lexical
            )
    return counts


def evaluate(data, journal):
    full_cases, policy = data
    cases = [shortlist(c) for c in full_cases]
    reads = readings(cases, journal)
    features = [observable(c, r["qwen"][0]) for c, r in zip(cases, reads, strict=True)]
    gain = [
        int(r["llama"][0] == c.gold) - int(r["qwen"][0] == c.gold)
        for c, r in zip(cases, reads, strict=True)
    ]
    priorities = {
        "learned": [policy["estimates"][x.cell] for x in features],
        "rank": [x.archive_rank for x in features],
        "margin": [-x.gap for x in features],
        "oracle": gain,
    }
    baselines = {}
    for family in FAMILIES_IN_ORDER:
        baselines[family] = {
            "correct": sum(
                r[family][0] == c.gold for c, r in zip(cases, reads, strict=True)
            ),
            **cost([r[family][1] for r in reads]),
        }
    anchors = [rank(c, "semantic_pop")[0][0] for c in cases]
    quality = defaultdict(dict)
    cheap = [r["qwen"][1] for r in reads]
    cheap_baseline = baselines["qwen"]["correct"]
    for percent in (25, 50, 75):
        quota = len(cases) * percent // 100
        for arm, score in priorities.items():
            selected = schedule(features, score, quota)
            heavy = [reads[i]["llama"][1] for i in sorted(selected)]
            selected_gain = [gain[i] for i in selected]
            quality[percent][arm] = {
                "fixes_vs_qwen": selected_gain.count(1),
                "losses_vs_qwen": selected_gain.count(-1),
                "correct": cheap_baseline + sum(gain[i] for i in selected),
                "heavy": len(selected),
                **cost([*cheap, *heavy]),
            }
            if arm in ("learned", "rank"):
                quality[percent][arm]["uniform_tail_probability"] = random_tail(
                    gain, quota, sum(selected_gain)
                )
            if arm == "margin":
                quality[percent]["one_reader_margin"] = {
                    "correct": quality[percent][arm]["correct"],
                    "heavy": len(selected),
                    **cost(
                        [
                            r["llama" if i in selected else "qwen"][1]
                            for i, r in enumerate(reads)
                        ]
                    ),
                }
                quality[percent]["archive_or_llama"] = {
                    "correct": sum(
                        (reads[i]["llama"][0] if i in selected else anchors[i])
                        == c.gold
                        for i, c in enumerate(cases)
                    ),
                    "heavy": len(selected),
                    **cost(heavy),
                }
        f = quota / len(cases)
        quality[percent]["uniform_expectation"] = {
            "correct": baselines["qwen"]["correct"] + f * sum(gain),
            "heavy": quota,
            "calls": len(cases) + quota,
            "tokens": baselines["qwen"]["tokens"] + f * baselines["llama"]["tokens"],
        }
    return {
        "policy": policy,
        "groups": sorted({hashed("group", c.name) for c in cases}),
        "cases": len(cases),
        "retained": sum(c.gold in c.options for c in cases),
        "archive_correct": sum(
            a == c.gold for a, c in zip(anchors, cases, strict=True)
        ),
        "baselines": baselines,
        "retrieval_ceiling": retrieval_ceiling(full_cases, reads),
        "paired_outcomes": Counter(
            pair_outcome(r["qwen"][0], r["llama"][0], c.gold)
            for c, r in zip(cases, reads, strict=True)
        ),
        "batch": quality,
        "acquisition": cost(list(journal.done.values())),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for name in ("cache", "training_journal", "journal"):
        p.add_argument(name, type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    previous, _ = select(a.cache)
    wide, _ = select(a.cache, sizes=range(13, 31), exclude=previous)
    if len(wide) < 96:
        raise ValueError("incomplete transfer cohort")
    cases = [c for pair in wide[:96] for c in pair]
    policy = checked_run(
        [shortlist(c) for c in cases[:96]],
        a.training_journal,
        "replay",
        TRAIN_SHA,
        evaluate=fit,
    )
    result = checked_run(
        (cases[96:], policy),
        a.journal,
        a.mode,
        a.expect_sha256,
        evaluate=evaluate,
        models=FAMILIES.values(),
    )
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
