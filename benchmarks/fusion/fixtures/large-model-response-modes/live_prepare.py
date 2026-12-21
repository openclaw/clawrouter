"""Freeze disjoint official validation inputs before sending any requests."""

import argparse
import json
from collections import Counter
from pathlib import Path

import duckdb

from choices import verify
from deferred import EVERYDAY, everyday_rows
from replay import digest, question_key
from strong_member import SHARDS


def prepare(cache):
    with duckdb.connect() as con:
        prior = set()
        for _, name, checksum in SHARDS:
            verify(cache / name, checksum)
            rows = con.execute(
                """SELECT DISTINCT query, ends_with(llm, '_think') FROM read_parquet(?)
                   WHERE task_name IN (SELECT unnest(?))""",
                [str(cache / name), list(EVERYDAY)],
            ).fetchall()
            prior.update(
                question_key(q, "_think" if think else "") for q, think in rows
            )
        official = list(everyday_rows(con, cache / "official"))
    counts = Counter(row[2] for row in official)
    inputs, keys = [], {}
    for task in EVERYDAY:
        eligible = [
            r
            for r in official
            if r[0] == task
            and r[1] == "validation"
            and counts[r[2]] == 1
            and r[2] not in prior
        ]
        selected = sorted(
            eligible, key=lambda r: digest("choice-worker-instruction-v1/" + r[2])
        )[:40]
        if len(selected) != 40:
            raise ValueError("insufficient unique cases")
        for _, _, qid, prompt, choices, gold in selected:
            inputs.append(
                {"task": task, "id": qid, "prompt": prompt, "choices": choices}
            )
            keys[qid] = gold
    return inputs, keys


def freeze(folder, name, value):
    text = json.dumps(value, sort_keys=True, ensure_ascii=False) + "\n"
    path = folder / name
    if path.exists():
        if path.read_text() != text:
            raise ValueError(f"prior {name} differs")
    else:
        with path.open("x") as f:
            f.write(text)
    print(name, digest(text))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    inputs, keys = prepare(args.cache)
    args.run.mkdir(mode=0o700, exist_ok=True)
    freeze(args.run, "inputs.json", inputs)
    freeze(args.run, "keys.json", keys)
