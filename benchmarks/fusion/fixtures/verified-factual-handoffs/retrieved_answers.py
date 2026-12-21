"""Answer ranked source lists and measure distinct entities with annotated supporting passages."""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from functools import partial
from pathlib import Path

from qampari import FAMILIES, cost, mentions, native_batch, norm, request
from retrieval_coverage import compare, panels
from source_maps import unique_object
from synthesize import checked_run

ARMS = ("original", "rare", "qwen", "original_qwen")


def grade(answer, docs, answers):
    try:
        obj = json.loads(answer, object_pairs_hook=unique_object)
    except ValueError:
        obj = None
    if not isinstance(obj, dict):
        return {}, 1, True
    credited = defaultdict(list)
    uncredited = 0
    for sid, value in obj.items():
        if sid in docs and value is None:
            continue
        name = norm(value) if isinstance(value, str) else ""
        text = docs.get(sid)
        matches = []
        if text and name and mentions(text, {name}):
            for item in answers:
                if name in {
                    norm(a) for a in (item["answer_text"], *item["aliases"])
                } and any(p["proof_text"] == text for p in item["proof"]):
                    matches.append(item["aid"])
        if len(matches) == 1:
            credited[matches[0]].append(hashlib.sha256(text.encode()).hexdigest())
        else:
            uncredited += 1
    return dict(credited), uncredited, False


def prepare(data, rewrites, expected):
    cases = {}

    def collect(split, row, index, ranks, rewrite):
        for arm in ARMS:
            docs = {
                f"S{i}": index.texts[idx] for i, idx in enumerate(ranks[arm][:10], 1)
            }
            cases[split, row["qid"], arm] = (row, docs, rewrite)

    checked_run(
        data,
        rewrites,
        "replay",
        expected,
        evaluate=partial(compare, visit_query=collect),
    )
    return cases


def run(cases, journal):
    planned = [
        (tag, request(FAMILIES["qwen"], row["question_text"], docs, 320))
        for tag, (row, docs, _) in cases.items()
    ]
    reads = native_batch(planned, journal)
    if {r["key"] for r in reads.values()} != set(journal.done):
        raise ValueError("unrelated source-reader receipt")
    totals = defaultdict(lambda: defaultdict(Counter))
    documents = defaultdict(lambda: defaultdict(dict))
    for (split, qid, arm), (row, docs, rewrite) in cases.items():
        read = reads[split, qid, arm]
        entities, uncredited, malformed = grade(
            read["answer"], docs, row["answer_list"]
        )
        denominator = len(row["answer_list"])
        complete = len(entities) == denominator and uncredited == 0
        usage = cost([read, rewrite] if arm in ("qwen", "original_qwen") else [read])
        totals[split][arm].update(usage)
        totals[split][arm].update(
            correct_entities=len(entities),
            gold=denominator,
            uncredited=uncredited,
            malformed=int(malformed),
            complete=int(complete),
            questions=1,
        )
        documents[split][qid][arm] = {
            "entity_passages": entities,
            "uncredited": uncredited,
            "complete": complete,
        }
    return {
        "unique_reader_usage": cost(list(journal.done.values())),
        "arms": totals,
        "cases": documents,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "seal", "replay"))
    parser.add_argument("development_source", type=Path)
    parser.add_argument("test_source", type=Path)
    parser.add_argument("rewrite_journal", type=Path)
    parser.add_argument("reader_journal", type=Path)
    parser.add_argument("--rewrite-sha256", required=True)
    parser.add_argument("--expect-sha256")
    args = parser.parse_args()
    cases = prepare(
        panels(args.development_source, args.test_source),
        args.rewrite_journal,
        args.rewrite_sha256,
    )
    result = checked_run(
        cases,
        args.reader_journal,
        args.mode,
        args.expect_sha256,
        evaluate=run,
        models={FAMILIES["qwen"]},
    )
    print(json.dumps({"rewrite_sha256": args.rewrite_sha256, **result}, indent=2))


if __name__ == "__main__":
    main()
