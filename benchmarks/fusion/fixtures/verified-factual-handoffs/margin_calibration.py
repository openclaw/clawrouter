"""Fit a choice-margin policy on an existing width panel before transfer."""

import argparse
import json
from collections import Counter
from pathlib import Path

from choice_margin import annotated_plan, fit, observation, reading
from contextual_entity import parse, rank
from lexical_handoff_transfer import read_source, report
from local_receipts import checked_run, key
from qampari import FAMILIES, cost
from retrieval_width import transfer_cases
from title_choice_transfer import packet_for


def packets(cases):
    return [
        {**packet_for(c), "preferred": rank(c, "semantic_pop")[0][0]} for c in cases
    ]


def calibration(data, journal):
    cases, heavy, ordinary = data
    batch = packets(cases)
    plans = [annotated_plan(p) for p in batch]
    expected = {key(s[0][0]): s[0] for s in plans}
    if len(expected) != len(cases) or not journal.done.keys() <= expected.keys():
        raise ValueError("duplicate or foreign calibration request")
    for k, r in journal.done.items():
        observation(expected[k], r)
    controls = []
    for short, dense in plans:
        req, labels = short
        plain = {k: v for k, v in req.items() if k not in ("logprobs", "top_logprobs")}
        controls.append(
            (parse(ordinary[key(plain)], labels), parse(heavy[key(dense[0])], dense[1]))
        )
    rows = []
    summary = Counter()
    for c, p, (short, _), (before, anchor) in zip(
        cases, batch, plans, controls, strict=True
    ):
        obs, _ = reading(short, journal)
        q = obs["choice"]
        summary.update(
            {
                obs["kind"]: 1,
                "different_from_plain": q != before,
                "saturated": obs.get("chosen_logprob") == 0,
                "qwen_correct": q == c.gold,
                "dense_correct": anchor == c.gold,
            }
        )
        rows.append(
            (
                {**obs, "preferred": p["preferred"]},
                int(anchor == c.gold) - int(q == c.gold),
            )
        )
    return {
        "cases": len(rows),
        "summary": summary,
        "usage": cost(list(journal.done.values())),
        "policy": fit(rows),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("journal", type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    heavy = read_source(
        a.cache / "retrieval-width-v1.jsonl",
        report("retrieval-width")["journal_sha256"],
        FAMILIES["llama"],
    )
    ordinary = read_source(
        a.cache / "title-choice-confirmation-v1.jsonl",
        report("title-choice-transfer")["confirmation"]["journal_sha256"],
        FAMILIES["qwen"],
    )
    data = (transfer_cases(a.cache), heavy, ordinary)
    print(
        json.dumps(
            checked_run(
                data,
                a.journal,
                a.mode,
                a.expect_sha256,
                evaluate=calibration,
                models=[FAMILIES["qwen"]],
            ),
            indent=2,
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
