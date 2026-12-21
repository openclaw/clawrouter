"""Regrade single-line Markdown code spans from the sealed blind submissions."""

import json
import re
import sys
from pathlib import Path

from draws import program
from grade import HERE, execute, passes, stages

BLIND = ("qwen", "llama", "gemma", "qwenBlind")


def span(text):
    if text is None:
        return None
    matched = re.fullmatch(r"`([^`\r\n]+)`", text)
    if matched is None:
        return None
    return matched[1].strip() or None


def observations(cache):
    tasks, seals, _, draws = stages(cache)
    raw = json.loads((HERE / "grades.json").read_bytes())
    if seals != raw["seals"]:
        raise ValueError("raw grades and receipts differ")
    jobs, targets = [], []
    for task, row in zip(tasks, raw["rows"], strict=True):
        if task["id"] != row["id"]:
            raise ValueError("query order differs")
        for arm in BLIND:
            draw = draws.get((task["id"], arm))
            if draw is None:
                continue
            request, receipt = draw
            if row["scores"][arm]["request"] != request:
                raise ValueError("response key differs")
            code = span(program(receipt))
            if code is not None:
                cases = task["public"] + task["held"]
                jobs.append((code, cases))
                targets.append((task["id"], arm, request, len(task["public"])))
    values = []
    for start in range(0, len(jobs), 32):
        batch = jobs[start : start + 32]
        for target, (_, cases), outcomes in zip(
            targets[start : start + 32], batch, execute(cache, batch), strict=True
        ):
            ident, arm, request, cut = target
            checks = [passes(o, c) for o, c in zip(outcomes, cases, strict=True)]
            values.append(
                {
                    "id": ident,
                    "arm": arm,
                    "request": request,
                    "public": checks[:cut],
                    "held": checks[cut:],
                }
            )
    return {"seals": seals, "observations": values}


if __name__ == "__main__":
    print(
        json.dumps(
            observations(Path(sys.argv[1])), sort_keys=True, separators=(",", ":")
        )
    )
