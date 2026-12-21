"""Compare buying a stronger response on disagreements with using it on every request."""

import argparse
import json
import random
import re
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import duckdb

from choices import PREFIX, aligned_cases, load_cases, official_index, paired, verify
from replay import ARMS, digest
from strong_member import (
    HERE,
    MIXTRAL,
    PALMYRA,
    REFEREE,
    SHARDS,
    cli_vote,
    route_totals,
)

REVISION = PALMYRA + "_think"
EVERYDAY = ("commonsense_qa", "hellaswag")


def clean_hellaswag(text):
    # Upstream FusionFactory preparation strips WikiHow annotations before prompting.
    return re.sub(r"\[.*?\]", "", text.strip().replace(" [title]", ". ")).replace(
        "  ", " "
    )


def everyday_rows(con, folder):
    pins = json.loads((HERE / "everyday-sources.json").read_bytes())
    for task, source in pins.items():
        for split, (_, checksum) in source["files"].items():
            path = folder / f"{task}-{split}.parquet"
            verify(path, checksum)
            if task == "commonsense_qa":
                rows = con.execute(
                    'SELECT question, choices, "answerKey" FROM read_parquet(?)',
                    [str(path)],
                ).fetchall()
                for question, choices, gold in rows:
                    labels = choices["label"]
                    options = " ".join(
                        f"({a}) {b}"
                        for a, b in zip(labels, choices["text"], strict=True)
                    )
                    if labels != list("ABCDE") or gold not in labels:
                        raise ValueError("invalid CommonsenseQA reference")
                    body = f"{PREFIX}{question} {options}"
                    yield (
                        task,
                        split,
                        digest(" ".join(body.split())),
                        f"{question} {options}",
                        labels,
                        gold,
                    )
            else:
                rows = con.execute(
                    "SELECT activity_label, ctx_a, ctx_b, endings, label FROM read_parquet(?)",
                    [str(path)],
                ).fetchall()
                labels = list("ABCD")
                for activity, a, b, endings, label in rows:
                    context = clean_hellaswag(f"{activity}: {a} {b.capitalize()}")
                    options = " ".join(
                        f"({k}) {clean_hellaswag(v)}"
                        for k, v in zip(labels, endings, strict=True)
                    )
                    if str(label) not in ("0", "1", "2", "3"):
                        raise ValueError("invalid HellaSwag reference")
                    body = f"Context: {context} Which of the following is the most likely continuation? You Must put your final answer letter in a parenthesis. {options}"
                    prompt = f"Context: {context} Which of the following is the most likely continuation? {options}"
                    yield (
                        task,
                        split,
                        digest(" ".join(body.split())),
                        prompt,
                        labels,
                        labels[int(label)],
                    )


def everyday_index(con, folder):
    index = defaultdict(list)
    for task, split, qid, _, labels, gold in everyday_rows(con, folder):
        index[task, qid].append((labels, gold, split))
    return index


def load_everyday(con, path, checksum, index, prior):
    verify(path, checksum)
    rows = con.execute(
        """SELECT task_name, llm, query, ground_truth, response, performance, input_tokens_num, output_tokens_num
           FROM read_parquet(?) WHERE task_name IN (SELECT unnest(?)) AND llm IN (SELECT unnest(?))""",
        [str(path), list(EVERYDAY), list(ARMS)],
    ).fetchall()
    return aligned_cases(rows, index, prior, set())


def splice(direct, revised):
    if len(direct["used"]) == 2:
        return direct
    if revised["used"][:2] != (MIXTRAL, REVISION):
        raise ValueError("unexpected upgraded panel order")
    return {
        "answer": revised["answer"],
        "used": (MIXTRAL, PALMYRA, *revised["used"][1:]),
    }


def decide(cases, folder):
    results = [
        {arm: {"answer": c["arms"][arm]["answer"], "used": (arm,)} for arm in ARMS}
        for c in cases
    ]
    for name, panel in {
        "direct": (MIXTRAL, PALMYRA, REFEREE),
        "revision_final": (MIXTRAL, PALMYRA, REVISION),
        "always_strong": (MIXTRAL, REVISION, REFEREE),
        "always_strong_same_family": (MIXTRAL, REVISION, MIXTRAL + "_think"),
    }.items():
        for row, vote in zip(results, cli_vote(cases, panel, folder), strict=True):
            row[name] = vote
    for row in results:
        direct = row["direct"]
        row["deferred"] = splice(direct, row["always_strong"])
        row["deferred_same_family"] = splice(
            direct, row.pop("always_strong_same_family")
        )
        used = row["deferred"]["used"]
        if len(set(used)) != len(used) or len(used) != len(
            row["deferred_same_family"]["used"]
        ):
            raise ValueError("duplicate model view or unmatched final dispatch")
    return results


def tradeoff(cases, decisions, totals):
    differences = defaultdict(list)
    for c, row in zip(cases, decisions, strict=True):
        differences[c["task"]].append(
            int(row["deferred"]["answer"] == c["gold"])
            - int(row["always_strong"]["answer"] == c["gold"])
        )
    groups = list(differences.values())
    rng = random.Random(20261221)
    bootstrap = sorted(
        sum(sum(rng.choices(g, k=len(g))) / len(g) for g in groups) / len(groups)
        for _ in range(4000)
    )
    savings = 1 - totals["deferred"]["tokens"] / totals["always_strong"]["tokens"]
    return {
        "macro_accuracy_delta": round(
            sum(sum(g) / len(g) for g in groups) / len(groups), 6
        ),
        "paired_95": [round(bootstrap[99], 6), round(bootstrap[3899], 6)],
        "token_fraction_saved": round(savings, 6),
        "meets_screen": len(groups) == 2 and savings >= 0.20 and bootstrap[99] > -0.01,
    }


def summarize(cases, decisions):
    if not cases:
        return {"cases": 0}
    totals = route_totals(cases, decisions)
    for name, counts in totals.items():
        counts["rounds_if_initial_pair_concurrent"] = sum(
            max(1, len(row[name]["used"]) - 1) for row in decisions
        )
    strata = defaultdict(Counter)
    for c, row in zip(cases, decisions, strict=True):
        used = row["deferred"]["used"]
        group = ("direct_agreement", "revised_agreement", "referee")[len(used) - 2]
        bins = strata[group]
        bins["cases"] += 1
        for route in (
            "direct",
            "always_strong",
            "deferred",
            "revision_final",
            "deferred_same_family",
            REVISION,
        ):
            bins[route] += row[route]["answer"] == c["gold"]
    return {
        "cases": len(cases),
        "workloads": dict(Counter(c["task"] for c in cases)),
        "routes": totals,
        "strata_correct": {k: dict(v) for k, v in strata.items()},
        "paired_deferred_vs": {
            key: paired(cases, decisions, key, "deferred")
            for key in (
                "direct",
                "always_strong",
                "deferred_same_family",
                "revision_final",
                REVISION,
            )
        },
        "paired_revision_final_vs": {
            key: paired(cases, decisions, key, "revision_final")
            for key in ("always_strong", "direct", REVISION)
        },
        "tradeoff": tradeoff(cases, decisions, totals),
    }


def study(cache, scratch=None):
    with duckdb.connect() as con, tempfile.TemporaryDirectory(dir=scratch) as tmp:
        report = {}
        for cohort, index, loader in (
            ("science", official_index(con, cache / "official"), load_cases),
            ("everyday", everyday_index(con, cache / "official"), load_everyday),
        ):
            prior = set()
            for name, file, checksum in SHARDS:
                cases, keys, coverage = loader(
                    con, cache / file, checksum, index, prior
                )
                prior.update(keys)
                report[f"{cohort}_{name}"] = {
                    "coverage": coverage,
                    **summarize(cases, decide(cases, Path(tmp))),
                }
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--scratch", type=Path)
    args = parser.parse_args()
    print(json.dumps(study(args.cache, args.scratch), indent=2))
