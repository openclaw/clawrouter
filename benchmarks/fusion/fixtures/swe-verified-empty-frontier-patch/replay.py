"""Plan a fallback from the submitted patch size; grade the plan against pinned frontier runs."""
import argparse
import csv
from decimal import Decimal
import hashlib
import io
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def checked_bytes(path, sha):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != sha:
        raise ValueError(f"unexpected digest for {path.name}")
    return data


def read_sizes(pins):
    data = checked_bytes(HERE / "patch-sizes.tsv", pins["sizes"])
    sizes = {}
    for row in csv.DictReader(io.StringIO(data.decode()), delimiter="\t"):
        task, size = row["instance_id"], int(row["patch_bytes"])
        if not task or task in sizes or size < 0:
            raise ValueError("invalid patch size record")
        sizes[task] = size
    if len(sizes) != 500:
        raise ValueError("incomplete patch inventory")
    return sizes


def check_inventory(sizes, entries):
    prefix = "bash-only/20260217_mini-v2.0.0_claude-4-6-opus/logs/"
    keys = {prefix + task + "/patch.diff": size for task, size in sizes.items()}
    seen = set()
    for key, size in entries:
        if key in seen or key not in keys or type(size) is not int or keys[key] != size:
            raise ValueError("unexpected public patch object or size")
        seen.add(key)
    if seen != keys.keys():
        raise ValueError("incomplete public patch listing")


def plan(sizes):
    # Every value describes a present submission artifact. Unknown sizes cannot trigger a fallback.
    return sorted(task for task, size in sizes.items() if size == 0)


def training(task):
    return int.from_bytes(hashlib.sha256(("fusion-pool-v1:" + task).encode()).digest(), "big") % 10 < 6


def grade(tasks, fallback, opus, gpt):
    switched = fallback.intersection(tasks)
    original = sum(opus[t]["resolved"] for t in tasks)
    recovered = sum(gpt[t]["resolved"] and not opus[t]["resolved"] for t in switched)
    lost = sum(opus[t]["resolved"] and not gpt[t]["resolved"] for t in switched)
    direct_cost = sum((opus[t]["cost"] for t in tasks), Decimal(0))
    extra_cost = sum((gpt[t]["cost"] for t in switched), Decimal(0))
    return {"issues": len(tasks), "fallbackCalls": len(switched), "opusSolved": original,
            "delivered": original + recovered - lost, "recovered": recovered, "lost": lost,
            "opusSolvedWithEmptyPatch": sum(opus[t]["resolved"] for t in switched),
            "historicalOpusUSD": str(direct_cost.quantize(Decimal(".000001"))),
            "historicalExtraUSD": str(extra_cost.quantize(Decimal(".000001"))),
            "historicalTotalUSD": str((direct_cost + extra_cost).quantize(Decimal(".000001")))}


def replay(sizes, fallback, opus, gpt):
    if sizes.keys() != opus.keys() or sizes.keys() != gpt.keys():
        raise ValueError("missing or unpaired outcome")
    for rows in (opus, gpt):
        if any(type(r["resolved"]) is not bool or r["cost"] < 0 for r in rows.values()):
            raise ValueError("invalid outcome or cost")
    return {name: grade(ids, fallback, opus, gpt) for name, ids in [
        ("all", list(sizes)), ("train", [t for t in sizes if training(t)]),
        ("test", [t for t in sizes if not training(t)]),
    ]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("plan", help="emit the exact fallback list using only public artifact lengths")
    check = commands.add_parser("check-inventory", help="compare the snapshot with public S3 object metadata")
    check.add_argument("listing", type=Path)
    score = commands.add_parser("score", help="evaluate the frozen routing choices")
    score.add_argument("opus", type=Path)
    score.add_argument("gpt", type=Path)
    args = parser.parse_args()
    pins = json.loads((HERE / "pins.json").read_text())
    sizes = read_sizes(pins)
    selected = plan(sizes)
    if args.command == "check-inventory":
        check_inventory(sizes, json.loads(args.listing.read_text()))
        print(f"{len(sizes)} published patch sizes match")
    elif args.command == "plan":
        print(json.dumps({"fallback": selected}, indent=2))
    else:
        opus = json.loads(checked_bytes(args.opus, pins["opus"]), parse_float=Decimal)
        gpt = json.loads(checked_bytes(args.gpt, pins["gpt"]), parse_float=Decimal)
        results = replay(sizes, set(selected), opus, gpt)
        if results != json.loads((HERE / "expected.json").read_text()):
            raise ValueError("observed scores differ from the recorded run")
        print(json.dumps(results, indent=2))
