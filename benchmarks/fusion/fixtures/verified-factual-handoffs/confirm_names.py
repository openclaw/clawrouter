"""Measure how often an independent query rewrite confirms a proposed lexical name edit."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from find_list_sources import missing_names, repair_query
from name_repair_trial import panel, perturb, proof_set
from qampari import FAMILIES, cost, mentions, norm
from retrieval_coverage import panels, parse_rewrite, rewrite_request
from synthesize import checked_run, key
from web_name_repair import release_index, release_rows, web_queries

PRIOR_SHA = "56d67f11c9b5245afa950fb2911717f2b11ee1a99c6fa41b9da281930c73b2ca"


def targets(development, test, archive):
    data = panels(development, test)
    indexes, rows = panel(data)
    stress = []
    for split, row in rows:
        original = row["question_text"]
        altered = perturb(original, row["qid"], indexes[split])
        if altered and len(stress) < 40:
            stress.append(
                ("deletion", row["qid"], altered, original, indexes[split], row)
            )
    a = next(r for r in data["test"][0] if r["qid"] == "583__wikidata_simple__test")
    stress.append(
        ("film_discovery", a["qid"], a["question_text"], None, indexes["test"], a)
    )
    catalog = release_index(development, test)
    old = list(web_queries(release_rows(archive)))
    used_questions = {norm(q) for _, q, _ in old}
    used_topics = {name for _, _, name in old}
    heldout = [
        ("fresh", qid, q, None, catalog, topic)
        for qid, q, topic in web_queries(release_rows(archive, split="train"))
        if norm(q) not in used_questions and topic not in used_topics
    ]
    collision = [
        ("band_discovery", qid, q, None, catalog, topic)
        for qid, q, topic in old
        if qid == "WebQTest-944"
    ]
    return [*stress, *collision, *heldout]


def score(index, query, annotation):
    top = index.retrieve(query, 10)
    if isinstance(annotation, str):
        return int(any(mentions(index.texts[i], {annotation}) for i in top))
    texts = {index.texts[i] for i in top}
    return sum(
        any(
            mentions(text, {norm(x) for x in (a["answer_text"], *a["aliases"])})
            for text in texts & proof_set(a)
        )
        for a in annotation["answer_list"]
    )


def evaluate(data, journal):
    cases, prior = data
    prepared = []
    requests = {}
    for group, qid, q, clean, index, annotation in cases:
        absent = missing_names(q, index, caseless=group in ("fresh", "band_discovery"))
        names = [m for m in absent if m.lexical]
        prepared.append((group, qid, q, clean, index, annotation, names))
        if names:
            for f, model in FAMILIES.items():
                requests[q, f] = rewrite_request(model, q)
    expected = {key(req) for req in requests.values()}
    if not set(journal.done) <= expected - prior.keys():
        raise ValueError("unexpected new confirmation receipt")
    receipts = {}
    reused = set()
    for tag in sorted(requests, key=lambda k: (k[1], k[0])):
        req = requests[tag]
        digest = key(req)
        if digest in prior:
            receipt = prior[digest]
            if receipt["model"] != req["model"]:
                raise ValueError("prior model differs")
            reused.add(digest)
        else:
            receipt = journal.ask(req)
        receipts[tag] = receipt
    totals = defaultdict(lambda: defaultdict(Counter))
    changes = []
    for group, qid, q, clean, index, annotation, names in prepared:
        routes = {"original": q, "lexical": repair_query(q, names)}
        for f in FAMILIES:
            e = receipts.get((q, f))
            rewrite = parse_rewrite(e["answer"]) if e else None
            routes[f] = repair_query(q, names, rewrite, confirm=True)
        cache = {}
        metrics = {}
        for f, query in routes.items():
            if query not in cache:
                cache[query] = score(index, query, annotation)
            metric = metrics[f] = cache[query]
            sums = totals[group][f]
            sums.update(
                questions=1,
                edits=int(q != query),
                coverage=metric,
                gold=1
                if isinstance(annotation, str)
                else len(annotation["answer_list"]),
            )
            if group == "fresh":
                sums["restored_official_topic"] += int(
                    mentions(query, {annotation}) and not mentions(q, {annotation})
                )
                sums["removed_official_topic"] += int(
                    mentions(q, {annotation}) and not mentions(query, {annotation})
                )
            if clean:
                sums["restored_question"] += int(norm(query) == norm(clean))
            if (q, f) in receipts:
                sums.update(cost([receipts[q, f]]))
        if names:
            changes.append(
                {
                    "group": group,
                    "id": qid,
                    "edits": {f: query != q for f, query in routes.items()},
                    "coverage": metrics,
                }
            )
    return {
        "new_usage": cost(list(journal.done.values())),
        "reused_prior_requests": len(reused),
        "metrics": totals,
        "proposed": changes,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    for name in ("development", "test", "webqsp", "prior_rewrites", "journal"):
        p.add_argument(name, type=Path)
    p.add_argument("--expect-sha256")
    a = p.parse_args()
    prior = checked_run(
        None,
        a.prior_rewrites,
        "replay",
        PRIOR_SHA,
        evaluate=lambda _, j: {"receipts": j.done},
    )["receipts"]
    data = (targets(a.development, a.test, a.webqsp), prior)
    result = checked_run(data, a.journal, a.mode, a.expect_sha256, evaluate=evaluate)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
