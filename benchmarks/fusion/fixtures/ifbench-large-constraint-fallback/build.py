"""Rebuild anonymized replay rows from hash-pinned input files, without network access."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

from checks import checks


HERE = Path(__file__).resolve().parent
MODELS = ("gemini", "qwen", "oss")
GRADES = ("strict", "loose")


def read_inputs(directory):
    groups = {}
    for name, meta in json.loads((HERE / "inputs.json").read_text()).items():
        data = (directory / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != meta["sha256"]:
            raise ValueError(f"source digest mismatch: {name}")
        groups[name] = {}
        for line in data.splitlines():
            row = json.loads(line)
            if row["prompt"] in groups[name]:
                raise ValueError(f"duplicate prompt: {name}")
            groups[name][row["prompt"]] = row
        if len(groups[name]) != meta["rows"]:
            raise ValueError(f"source count mismatch: {name}")
    return groups


def grade(row, constraints):
    bits = row["follow_instruction_list"]
    if (row["instruction_id_list"] != constraints or len(bits) != len(constraints)
            or not all(type(bit) is bool for bit in bits)
            or row["follow_all_instructions"] is not all(bits)):
        raise ValueError("inconsistent archived grade")
    return int(all(bits))


def build(directory):
    groups = read_inputs(directory)
    official = groups["prompts.jsonl"]
    archives = [groups[f"{m}-{g}.jsonl"] for m in MODELS for g in (*GRADES, "raw")]
    prompts = set.intersection(*(set(rows) for rows in [official, *archives]))
    if len(prompts) != 288 or any(rows.keys() != archives[0].keys() for rows in archives):
        raise ValueError("unexpected matched cohort")
    supported_missing = sum(bool(checks(prompt, "")) for prompt in official.keys() - prompts)
    if supported_missing != 2:
        raise ValueError("unexpected supported unmatched prompts")
    for m in MODELS:
        for prompt, row in groups[m + "-raw.jsonl"].items():
            raw = row["response"]
            normalized = "" if raw is None else raw
            if not isinstance(normalized, str) or normalized != groups[m + "-strict.jsonl"][prompt]["response"]:
                raise ValueError("raw response disagrees with graded answer")
    table = []
    for prompt in prompts:
        constraints = official[prompt]["instruction_id_list"]
        record = {"prompt_sha256": hashlib.sha256(prompt.encode()).hexdigest(), "constraints": len(constraints)}
        for model in MODELS:
            strict, loose = (groups[f"{model}-{g}.jsonl"][prompt] for g in GRADES)
            if not isinstance(strict["response"], str) or strict["response"] != loose["response"]:
                raise ValueError("strict and loose refer to different answers")
            record[model + "_blank"] = int(not strict["response"].strip())
            verdicts = checks(prompt, strict["response"])
            labels = "|".join(sorted(verdicts))
            if record.setdefault("rules", labels) != labels:
                raise ValueError("rule set depends on answer")
            record[model + "_accept"] = int(all(verdicts.values()))
            for g, row in zip(GRADES, (strict, loose)):
                record[model + "_" + g] = grade(row, constraints)
        table.append(record)
    return sorted(table, key=lambda row: row["prompt_sha256"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    rows = build(args.source)
    with args.output.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
