"""Check whether another frontier provider adds selectable answers on the frozen panels."""
import argparse
import json
from pathlib import Path

from replay import (MODELS, SCORES, TASKS_SHA, admissible, archive_path, blind_panel, failed_ids,
                    load_rows, unique, usage)

GEMINI = "gemini-3-pro-preview-FC"
OUTPUT_SHA = "1c9939d5399069848fdc8299c6f4637bc7694368cc299e8d31bac215c58412a9"
SCORE_SHA = "57bca7b275f6adf1774c0015402cd36873bc1d4673e024019bf44a4deb4539ee"


def select(panel, tasks, answers):
    if set(tasks) != set(answers):
        raise ValueError("third provider roster mismatch")
    choices = {}
    for case, state in panel.items():
        valid = admissible(answers[case]["result"], tasks[case]["function"])
        selected = "gemini" if not state["valid"]["opus"] and valid else "opus"
        choices[case] = {"gemini_valid": valid, "selected": selected}
    return choices


def summarize(panel, choices, failures, responses):
    calls = [(case, "opus") for case in panel]
    calls.extend((case, "gemini") for case, state in panel.items() if not state["valid"]["opus"])
    wins = losses = potential = blocked = actual = 0
    for case, state in panel.items():
        solved = case not in failures[choices[case]["selected"]]
        opus_solved = case not in failures["opus"]
        available = not opus_solved and case not in failures["gemini"]
        potential += available
        blocked += available and state["valid"]["opus"]
        actual += solved
        wins += solved and not opus_solved
        losses += opus_solved and not solved
    return {"n": len(panel), "direct_gemini": sum(case not in failures["gemini"] for case in panel),
            "actual": actual, "wins": wins, "losses": losses, "possible_rescues": potential,
            "possible_primary_admissible": blocked, "triple_oracle": sum(
                any(case not in failures[k] for k in ("opus", "gemini", "gpt")) for case in panel),
            "usage": usage(responses, calls)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tasks", type=Path)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--transfer", action="store_true")
    parser.add_argument("--choices-only", action="store_true")
    args = parser.parse_args()
    root = args.snapshot
    tasks = unique(load_rows(args.tasks, TASKS_SHA))
    responses = {k: unique(load_rows(archive_path(root, "result", model), digest))
                 for k, (model, digest) in MODELS.items()}
    panel = blind_panel(tasks, responses, args.transfer)
    responses["gemini"] = unique(load_rows(archive_path(root, "result", GEMINI), OUTPUT_SHA))
    choices = select(panel, tasks, responses["gemini"])
    if args.choices_only:
        print(json.dumps(choices, sort_keys=True))
        return
    failures = {k: failed_ids(load_rows(archive_path(root, "score", MODELS[k][0]), SCORES[k]), tasks)
                for k in ("opus", "gpt")}
    failures["gemini"] = failed_ids(load_rows(archive_path(root, "score", GEMINI), SCORE_SHA), tasks)
    print(json.dumps(summarize(panel, choices, failures, responses), indent=2))


if __name__ == "__main__":
    main()
