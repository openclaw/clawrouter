"""Test GPT/Claude opening reviews on a pinned, independently collected MQM release."""
import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path

from prefix_choice import choose
from replay import fit_priors, paired_interval

PAIR = ("GPT-4", "Claude-3.5")
SOURCES = {"ende": "dda316987fb76212a53310b1fcae38824a2771b0",
           "enes": "a29c6ca2418978aefd171a8ab7d1a3041af77f84",
           "jazh": "56192ffdd994cf033196abab5471df9f9fcf7069"}


def parse_annotations(rows):
    groups = defaultdict(dict)
    for row in rows:
        model = row["system"]
        if model not in PAIR:
            continue
        segment = int(row["docSegId"])
        if segment < 1 or not row["rater"]:
            raise ValueError("missing editor or invalid source position")
        answers = groups[row["doc"]].setdefault(segment, {})
        rating = answers.setdefault(model, {"major": 0, "editor": row["rater"]})
        if rating["editor"] != row["rater"]:
            raise ValueError("expected one editor per submitted system and segment")
        severity, category = row["severity"].strip().casefold(), row["category"].strip().casefold()
        if severity in ("major", "critical") and not category.startswith("source"):
            rating["major"] += 1
        rating["score"] = 100 if rating["major"] == 0 else 0
    return groups


def read_release(directory, parse=parse_annotations):
    groups = {}
    for direction, expected in SOURCES.items():
        path = directory / f"mqm_generalMT2024_{direction}.tsv"
        digest = hashlib.sha1(f"blob {path.stat().st_size}\0".encode())
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        if digest.hexdigest() != expected:
            raise ValueError("unexpected WMT24 source file: " + path.name)
        with path.open(encoding="utf-8", newline="") as stream:
            documents = parse(csv.DictReader(stream, delimiter="\t", quoting=csv.QUOTE_NONE))
        groups.update({(direction, doc): segments for doc, segments in documents.items()})
    return groups


def development(doc):
    return int(hashlib.sha256(("wmt24-reviewed-prefix-v1/" + doc).encode()).hexdigest(), 16) % 5 < 2


def parent_work(doc):
    return doc.split("_chunk_", 1)[0] if "-literary_" in doc else doc


def summarize(rows):
    report = {"segments": len(rows), "documents": len({r["doc"] for r in rows})}
    if not rows:
        return report
    policies = {}
    for name in (*PAIR, "direction", "opening", "rotated"):
        errors = [r["answers"][r["choices"][name]]["major"] for r in rows]
        policies[name] = {"flagged": sum(n > 0 for n in errors), "target_errors": sum(errors)}
    report["policies"] = policies
    report["reduction_interval_points"] = {name: paired_interval(rows, "opening", name, seed=223024)
                                           for name in ("direction", "rotated")}
    return report


def evaluate(groups):
    train = []
    test = defaultdict(dict)
    for (direction, doc), group in groups.items():
        complete = {i: a for i, a in group.items() if set(a) == set(PAIR)}
        if development(doc):
            train.extend({"direction": direction, "answers": a} for a in complete.values())
        elif 1 in complete and len(complete) > 1:
            test[direction][doc] = complete
    rank, global_scores, priors = fit_priors(train, PAIR)
    later = []
    switches = 0
    decisions = []
    for direction, groups_by_doc in sorted(test.items()):
        expected = priors.get(direction, global_scores)
        ranked = sorted(rank, key=expected.get, reverse=True)
        incumbent = ranked[0]
        docs = sorted(groups_by_doc)
        scores = {doc: {m: v["score"] for m, v in groups_by_doc[doc][1].items()} for doc in docs}
        for j, doc in enumerate(docs):
            group = groups_by_doc[doc]
            opening = group[1]
            picked = choose(ranked, expected, scores[doc], 2)
            other_doc = docs[(j + 1) % len(docs)]
            rotated = choose(ranked, expected, scores[other_doc], 2) if other_doc != doc else incumbent
            decisions.append([direction, doc, picked, incumbent, rotated])
            choices = {**{m: m for m in PAIR}, "direction": incumbent, "opening": picked, "rotated": rotated}
            switches += picked != incumbent
            opening_editors = {v["editor"] for v in opening.values()}
            for index, answers in group.items():
                if index > 1:
                    independent = opening_editors.isdisjoint(a["editor"] for a in answers.values())
                    later.append(dict(doc=doc, answers=answers, choices=choices, independent=independent))
    training_works = {parent_work(doc) for _, doc in groups if development(doc)}
    distinct_works = [{**r, "doc": parent_work(r["doc"])} for r in later if parent_work(r["doc"]) not in training_works]
    return {"development_pairs": len(train), "groups": len(decisions), "opening_score_inputs": 2 * len(decisions),
            "switches": switches, "decisions_sha256": hashlib.sha256(
                json.dumps(decisions, separators=(",", ":")).encode()).hexdigest(),
            "all_editors": summarize(later), "held_parent_works": len({parent_work(r["doc"]) for r in later}),
            "unseen_parent_works": summarize(distinct_works),
            "independent_editors": summarize([r for r in later if r["independent"]])}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="directory containing the three original generalMT2024 TSV files")
    args = parser.parse_args()
    print(json.dumps(evaluate(read_release(args.directory)), indent=2))
