"""Report selected repairs, pool coverage and costs from independently graded artifacts."""

import argparse
import json
from pathlib import Path

from corpus import HERE

PRESCRIBED = ("bucketsort", "find_first_in_sorted", "kth")


def method_sources(studies):
    result = {task: {} for task in PRESCRIBED}
    for study in studies:
        for label, ident in study["rows"].items():
            task = label.split("/")[0]
            rec = study["records"][ident]
            if task in result and rec["source"] is not None:
                result[task][rec["source_sha256"]] = rec["source"]
    return result


def summarize(scores, studies, audit):
    sources = method_sources(studies)
    if audit.keys() != sources.keys() or any(
        audit[t].keys() != codes.keys() for t, codes in sources.items()
    ):
        raise ValueError("method audit does not cover the returned sources exactly")
    for decisions in audit.values():
        for d in decisions.values():
            if type(d["meets"]) is not bool or not d["reason"].strip():
                raise ValueError("method assessment lacks a decision or reason")
    records = {k: r for study in studies for k, r in study["records"].items()}
    by_policy = {}
    for task, data in scores.items():
        rows = data["candidates"]

        solves = {
            name
            for name, row in rows.items()
            if name != "parent"
            and row["output_solved"]
            and (
                task not in audit
                or audit[task][records[row["request"]]["source_sha256"]]["meets"]
            )
        }
        paths = {
            **data["policies"],
            **{
                "direct/" + family: {
                    "selected": "first/" + family,
                    "calls": ["first/" + family],
                }
                for family in ("llama", "qwen")
            },
        }
        for name, path in paths.items():
            selected = path["selected"]
            final = rows[selected]
            calls = path["calls"]
            pool = list(calls)
            parts = name.split("/")
            if len(parts) == 3 and parts[1] == "blind":
                pool = ["first/" + parts[0], "second/" + parts[-1]]
            entry = by_policy.setdefault(
                name,
                {
                    "solves": [],
                    "oracle": [],
                    "output_solves": [],
                    "public_false_accepts": [],
                    "calls": 0,
                    "held_upstream": 0,
                    "transfer": 0,
                    "input_tokens": 0,
                    "output_tokens": 0,
                },
            )
            if selected in solves:
                entry["solves"].append(task)
            if solves.intersection(pool):
                entry["oracle"].append(task)
            if final["output_solved"]:
                entry["output_solves"].append(task)
            if (
                selected != "parent"
                and all(final["checks"].values())
                and selected not in solves
            ):
                entry["public_false_accepts"].append(task)
            entry["calls"] += len(calls)
            entry["held_upstream"] += final["held_upstream_passed"]
            entry["transfer"] += final["transfer_passed"]
            for k in ("input_tokens", "output_tokens"):
                receipt_key = "prompt_tokens" if k == "input_tokens" else k
                entry[k] += sum(rows[label][receipt_key] for label in calls)
    return by_policy


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--blind-sources",
        action="store_true",
        help="Display only anonymous implementations for the method audit.",
    )
    a = p.parse_args()

    def read(path):
        return json.loads(Path(HERE / path).read_bytes())

    studies = [read(f) for f in ("blind-results.json", "feedback-results.json")]
    result = (
        method_sources(studies)
        if a.blind_sources
        else summarize(read("scores.json"), studies, read("method-audit.json"))
    )
    print(json.dumps(result, sort_keys=True, indent=2))
