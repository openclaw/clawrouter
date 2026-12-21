"""Check every held-out decision through the caller's score-pooling CLI."""

import argparse
import json
import math
import subprocess
from pathlib import Path

from fetch import MANIFEST
from replay import MODELS, TRANSFER, labels, load_rows, probabilities, readings, winner

ROOT = Path(__file__).resolve().parents[4]
MODEL_IDS = (
    "Qwen/Qwen1.5-110B-Chat",
    "mistralai/Mixtral-8x22B-Instruct-v0.1",
    "databricks/dbrx-instruct",
)


def verify(cache):
    manifest = json.loads(MANIFEST.read_bytes())
    study = json.loads(MANIFEST.with_name("results.json").read_bytes())
    weights = study["weights_in_tenths"]["weighted"][:3]
    count = correct = 0
    for subject in TRANSFER:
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
        process = subprocess.run(
            ["node", ROOT / "scripts/fusion-label-scores.mjs"],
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
            count += 1
            correct += out["choice"] == "ABCD"[gold]
    target = study["transfer"]["pooled"]
    if (count, correct) != (target["items"], target["correct"]["weighted"]):
        raise ValueError("held-out outcomes differ")
    return {"matched": count, "correct": correct, "reader_vectors": 3 * count}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    print(json.dumps(verify(p.parse_args().cache), sort_keys=True))
