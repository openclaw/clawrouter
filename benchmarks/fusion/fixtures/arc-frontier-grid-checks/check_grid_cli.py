"""Verify sparse CLI plans and delivered boards against both public frontier archives."""

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

from cell_repair import MODELS, read_sources
from program_routes import second_edition

CLI = Path(__file__).resolve().parents[4] / "scripts/fusion-grid-cascade.mjs"


def write_rows(path, rows):
    path.write_text("".join(json.dumps(r, separators=(",", ":")) + "\n" for r in rows))


def verify(tasks, panels, lead, peer, folder):
    leads = []
    peers = []
    expected_plan = []
    expected_answers = []
    counts = {
        "puzzles": 0,
        "boards": 0,
        "fallback_requests": 0,
        "lead_correct": 0,
        "delivered_correct": 0,
        "rescued": 0,
        "lost": 0,
    }
    for key, task in sorted(tasks.items()):
        a, b = panels[key][lead][0], panels[key][peer][0]
        refs = [x["output"] for x in task["test"]]
        slots = [str(i) for i in range(len(refs))]
        leads.append({"id": key, "slots": slots, "boards": a})
        missing = [slot for slot, board in zip(slots, a, strict=True) if board is None]
        if missing:
            expected_plan.append({"id": key, "slots": slots, "missing": missing})
            peers.append({"id": key, "slots": slots, "boards": b})
        expected_answers.append(
            {
                "id": key,
                "slots": slots,
                "boards": [
                    right if left is None else left
                    for left, right in zip(a, b, strict=True)
                ],
                "responses_used": 1 + bool(missing),
            }
        )
    first, second = folder / "lead.jsonl", folder / "peer.jsonl"
    write_rows(first, leads)
    planned = json.loads(subprocess.check_output(["node", CLI, "plan", first]))
    if planned != expected_plan:
        raise ValueError("sparse peer plan differs")
    write_rows(second, peers)
    delivered = [
        json.loads(line)
        for line in subprocess.check_output(
            ["node", CLI, "apply", first, second]
        ).splitlines()
    ]
    if delivered != json.loads(json.dumps(expected_answers)):
        raise ValueError(
            "CLI changed an unreviewed board or delivered an unexpected fallback"
        )
    for outcome, initial in zip(delivered, leads, strict=True):
        refs = [x["output"] for x in tasks[outcome["id"]]["test"]]
        counts["puzzles"] += 1
        counts["fallback_requests"] += outcome["responses_used"] - 1
        for a, b, gold in zip(initial["boards"], outcome["boards"], refs, strict=True):
            primary = a is not None and tuple(map(tuple, a)) == tuple(map(tuple, gold))
            correct = b == gold
            counts["boards"] += 1
            counts["lead_correct"] += primary
            counts["delivered_correct"] += correct
            counts["rescued"] += not primary and correct
            counts["lost"] += primary and not correct
    return counts


def study(first, second, scratch=None):
    v1, p1 = read_sources(first)
    v2, p2, _ = second_edition(second)
    with tempfile.TemporaryDirectory(dir=scratch) as temp:
        folder = Path(temp)
        return {
            name: verify(tasks, panels, lead, peer, folder)
            for name, tasks, panels, lead, peer in (
                ("arc1_gpt_claude", v1, p1, MODELS[0], MODELS[1]),
                ("arc1_gpt_qwen", v1, p1, MODELS[0], MODELS[2]),
                ("arc1_qwen_gpt", v1, p1, MODELS[2], MODELS[0]),
                ("arc2_gpt_claude", v2, p2, "high", "peer"),
                ("arc2_claude_gpt", v2, p2, "peer", "high"),
            )
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arc1", type=Path)
    parser.add_argument("arc2", type=Path)
    parser.add_argument("--scratch", type=Path)
    args = parser.parse_args()
    print(json.dumps(study(args.arc1, args.arc2, args.scratch), indent=2))
