"""Replay the WikiSQL literal-lookup slice and optionally verify against the published test database."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import sqlite3

from literal_lookup import lookup
from screen_lookup import initial_exclusions, screen
from table_witness import context_id, integer_cell

HERE = Path(__file__).resolve().parent
FILES = {"test.jsonl": "c63d294367a0931ba4cfdd1c5baaa2d73d4cc6d9ca57372e492a2b86d7f2d7d7",
         "test.tables.jsonl": "48e440fec378dc177df36fa8214691d5b2d7de7c8f2a25977a9c0a0e26ff5fa1",
         "test.db": "eda9ce5862600af2b29fafbf5446f90df6383c3847f7ccef7493b86b63e5dad5",
         "dev.jsonl": "61a857df71dc3c72185d57b3ea9b6df906e8a55fa78daa590edb87fc42871b7c",
         "dev.tables.jsonl": "d029a11a4f35d36b4e867fd21b0cc0f22b5b9fa2d3b7ac28c7a57986e1325e30",
         "dev.db": "c3685e41f2de9d17b3c643b285e1aec13eeeeb3dd04189085636c1d637d0978f"}
SCREENS = {"test": {"screened": 2435, "tables": 807, "matched": 65, "titles": 57, "matched_tables": 60},
           "dev": {"screened": 1277, "tables": 409, "matched": 38, "titles": 33, "matched_tables": 35}}


def observations():
    return [json.loads(line) for line in (HERE / "lookup-observations.jsonl").read_text().splitlines()]


def agree(a, b):
    return a if a is not None and a == b else None


def score(rows):
    results = defaultdict(lambda: Counter(correct=0, wrong=0, abstained=0))
    if len({(r["split"], r["line"]) for r in rows}) != len(rows) or len({r["table_id"] for r in rows}) != len(rows):
        raise ValueError("duplicate question or table")
    for row in rows:
        a, b = (row["direct"][m] for m in ("large", "peer"))
        v = row["lookup"]["value"]
        policies = {"source": v, "large": a, "peer": b, "source+large": agree(v, a), "source+peer": agree(v, b),
                    "expression pair": agree(row["expressions"]["large"], row["expressions"]["peer"])}
        for name, prediction in policies.items():
            outcome = "abstained" if prediction is None else "correct" if prediction == row["reference"] else "wrong"
            results[name][outcome] += 1
    return dict(results)


def integer_reference(values):
    if len(values) != 1:
        return None
    value = values[0][0]
    if type(value) is int or (isinstance(value, float) and value.is_integer()):
        return int(value)
    return integer_cell(value) if isinstance(value, str) else None


def query_reference(db, question):
    # The pinned WikiSQL release supplies structured SELECT and WHERE fields.
    table_id = question["table_id"]
    if not re.fullmatch(r"[0-9]+(?:-[0-9]+)+", table_id):
        raise ValueError("unexpected test database table")
    table = "table_" + table_id.replace("-", "_")
    types = {col[1]: col[2].lower() for col in db.execute(f"PRAGMA table_info({table})")}
    query = question["sql"]
    selected = f"col{query['sel']}"
    if selected not in types:
        raise ValueError("unknown result column")
    agg = ("", "MAX", "MIN", "COUNT", "SUM", "AVG")[query["agg"]]
    target = f"{agg}({selected})" if agg else selected
    conditions, parameters = [], {}
    for index, operator, value in query["conds"]:
        column = f"col{index}"
        if column not in types or operator not in (0, 1, 2):
            raise ValueError("unknown filter")
        value = value.lower() if isinstance(value, str) else value
        if types[column] == "real" and isinstance(value, str):
            value = float(value.replace(",", ""))
        conditions.append(f"{column} {('=', '>', '<')[operator]} :{column}")
        parameters[column] = value
    where = " WHERE " + " AND ".join(conditions) if conditions else ""
    return db.execute(f"SELECT {target} FROM {table}{where}", parameters).fetchall()


def verify_split(root, rows, split, exclusions):
    with (root / f"{split}.tables.jsonl").open(encoding="utf-8") as f:
        tables = {r["id"]: r for r in map(json.loads, f)}
    with (root / f"{split}.jsonl").open(encoding="utf-8") as f:
        questions = list(map(json.loads, f))
    stats, chosen, titles = screen(tables, questions, exclusions)
    if stats != SCREENS[split] or chosen != {row["line"] for row in rows}:
        raise ValueError(f"screen or sampled lines differ on {split}")
    db = sqlite3.connect((root / f"{split}.db").resolve().as_uri() + "?mode=ro", uri=True)
    try:
        for row in rows:
            q = questions[row["line"]]
            src = tables[q["table_id"]]
            context = {"title": src["page_title"], "table": [src["header"], *src["rows"]], "question": q["question"]}
            if q["table_id"] != row["table_id"] or context_id(context) != row["context_id"]:
                raise ValueError("question, title or source table mismatch")
            if lookup(context["table"], context["question"]) != row["lookup"]:
                raise ValueError("source lookup did not reproduce")
            values = query_reference(db, q)
            if len(values) != row["reference_count"] or integer_reference(values) != row["reference"]:
                raise ValueError("reference SQL did not reproduce")
    finally:
        db.close()
    return titles


def verify(root, rows):
    for name, sha in FILES.items():
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != sha:
            raise ValueError(f"unexpected WikiSQL release for {name}")
    excluded = initial_exclusions()
    for split in ("test", "dev"):
        selected = [r for r in rows if r["split"] == split]
        excluded.update(verify_split(root, selected, split, excluded))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-source", type=Path, metavar="WIKISQL_DATA")
    args = parser.parse_args()
    rows = observations()
    if args.verify_source:
        verify(args.verify_source, rows)
    results = {s: score([r for r in rows if r["split"] == s]) for s in SCREENS}
    print(json.dumps(results, indent=2))
