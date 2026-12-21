"""Measure when a deciding model should review apparently settled choices."""

import argparse
import json
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import duckdb

from choices import load_cases, official_index, paired, verify
from deferred import REVISION, everyday_index, load_everyday
from replay import digest, question_key
from strong_member import MIXTRAL, PALMYRA, REFEREE, SHARDS, cli_vote, route_totals


def recheck(original, arms, reviewer):
    if len(original["used"]) != 2 or reviewer in original["used"]:
        raise ValueError("expected two direct agreeing views")
    answer = arms[reviewer]["answer"]
    return {
        "answer": original["answer"] if answer is None else answer,
        "used": (*original["used"], reviewer),
    }


def selection(cases, initial):
    groups = defaultdict(list)
    flagged = set()
    for c, vote in zip(cases, initial, strict=True):
        if len(vote["used"]) != 2:
            continue
        direct = [c["arms"][arm] for arm in (MIXTRAL, PALMYRA)]
        if vote["answer"] is None or any(a["answer"] != vote["answer"] for a in direct):
            raise ValueError("unexpected early stop")
        groups[c["task"]].append(c["id"])
        if any(a["multiple"] for a in direct):
            flagged.add(c["id"])
    matched = set()
    for ids in groups.values():
        ordered = sorted(ids, key=lambda qid: digest("agreement-audit-v1/" + qid))
        matched.update(ordered[: sum(qid in flagged for qid in ids)])
    return flagged, matched


def evaluate(cases, folder):
    if not cases:
        return {"cases": 0}
    initial = cli_vote(cases, (MIXTRAL, PALMYRA, REVISION), folder)
    flagged, matched = selection(cases, initial)
    decisions = []
    strata = defaultdict(Counter)
    for c, original in zip(cases, initial, strict=True):
        arms = c["arms"]
        agreement = len(original["used"]) == 2
        row = {"base": original}
        for key, selected, model in (
            ("flag_r1", c["id"] in flagged, REFEREE),
            ("flag_palmyra", c["id"] in flagged, REVISION),
            ("matched_r1", c["id"] in matched, REFEREE),
            ("matched_palmyra", c["id"] in matched, REVISION),
            ("all_agreements_r1", agreement, REFEREE),
        ):
            row[key] = recheck(original, arms, model) if selected else original
        row["fixed_palmyra"] = {"answer": arms[REVISION]["answer"], "used": (REVISION,)}
        decisions.append(row)
        if agreement:
            for key in [
                "all",
                *(["flagged"] if c["id"] in flagged else []),
                *(["matched"] if c["id"] in matched else []),
            ]:
                group = strata[key]
                group["agreements"] += 1
                group["initial_wrong"] += original["answer"] != c["gold"]
    return {
        "cases": len(cases),
        "agreement_coverage": {k: dict(v) for k, v in strata.items()},
        "routes": route_totals(cases, decisions),
        "flag_palmyra_vs": {
            k: paired(cases, decisions, k, "flag_palmyra")
            for k in ("base", "matched_palmyra", "fixed_palmyra")
        },
        "flag_r1_vs": {
            k: paired(cases, decisions, k, "flag_r1")
            for k in ("base", "matched_r1", "flag_palmyra", "all_agreements_r1")
        },
    }


def full_test_coverage(con, path, tasks, index, prior):
    checksum = "c87f9ea820f78d56c08972cdcaf0caf6a0b546866b990e2a9832878ee9ce5dab"
    verify(path, checksum)
    columns = {
        r[0]
        for r in con.execute(
            "DESCRIBE SELECT * FROM read_parquet(?)", [str(path)]
        ).fetchall()
    }
    if columns.intersection({"llm", "response"}):
        raise ValueError("full-test schema changed; recheck response availability")
    rows = con.execute(
        """SELECT task_name, query FROM read_parquet(?)
           WHERE task_name IN (SELECT unnest(?))""",
        [str(path), tasks],
    ).fetchall()
    by_task = defaultdict(set)
    for task, query in rows:
        by_task[task].add(question_key(query, ""))
    return {
        "source_rows": len(rows),
        "unique_by_task": {task: len(by_task[task]) for task in tasks},
        "unseen_unique_official_matches": sum(
            qid not in prior and len(index.get((task, qid), [])) == 1
            for task, ids in by_task.items()
            for qid in ids
        ),
        "eligible_panels": 0,
        "reason": "full-test release contains questions and references without model responses",
    }


def study(cache, scratch):
    result = {}
    with duckdb.connect() as con, tempfile.TemporaryDirectory(dir=scratch) as folder:
        for cohort, index, loader in (
            ("science", official_index(con, cache / "official"), load_cases),
            ("everyday", everyday_index(con, cache / "official"), load_everyday),
        ):
            prior = set()
            for shard, name, checksum in SHARDS:
                cases, ids, coverage = loader(con, cache / name, checksum, index, prior)
                prior.update(ids)
                result[f"{cohort}_{shard}"] = {
                    "coverage": coverage,
                    **evaluate(cases, Path(folder)),
                }
            tasks = sorted({task for task, _ in index})
            result[f"{cohort}_full_test"] = full_test_coverage(
                con, cache / "full-test.parquet", tasks, index, prior
            )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--scratch", type=Path)
    args = parser.parse_args()
    print(json.dumps(study(args.cache, args.scratch), indent=2))
