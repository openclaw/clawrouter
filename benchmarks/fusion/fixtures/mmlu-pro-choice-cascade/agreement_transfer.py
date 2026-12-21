"""Test free-text agreement review on a separately collected large-model archive."""

import argparse
import csv
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

from build_table import MODELS, SUBJECTS, key, table
from score import calibration

HERE = Path(__file__).resolve().parent
CLI = HERE.parents[3] / "scripts/fusion-choice-cascade.mjs"
PANELS = {
    "mistral_review": ("deepseek", "hanami", "mistral"),
    "hanami_review": ("mistral", "deepseek", "hanami"),
}


def content(row, model):
    labels = "ABCDEFGHIJ"[: row["options"]]
    mentions = [
        v.upper()
        for v in re.findall(r"\(\s*([a-zA-Z0-9])\s*\)", row["texts"].get(model, ""))
    ]
    last = mentions[-1] if mentions and mentions[-1] in labels else None
    return last, len(set(mentions).intersection(labels)) > 1


def load(root):
    pins = json.loads((HERE / "sources.json").read_bytes())
    rows, _ = table(root, pins, False)
    with (HERE / "choices.csv").open() as f:
        committed = {r["key"]: r for r in csv.DictReader(f)}
    if rows.keys() != committed.keys():
        raise ValueError("official question population changed")
    for qid, row in rows.items():
        if any(str(row.get(k, "")) != v for k, v in committed[qid].items()):
            raise ValueError("reference or native baseline differs from released table")
        row["texts"] = {}
    for model, folder in MODELS.items():
        for subject in SUBJECTS:
            path = root / "results" / folder / f"{subject}_result.json"
            for record in json.loads(path.read_bytes()):
                row = rows.get(key(record))
                if (
                    row is None
                    or record["category"] != row["subject"]
                    or row["answer"] != record["answer"]
                ):
                    continue
                if record["answer_index"] != ord(row["answer"]) - ord("A"):
                    continue
                if isinstance(record["response"], str):
                    row["texts"][model] = record["response"]
    return [rows[k] for k in sorted(rows)]


def signals(rows, panel, native):
    first, second, _ = panel
    obs = []
    for row in rows:
        parsed = {m: content(row, m) for m in panel}
        answers = {m: row.get(m) if native else parsed[m][0] for m in panel}
        a, b, t = (answers[m] for m in panel)
        agreement = a is not None and a == b
        flag = agreement and any(
            parsed[m][1] and parsed[m][0] == answers[m] for m in (first, second)
        )
        obs.append(
            {
                "id": row["key"],
                "subject": row["subject"],
                "agreement": agreement,
                "flag": flag,
                "base": a if agreement else t or a or b,
                "review": t or a,
                "strict_mistral": parsed["mistral"][0],
                "native_mistral": row.get("mistral"),
                "gold": row["answer"],
            }
        )
    return obs


def qualify_cli(rows, obs, panel, tmp, verify_next=False):
    first, second, third = panel
    pairs, thirds = tmp / "pairs.jsonl", tmp / "thirds.jsonl"

    def write(path, records):
        with path.open("w") as f:
            for r in records:
                print(json.dumps(r), file=f)

    write(
        pairs,
        (
            {
                "id": r["key"],
                "option_count": r["options"],
                "first": r["texts"].get(first),
                "second": r["texts"].get(second),
            }
            for r in rows
        ),
    )
    flags = ["--review-mentioned-options", "--tie-break", "third"]
    need = [r["id"] for r in obs if not r["agreement"] or r["flag"]]
    if (
        json.loads(subprocess.check_output(["node", CLI, "plan", pairs, *flags]))
        != need
    ):
        raise ValueError("CLI review set differs")
    lookup = set(need)
    write(
        thirds,
        (
            {"id": r["key"], "third": r["texts"].get(third)}
            for r in rows
            if r["key"] in lookup
        ),
    )
    applied = subprocess.check_output(["node", CLI, "apply", pairs, thirds, *flags])
    for line, r in zip(applied.splitlines(), obs, strict=True):
        expected = {
            "id": r["id"],
            "answer": r["review"] if r["flag"] else r["base"],
            "votes_used": 3 if r["id"] in lookup else 2,
        }
        if json.loads(line) != expected:
            raise ValueError("CLI final answer differs")

    if verify_next:
        records = [
            {
                "id": row["key"],
                "option_count": row["options"],
                **{
                    role: row["texts"].get(model)
                    for role, model in zip(
                        ("first", "second", "third"), panel, strict=True
                    )
                },
                "expected": r["review"] if r["flag"] else r["base"],
                "pair_calls": 3 if r["id"] in lookup else 2,
            }
            for row, r in zip(rows, obs, strict=True)
        ]
        return json.loads(
            subprocess.check_output(
                [
                    sys.executable,
                    HERE.parent / "verify_choice_next.py",
                    "--scratch",
                    tmp,
                ],
                input="".join(json.dumps(r) + "\n" for r in records),
                text=True,
            )
        )
    return None


def summarize(obs):
    subjects = sorted({r["subject"] for r in obs})
    matched = set()
    for subject in subjects:
        subset = [r for r in obs if r["subject"] == subject and r["agreement"]]
        rank = sorted(
            subset,
            key=lambda r: hashlib.sha256(
                ("mmlu-agreement-audit-v1/" + r["id"]).encode()
            ).digest(),
        )
        matched.update(r["id"] for r in rank[: sum(r["flag"] for r in subset)])
    totals, strata, paired = (
        defaultdict(Counter),
        defaultdict(Counter),
        defaultdict(Counter),
    )
    by_subject = defaultdict(Counter)
    for r in obs:
        calls = 2 if r["agreement"] else 3
        selected = r["flag"]
        control = r["id"] in matched
        routes = {
            "base": (r["base"], calls),
            "flag": (r["review"] if selected else r["base"], calls + selected),
            "matched": (r["review"] if control else r["base"], calls + control),
            "native_mistral": (r["native_mistral"], 1),
            "strict_mistral": (r["strict_mistral"], 1),
        }
        for name, (ans, n) in routes.items():
            t = totals[name]
            t["calls"] += n
            t["correct"] += ans == r["gold"]
            t["abstained"] += ans is None
            t["wrong"] += ans is not None and ans != r["gold"]
            by_subject[r["subject"]][name] += ans == r["gold"]
            d = paired[name]
            candidate = routes["flag"][0]
            d["rescued"] += candidate == r["gold"] and ans != r["gold"]
            d["lost"] += candidate != r["gold"] and ans == r["gold"]
        for name, include in (
            ("all_agreements", r["agreement"]),
            ("flag", selected),
            ("matched", control),
        ):
            if include:
                strata[name]["agreements"] += 1
                strata[name]["initial_wrong"] += r["base"] != r["gold"]
    return {
        "cases": len(obs),
        "routes": totals,
        "agreement_coverage": strata,
        "flag_vs": paired,
        "correct_by_subject": by_subject,
    }


def study(root, scratch, verify_next=False):
    rows = load(root)
    report = {}
    with tempfile.TemporaryDirectory(dir=scratch) as tmp:
        for name, is_calibration in (("calibration", True), ("holdout", False)):
            cohort = [r for r in rows if calibration(r) == is_calibration]
            formats = defaultdict(Counter)
            for r in cohort:
                for model in MODELS:
                    raw, _ = content(r, model)
                    supplied = r.get(model)
                    f = formats[model]
                    f["native_valid"] += supplied is not None
                    f["strict_valid"] += raw is not None
                    f["both_valid"] += raw is not None and supplied is not None
                    f["valid_but_different"] += (
                        raw is not None and supplied is not None and raw != supplied
                    )
            results = {"cases": len(cohort), "formats": formats}
            for panel_name, panel in PANELS.items():
                for native in (False, True):
                    obs = signals(cohort, panel, native)
                    if not native:
                        costs = qualify_cli(cohort, obs, panel, Path(tmp), verify_next)
                        if costs is not None:
                            results[panel_name + "_next_schedule"] = costs
                    results[panel_name + ("_native" if native else "_strict")] = (
                        summarize(obs)
                    )
            report[name] = results
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--scratch", type=Path)
    parser.add_argument("--verify-next", action="store_true")
    args = parser.parse_args()
    print(json.dumps(study(args.source, args.scratch, args.verify_next), indent=2))
