"""Rebuild the letter-only evaluation table from the two public archives."""

import argparse
import csv
import hashlib
import json
import string
import sys
from collections import Counter
from pathlib import Path

import pyarrow.parquet as pq


SUBJECTS = ("business", "economics", "history", "philosophy")
MODELS = {
    "mistral": "Mistral-Large-2407/results",
    "deepseek": "DeepSeek-V2-Chat-0628/results",
    "hanami": "L3.1-70B-Hanami-x1-fp8-dynamic",
}


def key(record):
    data = json.dumps([record["question"], record["options"]], ensure_ascii=False,
                      separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def table(root, pins, allow_label_mismatch):
    for name, expected in pins.items():
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"source digest mismatch: {name}")
    official = root / "official/data/test-00000-of-00001.parquet"
    cols = ["question_id", "category", "question", "options", "answer", "answer_index"]
    rows = {}
    counts = Counter()
    for batch in pq.ParquetFile(official).iter_batches(columns=cols):
        for record in batch.to_pylist():
            subject = record["category"]
            if subject not in SUBJECTS:
                continue
            digest = key(record)
            n = len(record["options"])
            answer = record["answer"]
            if not (2 <= n <= 10 and len(answer) == 1 and answer in string.ascii_uppercase[:n]
                    and record["answer_index"] == string.ascii_uppercase.index(answer)):
                raise ValueError("invalid official answer")
            row = dict(key=digest, subject=subject, options=n, answer=answer)
            if digest in rows:
                if row != rows[digest]:
                    raise ValueError("conflicting duplicate question")
                counts["duplicate_official"] += 1
            rows[digest] = row
    for model, folder in MODELS.items():
        seen = set()
        for subject in SUBJECTS:
            path = root / "results" / folder / f"{subject}_result.json"
            for record in json.loads(path.read_bytes()):
                digest = key(record)
                if digest not in rows:
                    counts[f"{model}_unmatched"] += 1
                    continue
                if digest in seen:
                    raise ValueError(f"duplicate model input: {model} {digest}")
                seen.add(digest)
                row = rows[digest]
                if record["category"] != subject or row["subject"] != subject:
                    raise ValueError("subject mismatch")
                if record["answer"] != row["answer"] or record["answer_index"] != ord(row["answer"]) - ord("A"):
                    counts[f"{model}_label_mismatch"] += 1
                    if not allow_label_mismatch:
                        continue
                raw = record["pred"]
                letter = raw.strip().upper() if isinstance(raw, str) else ""
                if len(letter) == 1 and letter in string.ascii_uppercase[:row["options"]]:
                    row[model] = letter
                else:
                    counts[f"{model}_invalid"] += 1
        counts[f"{model}_missing"] = len(rows.keys() - seen)
    return rows, counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--allow-label-mismatch", action="store_true",
                        help="keep aligned predictions when the archive and official answer keys differ")
    args = parser.parse_args()
    pins = json.loads(Path(__file__).with_name("sources.json").read_bytes())
    rows, inventory = table(args.root, pins, args.allow_label_mismatch)
    print(json.dumps(inventory, sort_keys=True), file=sys.stderr)
    writer = csv.DictWriter(sys.stdout, ["key", "subject", "options", "answer", *MODELS],
                            lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows[k] for k in sorted(rows))
