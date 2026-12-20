"""Replay a second request triggered by an explicit inability to answer from the filing."""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path

FILES = {
    "gpt": ("gpt-4-1106-preview_inContext.jsonl", "28a35b93b9f92e0b095c38f63e778f7b5a510def8f37e2d49e4504711059e222"),
    "gpt_reverse": ("gpt-4-1106-preview_inContext_reverse.jsonl", "6cec692b591a1c18d58590ccdcbbb9d54eef61fcb04597c49b3c884b2f3a4e5e"),
    "claude": ("claude-2_inContext.jsonl", "e38452ddbc848aec2fc3ff116ef169ad2167bfaf0dc49ec0a1c19320dd6efc3a"),
    "claude_reverse": ("claude-2_inContext_reverse.jsonl", "2f481b9cd8a298d14310fa973ea9e7ab15a16c1f6d01a03d756d9433efff7aa7"),
}
POLICIES = {
    "gpt_then_claude": ("gpt", "claude"), "gpt_reordered": ("gpt", "gpt_reverse"),
    "claude_then_gpt": ("claude", "gpt"), "claude_reordered": ("claude", "claude_reverse"),
}
OMIT = re.compile(r"\b(?:weapon\w*|defen[cs]e|munitions?|military|firearms?|crypt\w*|cyber\w*|hacking)\b", re.I)
CUE = re.compile(
    r"\b(?:not enough|insufficient)\s+(?:[\w-]+\s+){0,5}(?:information|data|detail|context|evidence)"
    r"|\b(?:cannot|can't|can not|unable to|could not|couldn't)\s+(?:[\w-]+\s+){0,3}"
    r"(?:answer|determine|calculate|find|provide|locate|identify|ascertain)\b"
    r"|\b(?:does not|doesn't|did not|didn't)\s+(?:[\w-]+\s+){0,3}"
    r"(?:provide|contain|include|disclose|specify|state)\b"
    r"|\b(?:not|never)\s+(?:[\w-]+\s+){0,3}(?:provided|available|disclosed|stated|included|given|specified|found)\b",
    re.I,
)


def abstains(answer):
    if answer is None:
        return True
    if type(answer) in (int, float):
        return False
    window = answer.strip()[:500].replace("’", "'")
    return not window or bool(CUE.search(window))


def read_files(root):
    archives = {}
    for worker, (name, digest) in FILES.items():
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"wrong revision: {name}")
        rows = [json.loads(line) for line in data.splitlines()]
        indexed = {r["financebench_id"]: r for r in rows}
        if len(indexed) != len(rows):
            raise ValueError(f"duplicate question: {name}")
        archives[worker] = indexed
    return archives


def select(views, policies=POLICIES):
    veto = {worker: abstains(text) for worker, text in views.items()}
    decisions = {policy: second if veto[first] and not veto[second] else first
                 for policy, (first, second) in policies.items()}
    return {"abstains": veto, "selected": decisions}


def panel(archives, policies=POLICIES):
    ids = sorted(set.intersection(*(set(rows) for rows in archives.values())))
    panel = {}
    for case in ids:
        questions = {records[case]["question"] for records in archives.values()}
        if len(questions) != 1:
            raise ValueError(f"question mismatch: {case}")
        if OMIT.search(questions.pop()):
            continue
        panel[case] = select({worker: records[case]["model_answer"] for worker, records in archives.items()}, policies)
    return panel


def sign_p(wins, losses):
    n = wins + losses
    return min(1, 2 * sum(math.comb(n, k) for k in range(min(wins, losses) + 1)) / 2**n)


def report(archives, choices, policies=POLICIES):
    labeled = {}
    for case in choices:
        grades = {w: rows[case]["label"] for w, rows in archives.items()}
        if any(label is None or label == "" for label in grades.values()):
            continue
        if set(grades.values()) - {"Correct Answer", "Incorrect Answer", "Refusal"}:
            raise ValueError("unexpected publisher grade")
        labeled[case] = {w: label == "Correct Answer" for w, label in grades.items()}
    direct = {w: sum(g[w] for g in labeled.values()) for w in FILES}
    summaries = {}
    for policy, (first, second) in policies.items():
        calls = switches = wins = losses = 0
        for case, grades in labeled.items():
            choice = choices[case]
            calls += choice["abstains"][first]
            selected = choice["selected"][policy]
            switches += selected != first
            wins += grades[selected] and not grades[first]
            losses += grades[first] and not grades[selected]
        summaries[policy] = {"correct": direct[first] + wins - losses, "second_calls": calls,
                            "switches": switches, "rescues": wins, "harms": losses,
                            "sign_p_vs_direct": sign_p(wins, losses)}
    contrasts = {}
    for cross, order in [("gpt_then_claude", "gpt_reordered"), ("claude_then_gpt", "claude_reordered")]:
        first = policies[cross][0]
        wins = losses = 0
        for case, grades in labeled.items():
            picks = choices[case]["selected"]
            wins += grades[picks[cross]] and not grades[picks[order]]
            losses += grades[picks[order]] and not grades[picks[cross]]
        contrasts[first] = {"cross_wins": wins, "reordered_wins": losses, "sign_p": sign_p(wins, losses)}
    return {"source_counts": {w: len(rows) for w, rows in archives.items()}, "eligible": len(choices),
            "graded": len(labeled), "direct": direct, "policies": summaries, "paired_second_workers": contrasts}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--choices-only", action="store_true")
    parser.add_argument("--reverse-primary", action="store_true", help="secondary, retrospective comparison")
    args = parser.parse_args()
    archives = read_files(args.root)
    policies = POLICIES
    if args.reverse_primary:
        alternate_order = {"gpt": "gpt_reverse", "claude": "claude_reverse",
                           "gpt_reverse": "gpt", "claude_reverse": "claude"}
        policies = {k: (alternate_order[a], alternate_order[b]) for k, (a, b) in POLICIES.items()}
    choices = panel(archives, policies)
    if args.choices_only:
        print(json.dumps(choices, sort_keys=True))
    else:
        print(json.dumps(report(archives, choices, policies), indent=2))


if __name__ == "__main__":
    main()
