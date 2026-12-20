"""Run or replay example-checked model repairs on the pinned DataBench snapshots."""
import argparse
from contextlib import nullcontext
import hashlib
import json
from pathlib import Path
import re

from claim_review import LLAMA, QWEN, compact
from databench_source import CASES, prepare
from query_repair import answer_key, attempt, feedback, request
from tabfact_sample import cache_writer

PUBLISHED = Path(__file__).with_name("databench-query-observations.json")
PANEL = "c26a23c3a0f02f446ee73d14e989f386beb7bb053a7406b2f33482b19d213ff0"
MODELS = {"primary": QWEN, "self_repair": QWEN, "large": LLAMA, "peer_repair": LLAMA}


def hash_value(value):
    return hashlib.sha256(compact(value).encode()).hexdigest()


def collect(cases, root, cache, live):
    if hash_value(cases) != CASES:
        raise ValueError("unexpected input manifest")
    results = {c["id"]: {} for c in cases}
    with cache_writer(cache) if live else nullcontext():
        for stage, model in MODELS.items():
            correction = stage in ("self_repair", "peer_repair")
            ordered = sorted(cases, key=lambda c: hashlib.sha256(("repair-order/" + c["id"]).encode()).digest()) if correction else cases
            for c in ordered:
                stages = results[c["id"]]
                if correction and stages["primary"]["passes"]:
                    continue
                hint = feedback(stages["primary"]) if correction else None
                db = root / "db" / c["dataset"]
                paths = {"sample": db / "sample.sqlite", "full": db / "all.sqlite"}
                stages[stage] = attempt(c, paths, request(c, model, hint), cache, live)
    return results


def answer_digest(c, value):
    return hash_value([c["id"], answer_key(c["type"], value)])


def predicted_rows(cases, sealed):
    rows = []
    for c in cases:
        stages = {}
        for k, record in sealed[c["id"]].items():
            stages[k] = {**record["usage"], "sql_digest": hash_value(record["sql"]), "alias": record["relation"] != "records"}
            for view in ("sample", "full"):
                answer = record[view]
                stages[k][view] = answer_digest(c, answer["value"]) if answer["status"] == "ok" else None
        rows.append({"id": c["id"], "split": c["split"], "type": c["type"], "stages": stages,
                     "example": answer_digest(c, c["example"])})
    return rows


def project(cases, sealed, root, published=None):
    rows = predicted_rows(cases, sealed)
    if published is not None:
        projections = [{k: v for k, v in row.items() if k != "target"} for row in published]
        if projections != rows:
            raise ValueError("native replay differs from published predictions")
    import pyarrow.parquet as pq
    truth = {name: pq.read_table(root / "data" / name / "qa.parquet", columns=["answer"])["answer"].to_pylist()
             for name in {c["dataset"] for c in cases}}
    for row, c in zip(rows, cases, strict=True):
        row["target"] = answer_digest(c, truth[c["dataset"]][c["index"]])
    return rows


def passes(stage, row):
    return stage["full"] is not None and stage["sample"] == row["example"]


def choices(row):
    stages = row["stages"]
    first = stages["primary"]
    needs_repair = not passes(first, row)
    expected = set(MODELS) if needs_repair else {"primary", "large"}
    if set(stages) != expected:
        raise ValueError("missing or unexpected stage for the example check")
    policies = {"copy": (row["example"], []), "primary": (first["full"], [first]),
                "large": (stages["large"]["full"], [stages["large"]])}
    for name, second in [("self_repair", "self_repair"), ("peer_repair", "peer_repair"),
                         ("independent", "large")]:
        calls = [first]
        chosen = first
        if needs_repair:
            calls.append(stages[second])
            if passes(stages[second], row):
                chosen = stages[second]
        policies[name] = (chosen["full"], calls)
    return policies


def summarize(rows):
    stats = {}
    comparisons = {"self_repair": [0, 0], "primary": [0, 0], "large": [0, 0], "independent": [0, 0]}
    triggered = 0
    passed_but_wrong = failed_but_right = 0
    pair = dict(both=0, primary_only=0, large_only=0, neither=0, untriggered_large_only=0)
    for row in rows:
        chosen = choices(row)
        needs_repair = "self_repair" in row["stages"]
        triggered += int(needs_repair)
        originally_right = row["stages"]["primary"]["full"] == row["target"]
        passed_but_wrong += int(not needs_repair and not originally_right)
        failed_but_right += int(needs_repair and originally_right)
        correct = {}
        for name, (answer, calls) in chosen.items():
            right = answer == row["target"]
            correct[name] = right
            totals = stats.setdefault(name, dict(correct=0, calls=0, input=0, output=0, native_ns=0))
            totals["correct"] += int(right)
            totals["calls"] += len(calls)
            for key in ("input", "output", "native_ns"):
                totals[key] += sum(c[key] for c in calls)
        category = {(True, True): "both", (True, False): "primary_only",
                    (False, True): "large_only", (False, False): "neither"}[correct["primary"], correct["large"]]
        pair[category] += 1
        pair["untriggered_large_only"] += int(category == "large_only" and not needs_repair)
        for name, count in comparisons.items():
            count[0] += int(correct["peer_repair"] and not correct[name])
            count[1] += int(correct[name] and not correct["peer_repair"])
    return {"questions": len(rows), "triggered": triggered, "passed_but_wrong": passed_but_wrong,
            "failed_but_right": failed_but_right, "direct_pair": pair, "policies": stats, "peer_rescues_harms": comparisons}


def score(rows):
    if hash_value([[r["id"], r["split"], r["type"]] for r in rows]) != PANEL:
        raise ValueError("expected the 60 frozen questions in panel order")
    for row in rows:
        keys = [row["example"], row["target"]]
        for stage in row["stages"].values():
            keys.extend([stage["request"], stage["sql_digest"]])
            keys.extend(stage[v] for v in ("sample", "full") if stage[v] is not None)
            if any(type(stage[k]) is not int or stage[k] < 0 for k in ("input", "output", "native_ns")):
                raise ValueError("invalid native usage")
        if any(not isinstance(k, str) or not re.fullmatch(r"[a-f0-9]{64}", k) for k in keys):
            raise ValueError("invalid projected digest")
    report = {}
    for split in ("dev", "confirm"):
        group = [r for r in rows if r["split"] == split]
        if len(group) != 30:
            raise ValueError("expected 30 questions per split")
        report[split] = summarize(group)
        report[split + "_changed"] = summarize([r for r in group if r["target"] != r["example"]])
    datasets = sorted({r["id"].split("/")[0] for r in rows})
    report["tables"] = {d: summarize([r for r in rows if r["id"].split("/")[0] == d]) for d in datasets}
    return report


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("mode", choices=["score", "verify", "predict", "grade"])
    ap.add_argument("--root", type=Path)
    ap.add_argument("--receipts", type=Path)
    ap.add_argument("--predictions", type=Path)
    ap.add_argument("--observations", type=Path, default=PUBLISHED, help="graded projections for score mode")
    ap.add_argument("--run-local", action="store_true", help="allow missing native requests in predict mode")
    args = ap.parse_args()
    if args.run_local and args.mode != "predict":
        ap.error("only predict mode can run new inference")
    if args.mode == "score":
        print(compact(score(json.loads(args.observations.read_bytes()))))
        return
    if args.root is None or args.receipts is None:
        ap.error("provide --root and --receipts for a source replay")
    cases = prepare(args.root)
    sealed = collect(cases, args.root, args.receipts, args.run_local)
    if args.mode == "predict":
        print(compact(sealed))
        return
    if args.mode == "grade" and (args.predictions is None or json.loads(args.predictions.read_bytes()) != sealed):
        raise ValueError("sealed predictions must match the complete offline receipt replay")
    published = None
    if args.mode == "verify":
        published = json.loads(PUBLISHED.read_bytes())
        score(published)
    observed = project(cases, sealed, args.root, published)
    if args.mode == "grade":
        print(compact(observed))
        return
    if observed != published:
        raise ValueError("replayed native outputs or source labels differ from the published study")
    print(compact(score(observed)))


if __name__ == "__main__":
    main()
