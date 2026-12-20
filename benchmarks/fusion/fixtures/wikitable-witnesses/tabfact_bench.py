"""Replay blinded table reviews, or score a sealed set of native predictions."""
import argparse
from contextlib import nullcontext
import hashlib
import json
from math import comb
from pathlib import Path
import re
import time
from urllib.request import urlopen

from claim_review import LLAMA, QWEN, all_column_evidence, cell_evidence, compact, final_request, first_request, invoke, parsed, verdict
from table_witness import context_id
from tabfact_sample import CASES_SHA256, cache_writer, digest, source

STAGES = ("qwen", "llama", "bare", "column_stats", "qwen_review", "llama_review")
POLICIES = {"qwen": ["qwen"], "llama": ["llama"], "bare": ["bare"], "column_stats": ["column_stats"],
            "qwen_review": ["qwen", "qwen_review"], "llama_review": ["llama", "llama_review"]}


MANIFESTS = {LLAMA: "a6eb4748fd2990ad2952b2335a95a7f952d1a06119a0aa6a2df6cd052a93a3fa",
             QWEN: "ca06e9e4087c714d44355bf954099187890e63084b4a632b8e9956c4b9492074"}


def verify_installed(model):
    with urlopen("http://127.0.0.1:11434/api/tags", timeout=10) as response:
        tags = {r["name"]: r["digest"] for r in json.load(response)["models"]}
    if tags.get(model) != MANIFESTS[model]:
        raise ValueError("local model digest differs from the frozen benchmark: " + model)


def native_call(body, cache, allow_inference):
    key = hashlib.sha256(compact(body).encode()).hexdigest()
    dest = cache / (key + ".json")
    if not dest.exists():
        if not allow_inference:
            raise ValueError("missing native receipt for " + key)
        verify_installed(body["model"])
        start = time.monotonic()
        response = invoke(body)
        parsed(response, body["model"])
        wall = time.monotonic() - start
        verify_installed(body["model"])
        record = {"key": key, "native": response, "wall": wall, "manifest": MANIFESTS[body["model"]]}
        temp = dest.with_suffix(".partial")
        temp.write_text(compact(record))
        temp.replace(dest)
    receipt = json.loads(dest.read_bytes())
    if receipt["key"] != key or receipt.get("manifest") != MANIFESTS[body["model"]]:
        raise ValueError("receipt does not match the request and pinned model digest")
    response = receipt["native"]
    value = parsed(response, body["model"])
    return value, {"request": key, "verdict": verdict(value, scout="column" in body["format"]["properties"]), "input": response["prompt_eval_count"],
                   "output": response["eval_count"], "native_ns": response["total_duration"]}


def predict(cases, cache, allow_inference):
    with cache_writer(cache) if allow_inference else nullcontext():
        return collect(cases, cache, allow_inference)


def collect(cases, cache, allow_inference):
    rows = {c["id"]: {"id": c["id"], "table": c["source"], "context_id": context_id(c["context"]),
                      "stages": {}} for c in cases}
    audits = {}
    for name, model in [("qwen", QWEN), ("llama", LLAMA)]:
        for c in cases:
            value, rec = native_call(first_request(c["context"], model), cache, allow_inference)
            rows[c["id"]]["stages"][name] = rec
            audits[c["id"], name] = cell_evidence(c["context"], value)
    for c in cases:
        order = ["qwen", "llama"] if int(c["id"], 16) % 2 else ["llama", "qwen"]
        views = [(arm + "_review", audits[c["id"], arm]) for arm in order]
        views.extend([("bare", None), ("column_stats", all_column_evidence(c["context"]))])
        for name, evidence in views:
            _, rec = native_call(final_request(c["context"], evidence, LLAMA), cache, allow_inference)
            rows[c["id"]]["stages"][name] = rec
    return list(rows.values())


def frozen_cases(path):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != CASES_SHA256:
        raise ValueError("case manifest differs from the frozen 48 claims")
    return json.loads(data)


def validate_stages(predictions, stages=STAGES):
    for row in predictions:
        if set(row["stages"]) != set(stages):
            raise ValueError("missing or unexpected prediction stage")
        for call in row["stages"].values():
            key = call.get("request")
            if (not isinstance(key, str) or len(key) != 64 or any(ch not in "0123456789abcdef" for ch in key)
                    or call["verdict"] not in ("true", "false", None)
                    or any(type(call[k]) is not int or call[k] < 0 for k in ("input", "output", "native_ns"))):
                raise ValueError("invalid projected native receipt")


def annotation_tokens(text):
    return re.findall(r"\w+|[^\w\s]", text.strip().removesuffix("."))


def label_cases(cases, cache):
    # The released pairs give positive then negative claims. Raw crowdsourced
    # annotations corroborate some, but do not contain every released paraphrase.
    pairs = json.loads(source(cache, "pairwise_data/all_positive_negative_pairs.json"))
    members = {(digest(key, pos), digest(key, neg)) for key, pos, neg in pairs}
    selected = {}
    for c in cases:
        selected.setdefault(c["source"], set()).add(c["id"])
    references = {}
    for ids in selected.values():
        matched = [(pos, neg) for pos, neg in members if {pos, neg} == ids]
        if len(matched) != 1:
            raise ValueError("expected one unambiguous released contrast pair per table")
        pos, neg = matched[0]
        references.update({pos: "true", neg: "false"})

    annotations = [json.loads(source(cache, f"collected_data/r{n}_training_all.json")) for n in (1, 2)]
    result = {}
    for c in cases:
        text, key = c["context"]["question"], c["source"]
        claim_tokens = annotation_tokens(text)
        exact, token_matches = set(), set()
        for data in annotations:
            if key not in data:
                continue
            statements, labels, _ = data[key]
            for statement, label in zip(statements, labels, strict=True):
                if claim_tokens != annotation_tokens(statement):
                    continue
                if label not in (0, 1):
                    raise ValueError("unexpected source label")
                token_matches.add("true" if label else "false")
                if statement == text:
                    exact.add("true" if label else "false")
        expected = references[c["id"]]
        if token_matches - {expected}:
            raise ValueError("conflicting raw label for released contrast pair")
        check = "exact" if exact else "token_match" if token_matches else "pair_only"
        result[c["id"]] = {"gold": expected, "source_check": check}
    return result

def paired(rows, base, arm):
    # One unit per distinct source table. Both contrast claims must be correct.
    tables = {}
    for row in rows:
        tables.setdefault(row["table"], []).append(row)
    if any(len(pair) != 2 or {r["gold"] for r in pair} != {"true", "false"} for pair in tables.values()):
        raise ValueError("expected one positive and one negative observation per table")
    rescue = harm = 0
    for pair in tables.values():
        b, a = (all(r["stages"][p]["verdict"] == r["gold"] for r in pair) for p in (base, arm))
        rescue += int(a and not b)
        harm += int(b and not a)
    n = rescue + harm
    p = min(1, 2 * sum(comb(n, j) for j in range(min(rescue, harm) + 1)) / 2**n)
    return {"rescued": rescue, "harmed": harm, "two_sided_p": p}


def policy_scores(rows, policies):
    validate_stages(rows, policies)
    if not rows or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("empty or duplicated prediction IDs")
    stats = {}
    for policy, stages in policies.items():
        correct = [r for r in rows if r["stages"][policy]["verdict"] == r["gold"]]
        counts = {}
        for r in correct:
            counts[r["table"]] = counts.get(r["table"], 0) + 1
        stats[policy] = {"claims": len(correct), "pairs": sum(n == 2 for n in counts.values()),
                         **{k: sum(r["stages"][s][k] for r in rows for s in stages)
                            for k in ("input", "output", "native_ns")}}
    return stats


def scores(rows):
    stats = policy_scores(rows, POLICIES)
    keys = {r["stages"][s]["request"] for r in rows for s in STAGES}
    agreements = [r for r in rows if r["stages"]["qwen"]["verdict"] is not None and
                  r["stages"]["qwen"]["verdict"] == r["stages"]["llama"]["verdict"]]
    common_errors = [r for r in agreements if r["stages"]["llama"]["verdict"] != r["gold"]]
    return {"native_calls": len(keys), "policies": stats, "primary": paired(rows, "llama_review", "qwen_review"),
            "initial_agreements": len(agreements), "initial_shared_errors": len(common_errors),
            "either_scout_correct": sum(any(r["stages"][s]["verdict"] == r["gold"] for s in ("qwen", "llama"))
                                        for r in rows),
            "shared_errors_recovered": {s: sum(r["stages"][s]["verdict"] == r["gold"] for r in common_errors)
                                        for s in ("bare", "column_stats", "llama_review", "qwen_review")}}


def report(rows):
    unconfirmed = {r["table"] for r in rows if r["source_check"] == "pair_only"}
    corroborated = [r for r in rows if r["table"] not in unconfirmed]
    return {"all": scores(rows), "corroborated_claims_on_complete_pages": len(corroborated),
            "corroborated": scores(corroborated) if corroborated else None}


def join_labels(cases, predictions, sources, receipts):
    validate_stages(predictions)
    if predictions != predict(cases, receipts, allow_inference=False):
        raise ValueError("predictions do not match the native stages on the frozen cases")
    gold = label_cases(cases, sources)
    return [{**row, **gold[row["id"]]} for row in predictions]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    modes = ap.add_subparsers(dest="mode", required=True)
    run = modes.add_parser("predict")
    run.add_argument("cases", type=Path)
    run.add_argument("receipts", type=Path)
    run.add_argument("--run-local", action="store_true", help="allow missing requests to run on local Ollama")
    label = modes.add_parser("label")
    for arg in ("cases", "predictions", "sources", "receipts"):
        label.add_argument(arg, type=Path)
    summary = modes.add_parser("score")
    summary.add_argument("observations", type=Path)
    args = ap.parse_args()
    if args.mode == "predict":
        result = predict(frozen_cases(args.cases), args.receipts, args.run_local)
    elif args.mode == "label":
        result = join_labels(frozen_cases(args.cases), json.loads(args.predictions.read_bytes()),
                             args.sources, args.receipts)
    else:
        result = report(json.loads(args.observations.read_bytes()))
    print(compact(result))


if __name__ == "__main__":
    main()
