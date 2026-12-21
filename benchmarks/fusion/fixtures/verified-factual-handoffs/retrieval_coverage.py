"""Measure the evidence a fixed lexical retrieval budget finds for held-out lists."""

import argparse
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

from qampari import (
    FAMILIES,
    SOURCE_SHA,
    TEST_SHA,
    cost,
    mentions,
    norm,
    packets,
    source_rows,
)
from source_maps import unique_object
from synthesize import checked_run, key, payload


class PassageIndex:
    def __init__(self, passages):
        self.texts = sorted(
            set(passages), key=lambda text: hashlib.sha256(text.encode()).hexdigest()
        )
        if not self.texts:
            raise ValueError("empty passage collection")
        self.postings = defaultdict(list)
        self.lengths = []
        for idx, text in enumerate(self.texts):
            terms = norm(text).split()
            self.lengths.append(len(terms))
            for term, count in Counter(terms).items():
                self.postings[term].append((idx, count))
        self.average = sum(self.lengths) / len(self.texts)

    def rare_query(self, question):
        terms = {t for t in norm(question).split() if t in self.postings}
        return " ".join(sorted(terms, key=lambda t: (len(self.postings[t]), t))[:2])

    def retrieve(self, question, limit=100):
        size = len(self.texts)
        scores = [0.0] * size
        for term in sorted(set(norm(question).split())):
            postings = self.postings.get(term, ())
            idf = math.log1p((size - len(postings) + 0.5) / (len(postings) + 0.5))
            for idx, count in postings:
                length_factor = 0.25 + 0.75 * self.lengths[idx] / self.average
                scores[idx] += idf * count * 2.2 / (count + 1.2 * length_factor)
        ranking = sorted(
            (idx for idx, score in enumerate(scores) if score > 0),
            key=lambda idx: (-scores[idx], idx),
        )
        return ranking[:limit]


def fused_rank(ranks):
    scores = Counter()
    for ranked in ranks:
        for position, idx in enumerate(ranked[:100], start=1):
            scores[idx] += 1 / (60 + position)
    return sorted(scores, key=lambda idx: (-scores[idx], idx))


INSTRUCTION = (
    "Rewrite this list question as one compact English search query for finding passages in "
    "encyclopedia articles. Preserve the named subject, correct obvious spelling, and use "
    "terms likely to appear in a passage supporting the answer. Do not answer the question. "
    'Return a JSON object with exactly one string field named "query".'
)


def rewrite_request(model, question):
    req = payload(model, INSTRUCTION, {"question": question}, 96)
    req["format"] = "json"
    return req


def parse_rewrite(answer):
    try:
        data = json.loads(answer, object_pairs_hook=unique_object)
    except ValueError:
        return None
    if not isinstance(data, dict) or set(data) != {"query"}:
        return None
    query = data["query"]
    return query if isinstance(query, str) and norm(query) else None


def coverage(row, retrieved, docs, gold):
    texts = set(retrieved)
    selected = sum(docs[sid] in texts for sid in gold)
    covered = []
    for item in row["answer_list"]:
        aliases = {norm(a) for a in (item["answer_text"], *item["aliases"])} - {""}
        if any(
            p["proof_text"] in texts and mentions(p["proof_text"], aliases)
            for p in item["proof"]
        ):
            covered.append(item["aid"])
    return {"selected_proofs": selected, "covered_entities": sorted(covered)}


def compare(data, journal, *, visit_query=None):
    requests = {
        (split, qid, family): rewrite_request(model, question)
        for split, (_, targets) in data.items()
        for qid, question, _, _ in targets
        for family, model in FAMILIES.items()
    }
    if not set(journal.done) <= {key(r) for r in requests.values()}:
        raise ValueError("unrelated query rewrite in journal")
    receipts = {
        k: journal.ask(requests[k])
        for k in sorted(requests, key=lambda k: (k[2], k[0], k[1]))
    }
    results = {}
    for split, (rows, targets) in data.items():
        index = PassageIndex(
            p["proof_text"]
            for row in rows
            for item in row["answer_list"]
            for p in item["proof"]
            if 30 <= len(p["proof_text"]) <= 1300 and p["proof_text"].strip()
        )
        originals = {row["qid"]: row for row in rows}
        totals = defaultdict(Counter)
        outcomes = []
        for qid, question, docs, gold in targets:
            ranks = {"original": index.retrieve(question)}
            rare = index.rare_query(question)
            ranks["rare"] = index.retrieve(rare) if rare else ranks["original"]
            for family in FAMILIES:
                query = parse_rewrite(receipts[split, qid, family]["answer"])
                ranks[family] = index.retrieve(query) if query else ranks["original"]
                totals[family]["invalid_queries"] += query is None
            for family in ("qwen", "llama", "rare"):
                ranks["original_" + family] = fused_rank(
                    [ranks["original"], ranks[family]]
                )
            ranks["original_qwen_llama"] = fused_rank(
                [ranks["original"], ranks["qwen"], ranks["llama"]]
            )
            if visit_query is not None:
                visit_query(
                    split, originals[qid], index, ranks, receipts[split, qid, "qwen"]
                )
            case = {}
            for arm, ranked in ranks.items():
                retrieved = [index.texts[i] for i in ranked[:10]]
                measured = coverage(originals[qid], retrieved, docs, gold)
                case[arm] = measured
                count = len(measured["covered_entities"])
                totals[arm].update(
                    entities=count,
                    gold=len(gold),
                    complete=int(count == len(gold)),
                    selected_proofs=measured["selected_proofs"],
                )
                for family in FAMILIES:
                    if family in arm.split("_"):
                        totals[arm].update(cost([receipts[split, qid, family]]))
            outcomes.append({"question_id": qid, "outcomes": case})
        results[split] = {
            "passages": len(index.texts),
            "questions": len(targets),
            "arms": dict(totals),
            "cases": outcomes,
        }
    return {"acquisition": cost(list(journal.done.values())), "splits": results}


def panels(development_source, test_source):
    return {
        "dev": (
            source_rows(development_source, SOURCE_SHA),
            packets(development_source),
        ),
        "test": (
            source_rows(test_source, TEST_SHA),
            packets(test_source, development_source),
        ),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "seal", "replay"))
    parser.add_argument("development_source", type=Path)
    parser.add_argument("test_source", type=Path)
    parser.add_argument("journal", type=Path)
    parser.add_argument("--expect-sha256")
    args = parser.parse_args()
    data = panels(args.development_source, args.test_source)
    result = checked_run(
        data, args.journal, args.mode, args.expect_sha256, evaluate=compare
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
