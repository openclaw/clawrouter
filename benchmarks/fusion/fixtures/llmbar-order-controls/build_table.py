"""Rebuild semantic pairwise votes from a pinned checkout of Princeton's LLMBar."""

import argparse
import csv
import hashlib
import json
import re
import sys
from collections import defaultdict, deque
from pathlib import Path

SPLITS = ("Natural", "Adversarial/GPTInst", "Adversarial/GPTOut", "Adversarial/Manual", "Adversarial/Neighbor")
PANELS = {"gpt": "GPT-4/CoT", "llama": "LLaMA2/CoT", "falcon": "Falcon/CoT", "repeat": "GPT-4/Swap"}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def texts(row):
    return row["input"], row["output_1"], row["output_2"]


def semantic(winner, first_is_a):
    if winner is None:
        return ""
    if winner not in ("1", "2"):
        raise ValueError(f"unexpected winner: {winner!r}")
    return "A" if (winner == "1") == first_is_a else "B"


def votes(record, first_is_a, parsing):
    views = {}
    for swap in (False, True):
        stage = record["results"][0][f"swap = {swap}"]
        # The archive winner already refers to the two original output fields.
        # Cross-check it against the publisher's parser on the presented text.
        completion = stage["completion"][0]
        parsed = next((key for key, pattern in parsing.items() if re.search(pattern, completion)), None)
        presented_a = first_is_a != swap
        winner = semantic(stage["winner"], first_is_a)
        if semantic(parsed, presented_a) != winner:
            raise ValueError("saved vote differs from parsed semantic winner")
        views["a" if presented_a else "b"] = (winner, completion)
    return views


def build(root):
    pins = json.loads(Path(__file__).with_name("sources.json").read_text())["sha256"]

    def read(path):
        data = (root / path).read_bytes()
        if sha(data) != pins[path]:
            raise ValueError(f"source digest mismatch: {path}")
        return json.loads(data)

    config = {name: read(f"LLMEvaluator/evaluators/config/{panel}.json")[0] for name, panel in PANELS.items()}
    if config["gpt"] != config["repeat"]:
        raise ValueError("GPT-4 repeat module differs from the standalone module")
    records = {}
    total = 0
    for split in SPLITS:
        base = f"Dataset/LLMBar/{split}"
        datasets = {}
        for name, panel in PANELS.items():
            joined = defaultdict(deque)
            for prediction in read(f"{base}/evaluators/{panel}/result.json"):
                joined[texts(prediction)].append(prediction)
            datasets[name] = joined
        for item in read(f"{base}/dataset.json"):
            total += 1
            identity = texts(item)
            prompt, first, second = identity
            if first == second or type(item["label"]) is not int or item["label"] not in (1, 2):
                raise ValueError("unscorable source pair")
            a, b = sorted((first, second))
            key = sha(json.dumps([prompt, a, b], ensure_ascii=False, separators=(",", ":")).encode())
            answer = semantic(str(item["label"]), first == a)
            row = {"key": key, "instruction": sha(prompt.encode()), "split": split, "answer": answer}
            model_views = {}
            for name, joined in datasets.items():
                if not joined[identity]:
                    raise ValueError(f"missing {name} prediction for {key}")
                record = joined[identity].popleft()
                if record["label"] != item["label"]:
                    raise ValueError(f"label mismatch for {key}")
                model_views[name] = votes(record, first == a, config[name]["parsing"])
                for view, (winner, _) in model_views[name].items():
                    row[f"{name}_{view}"] = winner
            for view in ("a", "b"):
                row[f"same_text_{view}"] = int(model_views["gpt"][view][1] == model_views["repeat"][view][1])
            if key in records and records[key]["answer"] != answer:
                raise ValueError(f"conflicting official labels for {key}")
            records.setdefault(key, row)
        if any(queue for joined in datasets.values() for queue in joined.values()):
            raise ValueError(f"extra votes in {split}")
    fields = ["key", "instruction", "split", "answer"]
    fields += [f"{name}_{view}" for name in PANELS for view in ("a", "b")]
    writer = csv.DictWriter(sys.stdout, fieldnames=fields + ["same_text_a", "same_text_b"], lineterminator="\n")
    writer.writeheader()
    writer.writerows(records[key] for key in sorted(records))
    print(f"{total} official rows, {len(records)} unique pairs", file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    build(parser.parse_args().root)
