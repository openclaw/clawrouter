"""Compare corpus and model-assisted name repair on original and deliberately altered queries."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from find_list_sources import (
    adjacent_vocabulary,
    missing_names,
    name_contexts,
    needs_rewrite,
    repair_query,
)
from qampari import (
    FAMILIES,
    TOPIC,
    cost,
    hashed,
    mentions,
    norm,
    subjects,
)
from retrieval_coverage import PassageIndex, panels, parse_rewrite, rewrite_request
from synthesize import checked_run, key


def proof_set(item):
    return {
        p["proof_text"] for p in item["proof"] if 30 <= len(p["proof_text"]) <= 1300
    }


def panel(data):
    reserved = set()
    seen_questions = set()
    indexes = {}
    pool = []
    for split, (rows, prior) in data.items():
        used = {qid for qid, *_ in prior}
        indexes[split] = PassageIndex(
            p for r in rows for a in r["answer_list"] for p in proof_set(a) if p.strip()
        )
        for r in rows:
            if r["qid"] in used:
                reserved.update(subjects(r))
                seen_questions.add(norm(r["question_text"]))
            elif "wikidata_simple" in r["qid"] and TOPIC.search(r["question_text"]):
                pool.append((split, r))
    out = []
    for split, row in sorted(
        pool, key=lambda pair: hashed("repair-panel-v1", pair[1]["qid"])
    ):
        names = subjects(row)
        question = norm(row["question_text"])
        answers = row["answer_list"]
        if (
            not names
            or names & reserved
            or question in seen_questions
            or not 1 <= len(answers) <= 10
            or len({a["aid"] for a in answers}) != len(answers)
        ):
            continue
        if any(
            not any(
                mentions(p, {norm(v) for v in (a["answer_text"], *a["aliases"])})
                for p in proof_set(a)
            )
            for a in answers
        ):
            continue
        out.append((split, row))
        seen_questions.add(question)
        reserved.update(names)
    return indexes, out


def perturb(question, qid, index):
    choices = []
    for (start, end), word, contexts in name_contexts(question, index):
        if (
            len(word) < 5
            or word not in index.postings
            or not any(
                word in vs for vs in adjacent_vocabulary(index, contexts).values()
            )
        ):
            continue
        token = question[start:end]
        for i in range(1, len(token) - 1):
            reduced = token[:i] + token[i + 1 :]
            if norm(reduced) not in index.postings:
                altered = question[:start] + reduced + question[end:]
                choices.append((hashed("repair-deletion-v1", qid, altered), altered))
    return min(choices)[1] if choices else None


def experiment(data, journal):
    indexes, rows = panel(data)
    cases = []
    stress_count = 0
    for split, row in rows:
        question = row["question_text"]
        inputs = [("natural", question)]
        if stress_count < 40:
            altered = perturb(question, row["qid"], indexes[split])
            if altered:
                inputs.append(("deletion", altered))
                stress_count += 1
        for kind, query in inputs:
            cases.append(
                (split, row, kind, query, missing_names(query, indexes[split]))
            )
    requests = {
        (q, f): rewrite_request(m, q)
        for _, _, _, q, missing in cases
        if needs_rewrite(missing)
        for f, m in FAMILIES.items()
    }
    if not set(journal.done) <= {key(r) for r in requests.values()}:
        raise ValueError("unrelated conditional query receipt")
    rewrites = {
        k: journal.ask(requests[k])
        for k in sorted(requests, key=lambda k: (k[1], k[0]))
    }
    totals = defaultdict(lambda: defaultdict(Counter))
    changes = []
    for split, row, kind, query, missing in cases:
        idx = indexes[split]
        lexical = repair_query(query, missing)
        queries = {
            "original": query,
            "rare": idx.rare_query(query) or query,
            "lexical": lexical,
        }
        for f in FAMILIES:
            receipt = rewrites.get((query, f))
            queries[f] = repair_query(
                query, missing, parse_rewrite(receipt["answer"]) if receipt else None
            )
        if kind == "deletion":
            queries["clean_reference"] = row["question_text"]
        cache = {}
        metrics = {}
        for method, search in queries.items():
            if search not in cache:
                texts = [idx.texts[i] for i in idx.retrieve(search, 10)]
                available = {
                    a["aid"]
                    for a in row["answer_list"]
                    if any(
                        p in proof_set(a)
                        and mentions(
                            p, {norm(s) for s in (a["answer_text"], *a["aliases"])}
                        )
                        for p in texts
                    )
                }
                cache[search] = available
            entities = cache[search]
            metrics[method] = sorted(entities)
            values = totals[kind][method]
            values.update(
                questions=1,
                gold=len(row["answer_list"]),
                covered=len(entities),
                complete=int(len(entities) == len(row["answer_list"])),
                edited=int(search != query),
            )
            if kind == "deletion":
                values["restored_question"] += norm(search) == norm(
                    row["question_text"]
                )
            if (query, method) in rewrites:
                e = rewrites[query, method]
                values.update(cost([e]))
                values["invalid_rewrites"] += parse_rewrite(e["answer"]) is None
        if kind == "natural" and missing:
            changes.append(
                {
                    "qid": row["qid"],
                    "input": query,
                    "routes": queries,
                    "metrics": metrics,
                }
            )
    return {
        "rewrite_usage": cost(list(journal.done.values())),
        "metrics": totals,
        "natural_flags": changes,
        "cohort": {k: [r["qid"] for sp, r in rows if sp == k] for k in indexes},
        "stress_cases": [r["qid"] for _, r, k, _, _ in cases if k == "deletion"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "replay"))
    parser.add_argument("development", type=Path)
    parser.add_argument("test", type=Path)
    parser.add_argument("rewrites", type=Path)
    parser.add_argument("--expect-sha256")
    args = parser.parse_args()
    data = panels(args.development, args.test)
    result = checked_run(
        data, args.rewrites, args.mode, args.expect_sha256, evaluate=experiment
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
