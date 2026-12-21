"""Check whether search repairs locate the annotated topic of original WebQuestionsSP queries."""

import argparse
import hashlib
import json
import zipfile
from collections import Counter
from pathlib import Path

from find_list_sources import missing_names, needs_rewrite, repair_query
from name_repair_trial import proof_set
from qampari import (
    FAMILIES,
    SOURCE_SHA,
    TEST_SHA,
    TOPIC,
    cost,
    hashed,
    mentions,
    norm,
    source_rows,
)
from retrieval_coverage import PassageIndex, parse_rewrite, rewrite_request
from synthesize import checked_run, key

ARCHIVE_SHA = "95cb9cd2f6b4e1116ba4bec348f08a7f5ca2a5df4f223ea5af3f9b25a971b0ee"


def release_rows(path, *, split="test"):
    sizes = {"test": 1639, "train": 3098}
    if split not in sizes:
        raise ValueError("unknown WebQuestionsSP split")
    if hashlib.sha256(path.read_bytes()).hexdigest() != ARCHIVE_SHA:
        raise ValueError("unrecognized WebQuestionsSP archive")
    with zipfile.ZipFile(path) as z:
        rows = json.loads(z.read(f"WebQSP/data/WebQSP.{split}.json"))["Questions"]
    if len(rows) != sizes[split] or len({r["QuestionId"] for r in rows}) != len(rows):
        raise ValueError("unexpected test roster")
    return rows


def web_queries(rows):
    for r in rows:
        q = r["RawQuestion"]
        topics = {
            norm(p["TopicEntityName"]) for p in r["Parses"] if p.get("TopicEntityName")
        }
        if (
            TOPIC.search(q)
            and len(topics) == 1
            and all(p.get("TopicEntityName") for p in r["Parses"])
        ):
            yield r["QuestionId"], q, topics.pop()


def name_passages(index, topic):
    terms = topic.split()
    if not terms or any(term not in index.postings for term in terms):
        return set()
    rare = min(terms, key=lambda t: len(index.postings[t]))
    return {i for i, _ in index.postings[rare] if mentions(index.texts[i], {topic})}


def compare_web(data, journal, *, visit=None):
    rows, index = data
    cases = [
        (qid, q, t, missing_names(q, index), missing_names(q, index, caseless=True))
        for qid, q, t in rows
    ]
    candidates = sorted(
        (c for c in cases if needs_rewrite(c[4])),
        key=lambda c: hashed("web-name-budget-v1", c[0]),
    )
    admitted = {c[0] for c in candidates[:60]}
    plan = {
        (q, f): rewrite_request(model, q)
        for qid, q, _, _, _ in cases
        if qid in admitted
        for f, model in FAMILIES.items()
    }
    if not set(journal.done) <= {key(req) for req in plan.values()}:
        raise ValueError("unexpected name-repair rewrite receipt")
    receipts = {
        tag: journal.ask(plan[tag]) for tag in sorted(plan, key=lambda t: (t[1], t[0]))
    }
    totals = {}
    details = []
    for qid, q, topic, strict, loose in cases:
        known = name_passages(index, topic)
        routes = {
            "original": q,
            "rare": index.rare_query(q) or q,
            "case_sensitive": repair_query(q, strict),
            "caseless": repair_query(q, loose),
        }
        for f in FAMILIES:
            if needs_rewrite(loose) and qid not in admitted:
                continue
            e = receipts.get((q, f))
            routes[f] = repair_query(
                q, loose, parse_rewrite(e["answer"]) if e else None
            )
        hits = {}
        ranks = {}
        for arm, query in routes.items():
            if query not in ranks:
                ranks[query] = index.retrieve(query, 10)
            hit = bool(known.intersection(ranks[query]))
            hits[arm] = hit
            tally = totals.setdefault(arm, Counter())
            tally.update(
                questions=1,
                attested=int(bool(known)),
                hit=int(hit),
                edited=int(q != query),
                edited_absent=int(not known and q != query),
            )
            if (q, arm) in receipts:
                e = receipts[q, arm]
                tally.update(cost([e]))
                tally["invalid_rewrites"] += int(parse_rewrite(e["answer"]) is None)
        if visit:
            visit(
                qid,
                q,
                index,
                {a: ranks[query] for a, query in routes.items()},
                {f: receipts[q, f] for f in FAMILIES if (q, f) in receipts},
            )
        changed = [
            arm
            for arm, search in routes.items()
            if arm not in ("rare", "original") and search != q
        ]
        if changed or needs_rewrite(loose) or len(set(hits.values())) > 1:
            details.append(
                {
                    "id": qid,
                    "attested": bool(known),
                    "hit": hits,
                    "edited": changed,
                    "model_eligible": needs_rewrite(loose),
                    "model_admitted": qid in admitted,
                }
            )
    return {
        "questions": len(rows),
        "eligible": len(candidates),
        "admitted": len(admitted),
        "passages": len(index.texts),
        "rewrite_usage": cost(list(journal.done.values())),
        "arms": totals,
        "cases": details,
    }


def release_index(development, test):
    rows = source_rows(development, SOURCE_SHA) + source_rows(test, TEST_SHA)
    index = PassageIndex(
        s
        for row in rows
        for item in row["answer_list"]
        for s in proof_set(item)
        if s.strip()
    )
    return index


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("acquire", "replay"))
    parser.add_argument("development", type=Path)
    parser.add_argument("test", type=Path)
    parser.add_argument("webqsp", type=Path)
    parser.add_argument("journal", type=Path)
    parser.add_argument("--expect-sha256")
    a = parser.parse_args()
    data = (
        list(web_queries(release_rows(a.webqsp))),
        release_index(a.development, a.test),
    )
    print(
        json.dumps(
            checked_run(data, a.journal, a.mode, a.expect_sha256, evaluate=compare_web),
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
