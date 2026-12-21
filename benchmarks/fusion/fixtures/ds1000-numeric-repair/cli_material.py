"""Stream private draw material for a local CLI replay of a sealed numerical study."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

from numeric_study import (
    ARMS,
    HERE,
    anchors,
    ask_messages,
    attempts,
    delivered,
    original_messages,
    qualified,
    read,
    record,
)


def stream(cache):
    grade = read("grades.json")
    a = anchors(cache, "replay")
    retries, _, feedback = attempts(cache, "replay")
    if (a["seal"], retries["seal"]) != (grade["anchorSeal"], grade["retrySeal"]):
        raise ValueError("grade is not from these journals")
    for t, r in zip(qualified(cache), grade["rows"], strict=True):
        ident = t["metadata"]["problem_id"]
        if ident != r["id"] or r["library"] != t["metadata"]["library"]:
            raise ValueError("unknown task")
        messages = original_messages(t)
        _, first = record(a, str(ident))
        sample = feedback.get(ident)
        peers = {}
        for arm, score in r["scores"].items():
            if arm == "reference":
                continue
            rid, native = (
                record(a, str(ident))
                if arm == "anchor"
                else record(retries, f"{ident}/{arm}")
            )
            digest = hashlib.sha256(native["answer"].encode()).hexdigest()
            if score["request"] != rid or score["answer_sha256"] != digest:
                raise ValueError("wrong source for graded answer")
            peer = {
                "text": native["answer"],
                "stop": native["stop"],
                "usable": delivered(native) is not None,
                "public": score["public"],
                "full": score["full"],
                "held": all(score["held"]),
                "promptTokens": native["prompt_tokens"],
                "outputTokens": native["output_tokens"],
            }
            if arm != "anchor":
                peer["messages"] = (
                    ask_messages(messages, "repair", delivered(first), sample)
                    if ARMS[arm][1]
                    else messages
                )
            peers[arm] = peer
        yield {
            "id": ident,
            "library": r["library"],
            "messages": messages,
            "draws": peers,
            "feedback": {k: sample[k] for k in ("input", "expected", "actual")}
            if sample
            else None,
        }


def replay_cli(rows, *args):
    with subprocess.Popen(
        ["node", HERE / "cli_replay.mjs", *args], stdin=subprocess.PIPE, text=True
    ) as child:
        try:
            for row in rows:
                child.stdin.write(json.dumps(row, separators=(",", ":")) + "\n")
        finally:
            child.stdin.close()
        if child.wait():
            raise RuntimeError("checked-text replay did not match the published policy")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    replay_cli(stream(p.parse_args().cache))
