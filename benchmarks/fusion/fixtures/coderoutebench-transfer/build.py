"""Project released CodeRouteBench metadata to a compact, text-free replay fixture."""

import argparse
import hashlib
import json
import math
from pathlib import Path


HERE = Path(__file__).resolve().parent
SOURCES = json.loads((HERE / "sources.json").read_bytes())
MODELS = SOURCES["candidates"] + [SOURCES["reference"]]
SEEDS = ("137", "419", "727", "1013", "2029")
CATEGORIES = {"DocumentationAndCommunication", "ProgramComprehension", "Refactoring"}
COLUMNS = ["sample_id", "category", "secondary_categories", "acceptability", "generation_cost", "is_anomaly"]


def build(records, splits):
    if len(records) != 2000 or len({r["sample_id"] for r in records}) != len(records) or set(splits) != set(SEEDS):
        raise ValueError("unexpected release or split set")
    test_sets = {}
    for seed, split in splits.items():
        train, test = split["train"], split["test"]
        if sorted(train + test) != list(range(len(records))):
            raise ValueError("overlapping or incomplete author split")
        test_sets[seed] = set(test)
    table = []
    for index, r in enumerate(records):
        if r["category"] not in CATEGORIES or "SecurityAndCompliance" in r["secondary_categories"]:
            continue
        labels, costs = r["acceptability"], r["generation_cost"]
        if (r["is_anomaly"] != 0 or set(labels) != set(MODELS) or set(costs) != set(MODELS)
                or labels[SOURCES["reference"]] != 1
                or not all(type(x) is int and x in (0, 1) for x in labels.values())
                or not all(type(x) in (float, int) and math.isfinite(x) and x >= 0 for x in costs.values())):
            raise ValueError("invalid released label or generation cost")
        table.append({"id": hashlib.sha256(r["sample_id"].encode()).hexdigest(), "domain": r["category"],
                      "accepts": [labels[m] for m in MODELS], "costs": [costs[m] for m in MODELS],
                      "test_seeds": [seed for seed in SEEDS if index in test_sets[seed]]})
    if len(table) != 496:
        raise ValueError("wrong scoped cohort")
    return table


def save(rows, target):
    with target.open("w") as stream:
        for row in rows:
            stream.write(json.dumps(row, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    import pyarrow.parquet as pq

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source_dir", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    for name in ("0000.parquet", "split_indices.json"):
        if hashlib.sha256((args.source_dir / name).read_bytes()).hexdigest() != SOURCES["files"][name]["sha256"]:
            raise ValueError(f"digest mismatch: {name}")
    records = pq.read_table(args.source_dir / "0000.parquet", columns=COLUMNS).to_pylist()
    save(build(records, json.loads((args.source_dir / "split_indices.json").read_bytes())), args.output)
