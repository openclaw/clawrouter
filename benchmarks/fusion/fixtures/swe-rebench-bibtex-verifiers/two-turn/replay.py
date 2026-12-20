"""Summarize the recorded deliveries and optionally reconstruct each model edit."""
import argparse
import csv
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def check(condition, message):
    if not condition:
        raise ValueError(message)


def digest(source):
    return hashlib.sha256(source.encode()).hexdigest()


def reconstruct(data, parent_path):
    parent = parent_path.read_bytes().decode("utf-8")
    controls = data["controls"]
    check(digest(parent) == controls["parent"], "wrong parent splitter.py")
    sources = {controls["parent"]: parent}
    for change in data["changes"]:
        source = sources[change["before"]]
        for edit in change["edits"]:
            search = edit["search"]
            check(search and source.count(search) == 1, "edit has no unique match")
            source = source.replace(search, edit["replace"], 1)
        check(digest(source) == change["after"], "reconstructed bytes differ")
        sources[change["after"]] = source
    for run in data["runs"]:
        for turn in run["turns"]:
            check(turn["source"] in sources, "missing model proposal")
    for run in data["feedback"]["runs"]:
        check(run["source"] in sources, "missing feedback proposal")
    return sources


def summarize(data):
    with (ROOT.parent / "released.csv").open(newline="") as stream:
        released = list(csv.DictReader(stream))
    groups = {}
    for group, count in (("target", 6), ("preservation", 21)):
        nodes = {row["node"] for row in released if row["group"] == group}
        check(len(nodes) == count, "unexpected released inventory")
        groups[group] = nodes
    manifest = json.loads((ROOT.parent / "run.json").read_bytes())
    for actor, source in data["controls"].items():
        check(source == manifest["actors"][actor]["source_sha256"], f"{actor}: wrong control")
    grades = data["grades"]
    callers = set(data["callerCases"])
    failure_sets = data["stockFailureSets"]
    for misses in failure_sets:
        check(len(misses) == len(set(misses)), "duplicate original-suite node")
    for source, grade in grades.items():
        for group, failed, score in (("target", "failedTargets", "target"),
                                     ("preservation", "failedPreservation", "preserve")):
            misses = grade[failed]
            check(set(misses) <= groups[group] and len(misses) == len(set(misses)), source)
            check(grade[score] == len(groups[group]) - len(misses), source)
        check(set(grade["callerPassed"]) <= callers, source)
        check(0 <= grade["stockFailureSet"] < len(failure_sets), source)
    records = defaultdict(list)
    seen = set()
    for run in data["runs"]:
        actor, first, seed = run["start"], run["first"], run["seed"]
        key = (actor, first, seed)
        check(key not in seen, "duplicate trajectory")
        seen.add(key)
        turns = run["turns"]
        previous = data["controls"][actor]
        check([turn["mode"] for turn in turns] == [first, "edit"], "wrong turn sequence")
        selected = 0
        stock_selected = 0
        partial_selected = 0
        partial_mask = set(grades[previous]["callerPassed"])
        for index, turn in enumerate(turns, 1):
            changed = turn["state"] == "changed"
            check((turn["source"] != previous) is changed, "edit state differs")
            previous = turn["source"]
            grade = grades[turn["source"]]
            mask = set(grade["callerPassed"])
            passed = mask == callers
            check(turn["passPublic"] is passed, "caller replay differs")
            if turn["mode"] != "edit" or turn["state"] not in {"changed", "unchanged"}:
                continue
            if passed:
                selected = index
                if not failure_sets[grade["stockFailureSet"]]:
                    stock_selected = index
            if not failure_sets[grade["stockFailureSet"]] and (partial_mask < mask or partial_mask == mask == callers):
                partial_selected = index
                partial_mask = mask
        initial = data["controls"][actor]
        delivered = turns[selected - 1]["source"] if selected else initial
        check((selected, delivered) == (run["selected"], run["delivered"]), "selection differs")
        stock_source = turns[stock_selected - 1]["source"] if stock_selected else initial
        check((stock_selected, stock_source) == (run["stockSelected"], run["stockDelivered"]),
              "workspace selection differs")
        partial_source = turns[partial_selected - 1]["source"] if partial_selected else initial
        check((partial_selected, partial_source) == (run["partialSelected"], run["partialDelivered"]),
              "partial selection differs")
        grade = grades[delivered]
        records[(actor, first)].append((grade["target"], grade["preserve"],
                                       sum(t["outputTokens"] for t in turns),
                                       sum(t["durationNs"] for t in turns) / 1e9))
    expected = {(a, b, s) for a in ("parent", "direct") for b in ("edit", "diagnose") for s in (17, 41)}
    check(seen == expected, "incomplete matched design")
    feedback = data["feedback"]
    eligible = [run for run in data["runs"] if run["start"] == "direct" and run["selected"]]
    best = min(eligible, key=lambda run: len(failure_sets[grades[run["delivered"]]["stockFailureSet"]]))
    check(feedback["anchor"] == best["delivered"], "feedback started from a different proposal")
    feedback_keys = [(run["seed"], run["arm"]) for run in feedback["runs"]]
    check(feedback_keys == [(17, "count"), (17, "details"), (41, "details"), (41, "count")],
          "feedback comparison is incomplete")
    for run in feedback["runs"]:
        grade = grades[run["source"]]
        passed = set(grade["callerPassed"]) == callers and not failure_sets[grade["stockFailureSet"]]
        delivered = run["source"] if passed else data["controls"]["direct"]
        check(run["delivered"] == delivered, "feedback delivery differs")
    return records


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parent", type=Path, help="verify all model edits against this original splitter.py")
    parser.add_argument("--write-source", metavar="SHA256", help="write this reconstructed source to stdout; requires --parent")
    args = parser.parse_args()
    study = json.loads((ROOT / "results.json").read_bytes())
    records = summarize(study)
    if args.write_source:
        if not args.parent:
            parser.error("--write-source requires --parent")
        sources = reconstruct(study, args.parent)
        if args.write_source not in sources:
            parser.error("no model proposal with that SHA-256")
        sys.stdout.buffer.write(sources[args.write_source].encode())
        raise SystemExit(0)
    for (actor, first), rows in sorted(records.items()):
        print(f"{actor}/{first}: released (target/6, preservation/21) "
              f"{[(r[0], r[1]) for r in rows]}, {sum(r[2] for r in rows)} output tokens, "
              f"{sum(r[3] for r in rows):.1f} service seconds")
    if args.parent:
        print(f"verified {len(reconstruct(study, args.parent))} distinct source files")
