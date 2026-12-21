"""Evaluate a stronger initial panel member via the public plan and apply CLI."""

import argparse
import json
import subprocess
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import duckdb
from choices import aligned_cases, load_cases, official_index, paired, verify
from replay import ARMS, SOURCE_HASH, TRANSFER_HASH, digest, question_key

HERE = Path(__file__).resolve().parent
CLI = HERE.parents[3] / "scripts" / "fusion-choice-cascade.mjs"
MIXTRAL = "mixtral-8x22b-instruct-v0.1"
PALMYRA = "palmyra-creative-122b"
REFEREE = "deepseek-r1_think"
PANELS = {
    "original": (MIXTRAL, PALMYRA, REFEREE),
    "strong_member": (MIXTRAL, PALMYRA + "_think", REFEREE),
    "same_family_referee": (MIXTRAL, PALMYRA + "_think", MIXTRAL + "_think"),
}
SHARDS = (
    ("pilot", "partial-test.parquet", SOURCE_HASH),
    ("transfer", "train.parquet", TRANSFER_HASH),
)
MMLU_SUBJECTS = (
    "business_ethics",
    "high_school_european_history",
    "high_school_geography",
    "high_school_government_and_politics",
    "high_school_macroeconomics",
    "high_school_microeconomics",
    "high_school_psychology",
    "high_school_us_history",
    "high_school_world_history",
    "logical_fallacies",
    "management",
    "marketing",
    "philosophy",
    "prehistory",
    "professional_psychology",
    "public_relations",
    "sociology",
    "us_foreign_policy",
    "world_religions",
)
MMLU_PINS = {
    "dev": "2b19bde1ed8ca6b482fb283abc90e8e0d9d228947029c0b91795d64b28b3bc3f",
    "test": "74a41822ce7d3def56e1682f958469c04642a5336a5ce912fa375fdb90fb25d7",
    "validation": "66cdf0b090ccb657d18d13cd81e31fdc55c3467da9642ffb178653268a97c8ef",
}


def mmlu_index(con, folder):
    index = defaultdict(list)
    subjects = {}
    labels = list("ABCD")
    for split, checksum in MMLU_PINS.items():
        path = folder / f"mmlu-{split}.parquet"
        verify(path, checksum)
        rows = con.execute(
            "SELECT question, choices, answer, subject FROM read_parquet(?) WHERE subject IN (SELECT unnest(?))",
            [str(path), list(MMLU_SUBJECTS)],
        ).fetchall()
        for question, options, answer, subject in rows:
            if not 0 <= answer < len(options):
                raise ValueError("invalid official answer index")
            rendered = " ".join(
                f"{a}. {b}" for a, b in zip(labels, options, strict=True)
            )
            body = (
                "Answer the following multiple-choice question by selecting the correct option "
                "(A, B, C, or D). You Must put your final answer letter in a parenthesis. "
                f"## Question: {question} ## Options: {rendered}"
            )
            qid = digest(" ".join(body.split()))
            index["mmlu", qid].append((labels, labels[answer], split))
            subjects[qid] = subject
    return index, subjects


def mmlu_shard(con, path, checksum, index, prior):
    verify(path, checksum)
    variants = con.execute(
        "SELECT DISTINCT query, ends_with(llm, '_think') FROM read_parquet(?) WHERE task_name='mmlu' AND llm IN (SELECT unnest(?))",
        [str(path), list(ARMS)],
    ).fetchall()
    accepted = []
    keys = set()
    for query, prompted in variants:
        qid = question_key(query, "model_think" if prompted else "model")
        keys.add(qid)
        if ("mmlu", qid) in index:
            accepted.append(query)
    rows = con.execute(
        """SELECT task_name, llm, query, ground_truth, response, performance, input_tokens_num, output_tokens_num
           FROM read_parquet(?) WHERE task_name='mmlu'
           AND llm IN (SELECT unnest(?)) AND query IN (SELECT unnest(?))""",
        [str(path), list(ARMS), accepted],
    ).fetchall()
    cases, matched, coverage = aligned_cases(rows, index, prior, set())
    return (
        cases,
        keys,
        {
            "archive_questions": len(keys),
            "outside_selected_reference": len(keys - matched),
            "within_selected_reference": coverage,
        },
    )


def write_rows(path, rows):
    with path.open("w", encoding="utf-8") as out:
        for row in rows:
            out.write(json.dumps(row) + "\n")


def cli_vote(cases, panel, directory):
    def letter(c, arm):
        answer = c["arms"][arm]["answer"]
        return None if answer is None else "ABCDEFGHIJ"[c["choices"].index(answer)]

    first, second, third = panel
    pairs = directory / "pairs.jsonl"
    thirds = directory / "thirds.jsonl"
    write_rows(
        pairs,
        (
            {
                "id": c["id"],
                "option_count": len(c["choices"]),
                "first": letter(c, first),
                "second": letter(c, second),
            }
            for c in cases
        ),
    )

    def cli(mode, *paths):
        return subprocess.check_output(
            ["node", CLI, mode, *paths, "--tie-break", "third"]
        )

    plan = json.loads(cli("plan", pairs))
    requested = set(plan)
    if len(requested) != len(plan) or not requested.issubset(c["id"] for c in cases):
        raise ValueError("unexpected third-vote request")
    write_rows(
        thirds,
        (
            {"id": c["id"], "third": letter(c, third)}
            for c in cases
            if c["id"] in requested
        ),
    )
    answers = [json.loads(line) for line in cli("apply", pairs, thirds).splitlines()]
    result = []
    for c, decision in zip(cases, answers, strict=True):
        used = panel if c["id"] in requested else panel[:2]
        if decision["id"] != c["id"] or decision["votes_used"] != len(used):
            raise ValueError("decision does not match planned calls")
        label = decision["answer"]
        answer = c["choices"]["ABCDEFGHIJ".index(label)] if label is not None else None
        a, b, t = (c["arms"][arm]["answer"] for arm in panel)
        full = (
            a
            if a is not None and a == b
            else next((v for v in (t, a, b) if v is not None), None)
        )
        if full != answer:
            raise ValueError("staged choice differs from full vote")
        result.append({"answer": answer, "used": used})
    return result


def evaluate(cases, folder):
    if not cases:
        return {"cases": 0}
    decisions = [
        {name: {"answer": c["arms"][name]["answer"], "used": [name]} for name in ARMS}
        for c in cases
    ]
    for name, panel in PANELS.items():
        for row, result in zip(decisions, cli_vote(cases, panel, folder), strict=True):
            row[name] = result
    for row in decisions:
        if len(row["strong_member"]["used"]) != len(row["same_family_referee"]["used"]):
            raise ValueError("mismatched referee dispatches")
        row["full_strong_vote"] = {
            "answer": row["strong_member"]["answer"],
            "used": PANELS["strong_member"],
        }
    return {
        "cases": len(cases),
        "workloads": dict(Counter(c.get("subject", c["task"]) for c in cases)),
        "routes": route_totals(cases, decisions),
        "upgraded_vs": {
            name: paired(cases, decisions, name, "strong_member")
            for name in ("original", PALMYRA + "_think", "same_family_referee")
        },
    }


def route_totals(cases, decisions):
    routes = {}
    for name in decisions[0]:
        counts = Counter(correct=0, wrong=0, unresolved=0, calls=0, tokens=0)
        by_workload = Counter()
        for c, row in zip(cases, decisions, strict=True):
            result = row[name]
            ans = result["answer"]
            correct = ans == c["gold"]
            counts[
                "correct" if correct else "unresolved" if ans is None else "wrong"
            ] += 1
            counts["calls"] += len(result["used"])
            counts["tokens"] += sum(c["arms"][arm]["tokens"] for arm in result["used"])
            by_workload[c.get("subject", c["task"])] += int(correct)
        routes[name] = {**counts, "correct_per_workload": dict(by_workload)}
    return routes


def study(cache, scratch=None):
    report = {}
    with duckdb.connect() as con, tempfile.TemporaryDirectory(dir=scratch) as tmp:
        ai2 = official_index(con, cache / "official")
        humanities, subjects = mmlu_index(con, cache / "official")
        prior, confirmation_prior = set(), set()
        fresh, coverage = [], {}
        for name, file, checksum in SHARDS:
            cases, keys, meta = load_cases(con, cache / file, checksum, ai2, prior)
            prior.update(keys)
            report[name] = {"coverage": meta, **evaluate(cases, Path(tmp))}
            cases, keys, meta = mmlu_shard(
                con, cache / file, checksum, humanities, confirmation_prior
            )
            coverage[name] = meta
            confirmation_prior.update(keys)
            fresh.extend({**c, "subject": subjects[c["id"]]} for c in cases)
        report["humanities_confirmation"] = {
            "coverage": coverage,
            **evaluate(fresh, Path(tmp)),
        }
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument(
        "--scratch", type=Path, help="Parent for temporary parsed-choice files"
    )
    args = parser.parse_args()
    print(json.dumps(study(args.cache, args.scratch), indent=2))
