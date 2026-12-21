"""Read the changed WebQuestionsSP search results and check the source of each answer."""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from functools import partial
from pathlib import Path

from qampari import FAMILIES, cost, mentions, native_batch, norm, request
from source_maps import unique_object
from synthesize import checked_run
from web_name_repair import compare_web, release_index, release_rows, web_queries


def labels(row):
    groups = []
    for parse in row["Parses"]:
        values = [
            a.get("EntityName")
            if a["AnswerType"] == "Entity"
            else a.get("AnswerArgument")
            for a in parse["Answers"]
        ]
        if not values or any(not isinstance(v, str) or not norm(v) for v in values):
            return set()
        groups.append({norm(v) for v in values})
    if groups and 1 <= len(groups[0]) <= 10 and all(g == groups[0] for g in groups):
        return groups[0]
    return set()


def grade(text, docs, gold):
    try:
        fields = json.loads(text, object_pairs_hook=unique_object)
    except ValueError:
        fields = None
    if not isinstance(fields, dict):
        return {}, 1
    hits = defaultdict(list)
    uncredited = 0
    for sid, answer in fields.items():
        if sid in docs and answer is None:
            continue
        val = norm(answer) if isinstance(answer, str) else ""
        if sid in docs and val in gold and mentions(docs[sid], {val}):
            hits[val].append(hashlib.sha256(docs[sid].encode()).hexdigest())
        else:
            uncredited += 1
    return dict(hits), uncredited


def run(cases, journal):
    planned = [
        (tag, request(FAMILIES["qwen"], q, docs, 320))
        for tag, (q, docs, _, _) in cases.items()
    ]
    reads = native_batch(planned, journal) if planned else {}
    if {e["key"] for e in reads.values()} != set(journal.done):
        raise ValueError("unexpected reader receipt")
    totals = defaultdict(Counter)
    outcomes = defaultdict(dict)
    for (qid, arm), (q, docs, gold, rewrite) in cases.items():
        read = reads[qid, arm]
        matches, wrong = grade(read["answer"], docs, gold)
        totals[arm].update(cost([read, rewrite] if rewrite else [read]))
        totals[arm].update(
            questions=1,
            gold=len(gold),
            credited=len(matches),
            uncredited=wrong,
            complete=int(set(matches) == gold and not wrong),
        )
        outcomes[qid][arm] = {"matched": matches, "uncredited": wrong}
    return {
        "reader_usage": cost(list(journal.done.values())),
        "arms": totals,
        "cases": outcomes,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for name in ("development", "test", "webqsp", "rewrites", "readers"):
        p.add_argument(name, type=Path)
    p.add_argument("--rewrite-sha256", required=True)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    rows = release_rows(a.webqsp)
    gold = {r["QuestionId"]: labels(r) for r in rows}
    cases = {}
    changed = set()

    def collect(qid, q, index, ranks, receipts):
        if not any(
            rank != ranks["original"] for arm, rank in ranks.items() if arm != "rare"
        ):
            return
        changed.add(qid)
        if not gold[qid]:
            return
        for arm, rank in ranks.items():
            docs = {f"S{i}": index.texts[j] for i, j in enumerate(rank, 1)}
            cases[qid, arm] = (q, docs, gold[qid], receipts.get(arm))

    data = (list(web_queries(rows)), release_index(a.development, a.test))
    checked_run(
        data,
        a.rewrites,
        "replay",
        a.rewrite_sha256,
        evaluate=partial(compare_web, visit=collect),
    )
    result = checked_run(
        cases,
        a.readers,
        a.mode,
        a.expect_sha256,
        evaluate=run,
        models={FAMILIES["qwen"]},
    )
    print(
        json.dumps(
            {
                "rewrite_sha256": a.rewrite_sha256,
                "changed_queries": len(changed),
                "excluded": sorted(changed - set(result["cases"])),
                **result,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
