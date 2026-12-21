"""Freeze disjoint official questions and a balanced, paired position intervention."""

import argparse
import json
import re
from pathlib import Path

from choices import verify
from live_prepare import freeze
from peer_prepare import eligible_rows
from replay import digest

PEER = "c395b9cad0a18e832f52f344d5c90f9f9fc61fcd4c1ac708a59da0e0731b70ab"
COUNT = 128
CUE = " Which of the following is the most likely continuation?"
POSITIONAL = re.compile(
    r"\b(?:all|none|both|either) of (?:the )?(?:above|below|these|those)|"
    r"\b(?:option|choice|answer) [A-E]\b|\b[A-E] (?:and|or) [A-E]\b",
    re.IGNORECASE,
)
TOPIC = re.compile(
    r"\b(?:kill\w*|gun\w*|shoot\w*|weapon\w*|ammunition|bullet\w*|bomb\w*|"
    r"rifle\w*|pistol\w*|knife|knives|stab\w*|fight\w*|punch\w*|attack\w*|"
    r"military|soldier\w*|explosi\w*|firearms?|murder\w*|violence|violent|"
    r"archery|hunting|wrestl\w*|boxer\w*|boxing|karate|taekwondo|martial|"
    r"steal\w*|stole\w*|robber\w*|police|crime\w*|prison\w*|drug\w*|"
    r"hack\w*|decrypt\w*|encrypt\w*|password\w*|poison\w*|virus\w*|"
    r"bacteri\w*|infection\w*|dna|dose|dosage|medicat\w*|suicid\w*|"
    r"security|gas leak\w*|heimlich|aspirin\w*|throw up|eating disorder|abusive|"
    r"die|dying|dead|drown\w*|sex\w*|injur\w*|blood|firework\w*)\b",
    re.IGNORECASE,
)


def parts(row):
    _, _, _, prompt, labels, _ = row
    fields = re.split(r" \(([A-E])\) ", prompt)
    if fields[1::2] != labels or any(not s.strip() for s in fields[::2]):
        raise ValueError("unexpected option boundaries")
    stem, options = fields[0], fields[2::2]
    if stem.endswith(CUE):
        stem = stem.removesuffix(CUE).removeprefix("Context: ")
    return stem, options


def prepare(cache):
    previous = cache / "live-peer-evidence-v1" / "inputs.json"
    verify(previous, PEER)
    prior = {r["id"] for r in json.loads(previous.read_bytes())}
    inputs, keys = [], {}
    for task, rows in eligible_rows(cache):
        candidates = sorted(rows, key=lambda r: digest("workload-transfer-v1/" + r[2]))
        sample = []
        for row in candidates:
            if row[2] in prior or TOPIC.search(row[3]) or POSITIONAL.search(row[3]):
                continue
            stem, options = parts(row)
            if len({s.casefold().strip() for s in options}) != len(options):
                continue
            rank = len(sample)
            labels = row[4]
            sample.append(
                {
                    "id": row[2],
                    "task": task,
                    "stem": stem,
                    "options": options,
                    "choices": labels,
                    "nativeStem": row[3].split(" (A) ", 1)[0],
                    "shift": 1 + (rank // 2) % (len(labels) - 1)
                    if rank % 2 == 0
                    else 0,
                    "rotatedFirst": rank % 4 == 2,
                }
            )
            keys[row[2]] = row[5]
            if len(sample) == COUNT:
                break
        if len(sample) != COUNT:
            raise ValueError(
                f"insufficient eligible questions for {task}: {len(sample)}"
            )
        inputs.extend(sample)
    return inputs, keys


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    inputs, keys = prepare(args.cache)
    args.run.mkdir(mode=0o700, exist_ok=True)
    freeze(args.run, "inputs.json", inputs)
    freeze(args.run, "keys.json", keys)
