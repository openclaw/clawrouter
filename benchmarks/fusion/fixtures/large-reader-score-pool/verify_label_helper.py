"""Check every held-out decision through the caller's score-pooling CLI."""

import argparse
import json
import math
import subprocess
from pathlib import Path

from fetch import MANIFEST
from replay import (
    MODELS,
    SUBJECTS,
    TRANSFER,
    labels,
    load_rows,
    probabilities,
    readings,
    winner,
)

ROOT = Path(__file__).resolve().parents[4]
MODEL_IDS = (
    "Qwen/Qwen1.5-110B-Chat",
    "mistralai/Mixtral-8x22B-Instruct-v0.1",
    "databricks/dbrx-instruct",
)


def subject_packets(cache, manifest, weights, subject):
    truth, inventory = labels(load_rows(cache, manifest, "gold", subject), subject)
    readers = [
        readings(load_rows(cache, manifest, m, subject), truth, inventory)
        for m in MODELS[:3]
    ]
    packets, expected = [], []
    for k, gold in truth.items():
        packet, probs = [], []
        for reader, name in zip(readers, MODEL_IDS, strict=True):
            prompt, vector, tokens = reader[k]
            packet.append(
                {
                    "prompt": prompt,
                    "model": name,
                    "scores": [
                        {"label": label, "tokenId": token, "logprob": score}
                        for label, token, score in zip(
                            "ABCD", tokens, vector, strict=True
                        )
                    ],
                }
            )
            probs.append(probabilities(vector))
        support = [
            math.fsum(w * p for w, p in zip(weights, col, strict=True)) / 10
            for col in zip(*probs, strict=True)
        ]
        for _ in range(inventory[k]):
            packets.append(json.dumps(packet) + "\n")
            expected.append((gold, support))
    return packets, expected


def run_subject(cache, manifest, weights, subject, entry):
    packets, expected = subject_packets(cache, manifest, weights, subject)
    process = subprocess.run(
        ["node", entry],
        input="".join(packets),
        text=True,
        stdout=subprocess.PIPE,
        check=True,
    )
    for line, (gold, support) in zip(
        process.stdout.splitlines(), expected, strict=True
    ):
        out = json.loads(line)
        if out["choice"] != "ABCD"[winner(support)] or not all(
            math.isclose(out["support"][label], p, rel_tol=1e-12, abs_tol=1e-15)
            for label, p in zip("ABCD", support, strict=True)
        ):
            raise ValueError("caller differs from archived score rule")
        yield out, out["choice"] == "ABCD"[gold]


def verify(cache, *, early=False):
    manifest = json.loads(MANIFEST.read_bytes())
    study = json.loads(MANIFEST.with_name("results.json").read_bytes())
    weights = study["weights_in_tenths"]["weighted"][:3]
    entry = (
        Path(__file__).with_name("replay-label-reads.mjs")
        if early
        else ROOT / "scripts/fusion-label-scores.mjs"
    )
    result = {}
    cohorts = (
        {"development": SUBJECTS, "held": TRANSFER} if early else {"held": TRANSFER}
    )
    for cohort, subjects in cohorts.items():
        counts = {m: 0 for m in MODEL_IDS}
        matched = correct = 0
        for subject in subjects:
            for out, hit in run_subject(cache, manifest, weights, subject, entry):
                matched += 1
                correct += hit
                calls = out["callbacks"] if early else list(MODEL_IDS)
                if calls not in (list(MODEL_IDS[:2]), list(MODEL_IDS)):
                    raise ValueError("invalid reader dispatch order")
                for m in calls:
                    counts[m] += 1
        result[cohort] = {
            "matched": matched,
            "correct": correct,
            "reader_vectors": sum(counts.values()),
            "per_reader": counts,
            "full_reader_vectors": 3 * matched,
            "skipped_third": matched - counts[MODEL_IDS[2]],
        }
    target = study["transfer"]["pooled"]
    held = result["held"]
    if (held["matched"], held["correct"]) != (
        target["items"],
        target["correct"]["weighted"],
    ):
        raise ValueError("held-out outcomes differ")
    if early:
        if any(not v["skipped_third"] for v in result.values()):
            raise ValueError("no saved calls in a cohort")
        return result
    return {k: held[k] for k in ("matched", "correct", "reader_vectors")}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument(
        "--early",
        action="store_true",
        help="compare actual selective reader callbacks against complete pooling",
    )
    args = p.parse_args()
    print(
        json.dumps(
            verify(args.cache, early=args.early),
            sort_keys=True,
            indent=2 if args.early else None,
        )
    )
