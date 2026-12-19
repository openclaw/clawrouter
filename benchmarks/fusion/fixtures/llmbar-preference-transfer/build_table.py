"""Join published preferences to their original and reversed judge predictions."""

import argparse
import csv
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

PANELS = {"gpt": "GPT-4/Vanilla_NoRules", "palm": "PaLM2/Vanilla_NoRules",
          "gpt_evidence": "GPT-4/Metrics_Reference", "palm_evidence": "PaLM2/Metrics_Reference"}
SPLITS = ("FairEval", "LLMEval^2", "MT-Bench")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def texts(row):
    return row["input"], row["output_1"], row["output_2"]


def semantic(winner, first_is_a):
    if winner is None:
        return ""
    if winner not in ("1", "2"):
        raise ValueError("unknown winner")
    return "A" if (winner == "1") == first_is_a else "B"


def build(root):
    pins = json.loads(Path(__file__).with_name("sources.json").read_text())["sha256"]

    def read(path):
        data = (root / path).read_bytes()
        if digest(data) != pins[path]:
            raise ValueError("source digest mismatch: " + path)
        return json.loads(data)

    previous = set()
    for path in pins:
        if path.startswith(("Dataset/LLMBar/", "Dataset/CaseStudy/")) and path.endswith("/dataset.json"):
            previous.update(digest(r["input"].encode()) for r in read(path))
    settings = {name: read(f"LLMEvaluator/evaluators/config/{panel}.json")[-1] for name, panel in PANELS.items()}
    for name in ("gpt", "palm"):
        baseline = {k: v for k, v in settings[name].items() if k != "prompt"}
        evidence = {k: v for k, v in settings[name + "_evidence"].items() if k != "prompt"}
        if baseline != evidence:
            raise ValueError("unmatched final decoding settings")
    rows, golds = {}, {}
    counts = Counter()
    for split in SPLITS:
        folder = f"Dataset/Processed/{split}"
        judges = {}
        for name, panel in PANELS.items():
            predictions = read(f"{folder}/evaluators/{panel}/result.json")
            judges[name] = {texts(p): p for p in predictions}
            if len(judges[name]) != len(predictions):
                raise ValueError("ambiguous prediction join")
        for item in read(folder + "/dataset.json"):
            counts["raw"] += 1
            ident = texts(item)
            prompt, first, second = ident
            low, high = sorted([first, second])
            key = digest(json.dumps([prompt, low, high], ensure_ascii=False, separators=(",", ":")).encode())
            row = {"key": key, "instruction": digest(prompt.encode()), "split": split,
                   "answer": semantic(str(item["label"]), first == low)}
            if golds.setdefault(key, row["answer"]) != row["answer"]:
                raise ValueError("conflicting official preferences")
            for name, records in judges.items():
                record = records.pop(ident)
                if record["label"] != item["label"]:
                    raise ValueError("prediction label mismatch")
                for swapped in (False, True):
                    turn = record["results"][-1][f"swap = {swapped}"]
                    match = next((k for k, pat in settings[name]["parsing"].items()
                                  if re.search(pat, turn["completion"][0])), None)
                    a_first = (first == low) != swapped
                    vote = semantic(turn["winner"], first == low)
                    if vote != semantic(match, a_first):
                        raise ValueError("archive winner and decoded choice disagree")
                    row[name + ("_a" if a_first else "_b")] = vote
            if row["instruction"] in previous:
                counts["prior_instruction"] += 1
            elif low == high:
                counts["identical_candidates"] += 1
            elif key in rows:
                counts["duplicate_pair"] += 1
            else:
                rows[key] = row
        if any(judges.values()):
            raise ValueError("unexpected predictions")
    fields = ["key", "instruction", "split", "answer"] + [k + v for k in PANELS for v in ("_a", "_b")]
    writer = csv.DictWriter(sys.stdout, fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows[k] for k in sorted(rows))
    print(json.dumps({**counts, "scorable": len(rows)}), file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    build(parser.parse_args().root)
