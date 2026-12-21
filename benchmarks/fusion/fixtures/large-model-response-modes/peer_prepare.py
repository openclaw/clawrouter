"""Select disjoint questions and freeze visible inputs separately from official keys."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

import duckdb
from choices import verify
from deferred import EVERYDAY, everyday_rows
from live_prepare import archive_ids, freeze
from replay import digest, question_key

FULL = "c87f9ea820f78d56c08972cdcaf0caf6a0b546866b990e2a9832878ee9ce5dab"
PREVIOUS = "d352b475a58861b2294780edb21e14a26f4091494a35c952e753e6f19f4bfd74"
# Topic screen before acquisition: retain everyday reading questions.
EXCLUDED = {
    "1bfc1567c62b79366bda99c01ecdf2e21c18d28cae4ef4b7c7f595d04301518c",
    "1e3e983acdc7f7f74fe835d9f9eab4258eda2138491cf1cfa8fb3dc0e7b3f922",
    "2a5f736f5b433299d7e529c20ba2e1f2cf522ff30fb726d062616f69fe6f81c4",
    "5a876d8ef79954e475de175074d731873a36df1df6d189211d67d39c03462f4e",
    "636c9d280d3f0685266d300c13553e7600799a2612d8894fe386c1c78d4c5a6a",
    "6c7e23e39c35da3e28d966df5309cd91e2dc1d01c9625c4461a83a42b8fe14b2",
    "72aa18684139323ad27c0cca29b14da99b0955b2040a4bfb717fead5bb5d8cbb",
    "757305bf39dacf04258a4c20c8daecb5975dfc6851e3e0b7b36f7421167b8aa5",
    "b44b384c505acc00c6ac763babbde83a21eab432c26b4c801a06310b50b2e507",
    "cb53aed5b28fad8f66d097d07b9029849756eeddeea95b62903f426871db47ec",
}


def eligible_rows(cache):
    full = cache / "full-test.parquet"
    previous = cache / "live-voter-instruction-v1" / "inputs.json"
    verify(full, FULL)
    verify(previous, PREVIOUS)
    with duckdb.connect() as con:
        prior = archive_ids(con, cache) | {
            r["id"] for r in json.loads(previous.read_bytes())
        }
        official = list(everyday_rows(con, cache / "official"))
        source = con.execute(
            """SELECT task_name, query, ground_truth FROM read_parquet(?)
               WHERE task_name IN (SELECT unnest(?))""",
            [str(full), list(EVERYDAY)],
        ).fetchall()
    grades = defaultdict(list)
    for task, query, key in source:
        grades[task, question_key(query, "")].append(key)
    counts = Counter(row[2] for row in official)
    for task in EVERYDAY:
        yield (
            task,
            [
                r
                for r in official
                if r[0] == task
                and r[1] == "validation"
                and counts[r[2]] == 1
                and r[2] not in prior
                and r[2] not in EXCLUDED
                and grades[task, r[2]] == [r[5]]
            ],
        )


def prepare(cache):
    inputs, keys = [], {}
    for task, eligible in eligible_rows(cache):
        selected = sorted(eligible, key=lambda r: digest("peer-choice-v1/" + r[2]))[:48]
        if len(selected) != 48:
            raise ValueError("insufficient official matches")
        for _, _, qid, prompt, choices, gold in selected:
            inputs.append(
                {"task": task, "id": qid, "prompt": prompt, "choices": choices}
            )
            keys[qid] = gold
    return inputs, keys


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    inputs, keys = prepare(args.cache)
    args.run.mkdir(mode=0o700, exist_ok=True)
    freeze(args.run, "inputs.json", inputs)
    freeze(args.run, "keys.json", keys)
