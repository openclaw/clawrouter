"""Replay two filing evidence selectors, a lexical selector, and four direct controls."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import re

from experiment import DRAFT, MODELS, OPTIONS, encoded, sha, source, value

LOCATE = ("Identify just the evidence another reader needs to answer the filing question. Select one to eight exact "
          "source IDs, including the relevant years, amounts, units or footnotes when needed. TnCm denotes a "
          "specific table cell, Pn denotes a complete paragraph. The other reader will see selected cells with "
          "their row labels and column headers, or selected paragraphs. Do not calculate or answer the question. "
          'Return only JSON {"ids":["..."]}.')
DIRECT = {"raw": ("large", "raw"), "addressed": ("large", "addressed"),
          "peer_raw": ("peer", "raw"), "peer_addressed": ("peer", "addressed")}
SELECTORS = {"peer": "peer", "self": "large"}
POLICIES = (*DIRECT, *SELECTORS, "lexical")
FOLDER = Path(__file__).resolve().parent
ROSTERS = {
    "discovery": "45868b57da361373f9a9994ad9777a427f8ff55aa6b0c322bb9a3bff3fc8d026",
    "confirmation": "87c35ff381871b2128d9792cb6e99df052f48a503a34f53f52cbf420a72df21a",
}


def views(row):
    table = row["table"]
    indexed, spans = [], {}
    paragraph = 0

    def add_paragraphs(texts):
        nonlocal paragraph
        for text in texts:
            paragraph += 1
            key = f"P{paragraph}"
            spans[key] = text
            indexed.append(f"{key}: {text}")

    add_paragraphs(row["pre_text"])
    for i, cells in enumerate(table):
        parts = []
        for j, text in enumerate(cells):
            key = f"T{i}C{j}"
            label = json.dumps(cells[0], ensure_ascii=False)
            column = json.dumps(table[0][j] if j < len(table[0]) else "", ensure_ascii=False)
            spans[key] = f"row {label}, column {column}: {text}"
            parts.append(f"{key}: {text}")
        indexed.append(" | ".join(parts))
    add_paragraphs(row["post_text"])
    raw = "\n".join([*row["pre_text"], *(" | ".join(cells) for cells in table), *row["post_text"]])
    return {"raw": raw, "addressed": "\n".join(indexed)}, spans


def lexical_ids(question, spans):
    def tokens(text):
        return re.findall(r"[a-z]+|[0-9]+", text.lower())

    docs = {key: Counter(tokens(text)) for key, text in spans.items()}
    total = sum(d.total() for d in docs.values())
    if not total:
        return []
    average = total / len(docs)
    terms = sorted(set(tokens(question)))
    weights = {}
    for term in terms:
        frequency = sum(term in doc for doc in docs.values())
        weights[term] = math.log1p((len(docs) - frequency + 0.5) / (frequency + 0.5))
    scores = {}
    for key, doc in docs.items():
        norm = 1.2 * (0.25 + 0.75 * doc.total() / average)
        score = sum(weight * doc[term] * 2.2 / (doc[term] + norm)
                    for term, weight in weights.items() if doc[term])
        if score > 0:
            scores[key] = score
    return sorted(scores, key=scores.get, reverse=True)[:8]


def resolve(ids, full, spans):
    if ids is None:
        return full
    if (not isinstance(ids, list) or not 1 <= len(ids) <= 8
            or not all(isinstance(k, str) and k in spans for k in ids) or len(set(ids)) != len(ids)):
        raise ValueError("invalid admitted evidence ID list")
    return "\n".join(f"{key}: {spans[key]}" for key in ids)


def check_request(receipt, size, system, question, filing):
    payload = encoded({"question": question, "filing": filing}).decode()
    request = {"model": MODELS[size][0], "format": "json", "stream": False, "options": OPTIONS,
               "messages": [{"role": "system", "content": system}, {"role": "user", "content": payload}]}
    if sha(encoded(request)) != receipt["request"]:
        raise ValueError("archived request does not match the source view and model")
    if any(type(receipt[k]) is not int or receipt[k] < 0 for k in ("input", "output")):
        raise ValueError("invalid token counts")


def replay_case(row, item):
    originals, spans = views(row)
    question = row["qa"]["question"]
    legs = item["legs"]
    expected = set(POLICIES) | {k + "_selector" for k in SELECTORS}
    if set(legs) != expected:
        raise ValueError("incomplete or unknown model arm")
    decisions = {}
    evidence = {}
    for arm, (size, view) in DIRECT.items():
        check_request(legs[arm], size, DRAFT, question, originals[view])
        decisions[arm] = [(size, legs[arm])]
    for arm in (*SELECTORS, "lexical"):
        used = []
        if arm == "lexical":
            ids = lexical_ids(question, spans) or None
        else:
            selector = legs[arm + "_selector"]
            check_request(selector, SELECTORS[arm], LOCATE, question, originals["addressed"])
            ids = selector["ids"]
            if selector["reason"] != "stop" and ids is not None:
                raise ValueError("truncated selector cannot admit evidence")
            used.append((SELECTORS[arm], selector))
        selected = resolve(ids, originals["addressed"], spans)
        check_request(legs[arm], "large", DRAFT, question, selected)
        decisions[arm] = [*used, ("large", legs[arm])]
        evidence[arm] = ids
    return decisions, evidence


def location_metrics(annotated, ids, correct):
    if ids is None:
        matched = annotated
        label_only = set()
    else:
        paragraphs = {"text_" + str(int(k[1:]) - 1) for k in ids if k.startswith("P")}
        columns = [k[1:].split("C") for k in ids if k.startswith("T")]
        rows = {"table_" + row for row, _ in columns}
        data_columns = {"table_" + row for row, col in columns if col != "0"}
        label_only = annotated & (rows - data_columns)
        matched = annotated & (paragraphs | rows)
    all_touched = matched == annotated
    return {"cases": 1, "fallbacks": int(ids is None), "annotated_locations": len(annotated),
            "touched_locations": len(matched), "all_locations_touched": int(all_touched),
            "all_touched_but_wrong": int(all_touched and not correct),
            "annotated_rows_only_column_zero": len(label_only)}


def grade(rows, items):
    correct = Counter()
    usage = {k: Counter() for k in POLICIES}
    by_model = {k: {} for k in POLICIES}
    paired = {k: Counter() for k in POLICIES if k != "peer"}
    coverage = {k: Counter() for k in (*SELECTORS, "lexical")}
    distinct = {}
    for item in items:
        row = rows[item["id"]]
        decisions, evidence = replay_case(row, item)
        try:
            gold = round(float(row["qa"]["exe_ans"]), 5)
        except (TypeError, ValueError):
            gold = None
        annotated = set(row["qa"]["gold_inds"])
        hits = {}
        for arm, legs in decisions.items():
            for size, leg in legs:
                if distinct.setdefault(leg["request"], leg) != leg:
                    raise ValueError("divergent receipts for the same request")
                counts = {"calls": 1, "input": leg["input"], "output": leg["output"]}
                usage[arm].update(counts)
                by_model[arm].setdefault(size, Counter()).update(counts)
            final = legs[-1][1]
            result = value(final["expression"])
            hits[arm] = final["reason"] == "stop" and result is not None and result == gold
            correct[arm] += hits[arm]
            if arm in evidence and annotated:
                coverage[arm].update(location_metrics(annotated, evidence[arm], hits[arm]))
        for control, counts in paired.items():
            counts.update(wins=int(hits["peer"] and not hits[control]),
                          losses=int(hits[control] and not hits["peer"]))
    return {"cases": len(items), "unique_requests": len(distinct), "correct": correct,
            "peer_vs": paired, "usage": usage, "usage_by_model": by_model, "evidence": coverage}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Pinned FinQA dev.json")
    args = parser.parse_args()
    rows = {r["id"]: r for r in source(args.source)}
    cohorts = {}
    issuers = set()
    for panel in ("discovery", "confirmation"):
        data = (FOLDER / f"handoff-{panel}.jsonl").read_bytes()
        items = [json.loads(line) for line in data.splitlines()]
        ids = [item["id"] for item in items]
        if sha(("\n".join(ids) + "\n").encode()) != ROSTERS[panel]:
            raise ValueError("question IDs or order differ from the frozen roster")
        names = {case.split("/")[0] for case in ids}
        if len(items) != 24 or len(names) != 24 or names & issuers:
            raise ValueError("expected 24 distinct new issuers per panel")
        issuers.update(names)
        cohorts[panel] = items
    print(json.dumps({name: grade(rows, group) for name, group in
                      [*cohorts.items(), ("combined", sum(cohorts.values(), []))]}, indent=2))


if __name__ == "__main__":
    main()
