"""Recheck the table evidence comparison on fresh pages with corroborated labels."""
import argparse
from contextlib import nullcontext
import hashlib
from itertools import permutations
import json
from pathlib import Path
import re

from claim_review import LLAMA, QWEN, all_column_evidence, cell_evidence, compact, final_request, first_request
from tabfact_bench import annotation_tokens, label_cases, native_call, paired, policy_scores
from tabfact_sample import TOPIC, cache_writer, digest, sample, source
from table_witness import context_id, validate_table

CASES = "ce12dbfd9111f3a75fd8f45e4f77b3f875603652198f68a5d0836fdaf86b9051"
PUBLISHED = Path(__file__).with_name("tabfact-transfer-observations.json")
POLICIES = {"bare": ["bare"], "column_stats": ["column_stats"], "qwen": ["qwen"],
            "qwen_review": ["qwen", "qwen_review"]}


def order(*parts):
    return hashlib.sha256(compact(["clawrouter-tabfact-confirm-v1", *parts]).encode()).hexdigest()


def corroborated(annotations, key, positive, negative):
    matches = {}
    for corpus in annotations:
        if key in corpus:
            texts, labels, _ = corpus[key]
            for text, label in zip(texts, labels, strict=True):
                matches.setdefault(tuple(annotation_tokens(text)), set()).add(label)
    return (matches.get(tuple(annotation_tokens(positive))) == {1} and
            matches.get(tuple(annotation_tokens(negative))) == {0})


def fits(context):
    table = context["table"]
    largest = sorted(range(1, len(table)), key=lambda i: len(compact([i, table[i]]).encode()), reverse=True)[:3]
    try:
        first_request(context, QWEN)
        final_request(context, None, LLAMA)
        final_request(context, all_column_evidence(context), LLAMA)
        for col in range(1, len(table[0]) + 1):
            final_request(context, cell_evidence(context, {"rows": largest, "column": col}), LLAMA)
    except ValueError:
        return False
    return True


def select(cache):
    used = {r["context"]["title"] for r in sample(cache)}
    titles = json.loads(source(cache, "data/table_to_page.json"))
    test = set(json.loads(source(cache, "data/test_id.json")))
    annotations = [json.loads(source(cache, f"collected_data/r{n}_training_all.json")) for n in (1, 2)]
    pairs = json.loads(source(cache, "pairwise_data/all_positive_negative_pairs.json"))
    candidates = []
    for key, pos, neg in pairs:
        if (key not in test or key not in titles or not re.fullmatch(r"[0-9]+-[0-9]+-[0-9]+\.html\.csv", key)
                or not pos.strip() or not neg.strip() or pos == neg or max(len(pos), len(neg)) > 240):
            continue
        title = titles[key][0]
        if title not in used and TOPIC.search(title) and corroborated(annotations, key, pos, neg):
            candidates.append((order(key, *sorted([pos, neg])), key, pos, neg, title))
    cases = []
    for _, key, pos, neg, title in sorted(candidates):
        if title in used:
            continue
        table = [line.split("#") for line in source(cache, "data/all_csv/" + key).splitlines()]
        try:
            validate_table(table)
        except ValueError:
            continue
        if not (3 <= len(table) <= 61 and 2 <= len(table[0]) <= 12 and len(json.dumps(table, ensure_ascii=False)) <= 5000):
            continue
        pair = [{"id": digest(key, text), "source": key, "context": {"title": title, "question": text, "table": table}}
                for text in sorted([pos, neg])]
        if all(fits(r["context"]) for r in pair):
            cases.extend(pair)
            used.add(title)
        if len(cases) == 48:
            break
    cases.sort(key=lambda r: order(r["id"]))
    if hashlib.sha256(compact(cases).encode()).hexdigest() != CASES:
        raise ValueError("source selection differs from the frozen transfer cases")
    return cases


def collect(cases, receipts, live):
    predictions, audits = [], []
    for c in cases:
        first, rec = native_call(first_request(c["context"], QWEN), receipts, live)
        audits.append(cell_evidence(c["context"], first))
        predictions.append({"id": c["id"], "table": c["source"], "context_id": context_id(c["context"]),
                            "stages": {"qwen": rec}})
    orders = list(permutations(("bare", "column_stats", "qwen_review")))
    for i, c in enumerate(cases):
        views = {"bare": None, "column_stats": all_column_evidence(c["context"]), "qwen_review": audits[i]}
        for name in orders[i % len(orders)]:
            _, rec = native_call(final_request(c["context"], views[name], LLAMA), receipts, live)
            predictions[i]["stages"][name] = rec
    return predictions


def score(rows):
    if len(rows) != 48 or len({r["table"] for r in rows}) != 24:
        raise ValueError("expected 24 complete transfer pages")
    if any(r["source_check"] not in ("exact", "token_match") for r in rows):
        raise ValueError("uncorroborated transfer label")
    policies = policy_scores(rows, POLICIES)
    comparison = {}
    for baseline in ("bare", "qwen_review"):
        changes = [(r["stages"][baseline]["verdict"] == r["gold"],
                    r["stages"]["column_stats"]["verdict"] == r["gold"]) for r in rows]
        comparison[baseline] = {"claims_rescued": changes.count((False, True)), "claims_harmed": changes.count((True, False)),
                                "pages": paired(rows, baseline, "column_stats")}
    return {"native_calls": len({rec["request"] for r in rows for rec in r["stages"].values()}),
            "policies": policies, "column_stats_vs": comparison}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("mode", choices=["score", "verify", "replicate"])
    ap.add_argument("--sources", type=Path)
    ap.add_argument("--receipts", type=Path)
    args = ap.parse_args()
    if args.mode == "score":
        print(compact(score(json.loads(PUBLISHED.read_bytes()))))
        return
    if args.sources is None or args.receipts is None:
        ap.error("supply --sources and --receipts for a source replay")
    cases = select(args.sources)
    live = args.mode == "replicate"
    with cache_writer(args.receipts) if live else nullcontext():
        predictions = collect(cases, args.receipts, live)
    labels = label_cases(cases, args.sources)
    observed = [{**r, **labels[r["id"]]} for r in predictions]
    if not live and observed != json.loads(PUBLISHED.read_bytes()):
        raise ValueError("native replay differs from the published receipts or labels")
    print(compact(score(observed)))


if __name__ == "__main__":
    main()
