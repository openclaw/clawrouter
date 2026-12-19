"""Project paired human grades and independent evaluator preferences, without translation text."""
import argparse
import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path
from statistics import mean

DIGEST = "a61675552cebb68fb8303cf08a23fbec31e5bb4e0bd26a1fdee1a9bfafc2fb7a"
PREFIX = "official_###_eng_Latn_###_"
DOMAINS = ("software", "news", "speech", "social")
PAIRS = (("GPT 5.5", "Gemini 3.1 Pro"), ("GPT OSS 120B", "GPT 5.5"),
         ("Wayfinder", "GPT 5.5"), ("Wayfinder", "Gemini 3.1 Pro"))
COLUMNS = {"comet": "baseline__task2__873002__predictions",
           "sol": "baseline__task1__gpt_56_sol_medium_no_ref_task1__predictions",
           "terra": "baseline__task1__gpt56_terra_no_ref_task1__predictions"}


def preference(scores, a, b):
    x, y = scores.get(a), scores.get(b)
    if not all(type(v) in (float, int) and math.isfinite(v) for v in (x, y)):
        return None
    return (y > x) - (x > y)


def grades(records, a, b):
    scores, seen = [], set()
    for visit in records:
        for screen in visit["screens"]:
            x, y = (screen["task2_pred"].get(name) for name in (a, b))
            if None in (x, y):
                continue
            identity = screen["screen_id"], screen["annotator_id"]
            if identity in seen or not all(type(v) in (float, int) and 0 <= v <= 100 for v in (x, y)):
                raise ValueError("duplicate screen or invalid grade")
            seen.add(identity)
            scores.append((x, y))
    return [mean(v) for v in zip(*scores, strict=True)] if scores else None, len(scores)


def official_rows(pqfile):
    for i in range(pqfile.num_row_groups):
        stats = pqfile.metadata.row_group(i).column(0).statistics
        if stats and (stats.max < PREFIX or stats.min >= PREFIX + "\uffff"):
            continue
        keys = pqfile.read_row_group(i, columns=["item_id"]).column(0).to_pylist()
        indexes = [j for j, k in enumerate(keys) if k.startswith(PREFIX) and k.split("_###_")[3] in DOMAINS]
        if indexes:
            cols = ["item_id", "hyps", "ground_truth__record", *COLUMNS.values()]
            yield from pqfile.read_row_group(i, columns=cols).take(indexes).to_pylist()


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def project(rows):
    cases, seen = [], set()
    coverage = defaultdict(dict)
    for row in rows:
        item = row["item_id"]
        if item in seen:
            raise ValueError("duplicate item")
        seen.add(item)
        _, _, lang, domain, family, _ = item.split("_###_")
        outputs = json.loads(row["hyps"])
        predictions = {}
        for key, column in COLUMNS.items():
            if domain == "social" and key == "terra":
                continue  # Reserved transfer used only COMET and Sol.
            records = json.loads(row[column]) if row[column] else []
            if len(records) > 1:
                raise ValueError("ambiguous archived baseline")
            predictions[key] = (records[0].get("task2_pred") or {}) if records else {}
        for i, (a, b) in enumerate(PAIRS):
            external = i >= 2
            if external and domain != "software":
                continue
            counts = coverage[domain].setdefault(str(i), {"items": 0, "covered": 0, "equal": 0, "matched_items": 0,
                                                      "matched_screens": 0, "judges": {}})
            counts["items"] += 1
            left, right = outputs.get(a), outputs.get(b)
            if not all(isinstance(t, str) and t.strip() for t in (left, right)):
                continue
            counts["covered"] += 1
            counts["equal"] += left == right
            votes = {}
            if not external:
                for judge, scores in predictions.items():
                    vote = preference(scores, a, b)
                    votes[judge] = vote
                    tally = counts["judges"].setdefault(judge, {"first": 0, "tie": 0, "peer": 0, "missing": 0})
                    tally[{-1: "first", 0: "tie", 1: "peer", None: "missing"}[vote]] += 1
            # Seal the deployable preferences before reading the separate human screen.
            rating, n = grades(json.loads(row["ground_truth__record"]) if row["ground_truth__record"] else [], a, b)
            if rating is not None:
                counts["matched_items"] += 1
                counts["matched_screens"] += n
                cases.append({"id": digest(item), "domain": domain, "pair": i, "family": digest(family), "lang": lang,
                              "grades": rating, "screens": n, "equal": left == right, "votes": votes})
    return sorted(cases, key=lambda c: (c["domain"], c["pair"], c["id"])), coverage


if __name__ == "__main__":
    import pyarrow.parquet as pq
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("grand", type=Path)
    cli.add_argument("out", type=Path)
    args = cli.parse_args()
    with args.grand.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != DIGEST:
            raise ValueError("wrong WMT release")
    cases, coverage = project(official_rows(pq.ParquetFile(args.grand)))
    (args.out / "cases.jsonl").write_text("".join(json.dumps(c, separators=(",", ":")) + "\n" for c in cases))
    (args.out / "coverage.json").write_text(json.dumps(coverage, indent=2, sort_keys=True) + "\n")
