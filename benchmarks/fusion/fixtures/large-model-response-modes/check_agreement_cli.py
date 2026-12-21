"""Check both public CLI phases on free-text responses against the published agreement audit."""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import duckdb
from agreement_audit import selection
from choices import load_cases, official_index
from deferred import REVISION, everyday_index, load_everyday
from replay import question_key
from strong_member import CLI, MIXTRAL, PALMYRA, SHARDS, cli_vote, write_rows


def check(con, source, cases, directory, verify_next=False):
    if not cases:
        return 0, 0
    panel = (MIXTRAL, PALMYRA, REVISION)
    original = cli_vote(cases, panel, directory)
    flagged, _ = selection(cases, original)
    eligible = {c["id"] for c in cases}
    raw = {}
    for model, query, reply in con.execute(
        """SELECT llm, query, response FROM read_parquet(?) WHERE llm IN (SELECT unnest(?))
           AND task_name IN (SELECT unnest(?))""",
        [str(source), list(panel), sorted({c["task"] for c in cases})],
    ).fetchall():
        qid = question_key(query, model)
        if qid in eligible:
            if (qid, model) in raw:
                raise ValueError("duplicate case and model")
            raw[qid, model] = reply

    pairs, thirds = directory / "pairs.jsonl", directory / "thirds.jsonl"
    write_rows(
        pairs,
        (
            {
                "id": c["id"],
                "option_count": len(c["choices"]),
                "option_labels": c["choices"],
                "first": raw[c["id"], MIXTRAL],
                "second": raw[c["id"], PALMYRA],
            }
            for c in cases
        ),
    )
    flags = ["--review-mentioned-options", "--tie-break", "third"]
    planned = json.loads(subprocess.check_output(["node", CLI, "plan", pairs, *flags]))
    expected, requested = [], []
    for c, base in zip(cases, original, strict=True):
        qid, answer = c["id"], base["answer"]
        review = qid in flagged or len(base["used"]) == 3
        if review:
            requested.append(qid)
        if qid in flagged and c["arms"][REVISION]["answer"] is not None:
            answer = c["arms"][REVISION]["answer"]
        expected.append({"id": qid, "answer": answer, "votes_used": 3 if review else 2})
    if planned != requested:
        raise ValueError("third-model plan differs from agreement study")
    write_rows(thirds, ({"id": qid, "third": raw[qid, REVISION]} for qid in planned))
    actual = subprocess.check_output(["node", CLI, "apply", pairs, thirds, *flags])
    if [json.loads(line) for line in actual.splitlines()] != expected:
        raise ValueError("applied decisions differ from agreement study")
    if verify_next:
        records = []
        for c, decision in zip(cases, expected, strict=True):
            roles = dict(zip(("first", "second", "third"), panel, strict=True))
            records.append(
                {
                    "id": c["id"],
                    "option_count": len(c["choices"]),
                    "option_labels": c["choices"],
                    **{k: raw[c["id"], m] for k, m in roles.items()},
                    "tokens": {k: c["arms"][m]["tokens"] for k, m in roles.items()},
                    "expected": decision["answer"],
                    "pair_calls": decision["votes_used"],
                }
            )
        script = Path(__file__).resolve().parents[1] / "verify_choice_next.py"
        print(
            subprocess.check_output(
                [sys.executable, script, "--scratch", directory],
                input="".join(json.dumps(r) + "\n" for r in records),
                text=True,
            ).strip()
        )
    return len(cases), len(flagged)


def qualify(cache, scratch, verify_next=False):
    with duckdb.connect() as con, tempfile.TemporaryDirectory(dir=scratch) as directory:
        for workload, index, loader in (
            ("science", official_index(con, cache / "official"), load_cases),
            ("everyday", everyday_index(con, cache / "official"), load_everyday),
        ):
            prior = set()
            for shard, file, pin in SHARDS:
                path = cache / file
                cases, seen, _ = loader(con, path, pin, index, prior)
                prior.update(seen)
                n, flagged = check(con, path, cases, Path(directory), verify_next)
                print(workload, shard, n, "cases;", flagged, "reopened agreements")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--scratch", type=Path)
    parser.add_argument("--verify-next", action="store_true")
    args = parser.parse_args()
    qualify(args.cache, args.scratch, args.verify_next)
