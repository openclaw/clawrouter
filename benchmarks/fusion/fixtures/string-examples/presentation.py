"""Separate the effects of supplying additional labels and changing the requested outputs."""

import argparse
import json
import subprocess
from collections import Counter
from hashlib import sha256
from pathlib import Path

from score import HERE, grade_stage, verify_packet

# Reuse the two measured corners. The other two require genuinely new requests.
CELLS = {
    "limited_mixed": ("primary", "primary"),
    "limited_final": ("limited_final", "qwen_full"),
    "all_mixed": ("all_mixed", "primary"),
    "all_final": ("qwen_full", "qwen_full"),
}


def summarize(cases):
    output = {}
    for name in CELLS:
        cells = [r[name] for r in cases]
        output[name] = {
            "outcomes": dict(Counter(c["outcome"] for c in cells)),
            "tokens": sum(c["tokens"] for c in cells),
            "truncated": sum(c["truncated"] for c in cells),
            "malformed_complete": sum(c["malformed_complete"] for c in cells),
        }
    changes = {}
    for first, second in (
        ("limited_mixed", "all_mixed"),
        ("limited_final", "all_final"),
        ("limited_mixed", "limited_final"),
        ("all_mixed", "all_final"),
    ):
        pairs = [
            (r[first]["outcome"] == "correct", r[second]["outcome"] == "correct")
            for r in cases
        ]
        changes[first + "_to_" + second] = {
            "rescues": sum(b and not a for a, b in pairs),
            "harms": sum(a and not b for a, b in pairs),
            "token_delta": output[second]["tokens"] - output[first]["tokens"],
        }
    return {"cells": output, "changes": changes}


def measure(folder):
    pins = json.loads((HERE / "pins.json").read_bytes())
    data = {}
    for key in ("labels", "visible"):
        raw = (folder / (key + ".json")).read_bytes()
        assert sha256(raw).hexdigest() == pins[key]
        data[key] = json.loads(raw)
    cases = {row["id"]: {} for row in data["labels"]}
    assert len(cases) == len(data["labels"]) == len(data["visible"]) == pins["cases"]
    seals = {}
    new_tokens = 0
    for mode, stages in (
        ("selection", {"primary", "qwen_full"}),
        ("presentation", {"limited_final", "all_mixed"}),
    ):
        native = json.loads(
            subprocess.check_output(["node", HERE / "infer.mjs", "score", folder, mode])
        )
        seals[mode] = native["seal"]
        if mode == "presentation":
            assert len(native["rows"]) == 2 * len(cases)
            new_tokens = sum(r["input"] + r["output"] for r in native["rows"])
        for receipt in native["rows"]:
            if receipt["stage"] not in stages:
                assert mode == "selection"
                continue
            bucket = cases[receipt["id"]]
            assert receipt["name"] == "qwen" and receipt["stage"] not in bucket
            bucket[receipt["stage"]] = receipt
    assert (
        seals["selection"]
        == json.loads((HERE / "observations.json").read_bytes())["seal"]
    )
    evidence = []
    for packet, labels in zip(data["visible"], data["labels"], strict=True):
        assert packet["id"] == labels["id"]
        verify_packet(packet, labels)
        bucket = cases[packet["id"]]
        assert bucket.keys() == {stage for stage, _ in CELLS.values()}
        row = {}
        for cell, (stage, ordering) in CELLS.items():
            r = bucket[stage]
            row[cell] = {
                "outcome": grade_stage(ordering, r, labels)["outcome"],
                "tokens": r["input"] + r["output"],
                "truncated": r["finish"] == "length",
                "malformed_complete": r["finish"] == "stop" and r["values"] is None,
            }
        evidence.append(row)
    return {
        "seals": seals,
        "new_calls": 2 * len(cases),
        "new_tokens": new_tokens,
        "cases": len(cases),
        "rows_digest": sha256(
            json.dumps(evidence, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest(),
        **summarize(evidence),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    print(json.dumps(measure(p.parse_args().folder), indent=2))
