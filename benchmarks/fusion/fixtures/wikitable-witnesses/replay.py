"""Replay WikiTableQuestions agreement and optionally recheck the original tables."""
import argparse
import csv
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from table_witness import Reading, compare, context_id, evaluate, integer_cell, validate_table

HERE = Path(__file__).resolve().parent
MODELS = ("large", "peer", "repeated")
QUESTION_SHA = "df232f69e78e5b7b61b9aa62efcaa01c75697a7411fd80348cf55107ad9fbdcd"


def unescape(cell):
    return re.sub(r"\\([n\\p])", lambda m: {"n": "\n", "p": "|", "\\": "\\"}[m[1]], cell)


def original_table(root, row):
    path = row["source"]
    if not re.fullmatch(r"csv/[0-9]+-csv/[0-9]+\.tsv", path):
        raise ValueError("unexpected table path")
    raw = (root / path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != row["table_sha256"]:
        raise ValueError(f"changed table for {row['id']}")
    table = [[unescape(s) for s in line.split("\t")] for line in raw.decode().splitlines()]
    validate_table(table)
    return table


def reading(row, model, shape):
    proposal = row[shape][model]
    if proposal is None:
        return None
    return Reading(proposal["value"], proposal["op"], tuple(proposal["rows"]), proposal["column"])


def verify_sources(root, rows):
    source = root / "data" / "pristine-unseen-tables.tsv"
    if hashlib.sha256(source.read_bytes()).hexdigest() != QUESTION_SHA:
        raise ValueError("changed WikiTableQuestions test split")
    with source.open(encoding="utf-8", newline="") as f:
        original = {r["id"]: r for r in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE)}
    for row in rows:
        case = original[row["id"]]
        if case["context"][:-4] + ".tsv" != row["source"] or integer_cell(case["targetValue"]) != row["reference"]:
            raise ValueError(f"question or reference mismatch for {row['id']}")
        table = original_table(root, row)
        meta = (root / row["source"].replace("csv/", "page/").replace("-csv/", "-page/")).with_suffix(".json")
        context = {"question": unescape(case["utterance"]), "title": json.loads(meta.read_bytes())["title"], "table": table}
        if context_id(context) != row["context_id"]:
            raise ValueError(f"context mismatch for {row['id']}")
        for shape in ("readings", "tagged"):
            for model in MODELS:
                saved = row[shape][model]
                if saved is None:
                    continue
                verified = evaluate(table, {k: saved[k] for k in ("op", "rows", "column")})
                if verified != reading(row, model, shape):
                    raise ValueError(f"reading mismatch for {row['id']} / {model} / {shape}")


def number_agreement(first, second):
    return first if first is not None and first == second else None


def answers(row):
    result = {f"{m}/direct": v for m, v in row["direct"].items()}
    expr = row["expressions"]
    for m in MODELS:
        result[f"{m}/expression"] = expr[m]["value"]
    for m in ("peer", "repeated"):
        result[f"large+{m}/expression"] = number_agreement(expr["large"]["value"], expr[m]["value"])
    for shape in ("readings", "tagged"):
        readings = {m: reading(row, m, shape) for m in MODELS}
        for model, saved in readings.items():
            result[f"{model}/{shape}"] = saved.value if saved else None
        for m in ("peer", "repeated"):
            for mode in ("value", "evidence"):
                result[f"large+{m}/{shape}-{mode}"] = compare(readings["large"], readings[m], mode)["answer"]
    return result


def matched_coverage(rows, count, model, metric):
    groups = {}
    for row in rows:
        entry = row["expressions"][model]
        confidence = entry[metric]
        if entry["value"] is None or confidence is None:
            continue
        key = tuple(confidence) if isinstance(confidence, list) else confidence
        groups.setdefault(key, []).append(row)
    remaining, correct, expected = count, 0, 0.0
    for key in sorted(groups, reverse=True):
        group = sorted(groups[key], key=lambda r: hashlib.sha256(("fusion-score-tie-1:" + r["id"]).encode()).digest())
        take = min(remaining, len(group))
        hits = [r["expressions"][model]["value"] == r["reference"] for r in group]
        correct += sum(hits[:take])
        expected += take * sum(hits) / len(group)
        remaining -= take
        if not remaining:
            break
    return {"requested": count, "answered": count - remaining, "correct": correct,
            "expected_correct_over_ties": round(expected, 3)}


def dispatch_cost(rows, shape, first, second):
    """Replay unconditional calls and the same calls after first-receipt validation."""
    form = {"readings": "witness", "tagged": "tagged", "expressions": "expr"}[shape]
    unconditional = Counter(calls=0, input_tokens=0, output_tokens=0)
    sequential = unconditional.copy()
    for row in rows:
        usable = (row[shape][first]["value"] if shape == "expressions" else row[shape][first]) is not None
        for index, model in enumerate((first, second)):
            inputs, outputs = row["tokens"][f"{model}-{form}"]
            usage = {"calls": 1, "input_tokens": inputs, "output_tokens": outputs}
            unconditional.update(usage)
            if index == 0 or usable:
                sequential.update(usage)
    return {"always_call_both": unconditional, "after_first_validation": sequential}


def overlap(rows, shape, partner):
    counts = Counter(both_wrong=0, same_wrong_value=0, same_wrong_evidence=0, at_least_one_correct=0)
    for row in rows:
        left, right = (reading(row, model, shape) for model in ("large", partner))
        gold = row["reference"]
        if any(r is not None and r.value == gold for r in (left, right)):
            counts["at_least_one_correct"] += 1
        elif left is not None and right is not None:
            counts["both_wrong"] += 1
            counts["same_wrong_value"] += left.value == right.value
            counts["same_wrong_evidence"] += left == right
    return counts


def replay(rows):
    if len({r["id"] for r in rows}) != len(rows) or len({r["source"] for r in rows}) != len(rows):
        raise ValueError("duplicate question or source table")
    scored = [row for row in rows if row["reference"] is not None]
    policies = {}
    for row in scored:
        for name, value in answers(row).items():
            outcome = "abstained" if value is None else "correct" if value == row["reference"] else "wrong"
            policies.setdefault(name, Counter(correct=0, wrong=0, abstained=0))[outcome] += 1
    pair = policies["large+peer/expression"]
    count = pair["correct"] + pair["wrong"]
    controls = {f"{m}/{metric}": matched_coverage(scored, count, m, metric)
                for m in ("large", "peer") for metric in ("grounding", "mean_logprob")}
    dispatch = {f"{first}-then-{second}/{shape}": dispatch_cost(rows, shape, first, second)
                for shape in ("expressions", "readings", "tagged")
                for first, second in (("large", "peer"), ("peer", "large"))}
    errors = {f"large+{partner}/{shape}": overlap(scored, shape, partner)
              for shape in ("readings", "tagged") for partner in ("peer", "repeated")}
    return {"questions": len(rows), "scored": len(scored), "policies": policies,
            "matched_coverage": controls, "dispatch": dispatch, "overlap": errors}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-source", type=Path, metavar="WIKITABLEQUESTIONS")
    options = parser.parse_args()
    cases = [json.loads(line) for line in (HERE / "observations.jsonl").read_text().splitlines()]
    if options.verify_source:
        verify_sources(options.verify_source, cases)
    print(json.dumps(replay(cases), indent=2, sort_keys=True))
