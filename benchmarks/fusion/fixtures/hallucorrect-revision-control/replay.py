"""Audit the observable self-revision control in the published HalluCorrect news runs."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
from statistics import mean
import subprocess

TREES = {
    "source": "2e2dac0f0de1c5aeaf8882dda425b0b0615ede39",
    "internal": "c9b2cafcf7838c4472a9ef2b4090967d8d2d80e3",
    "search": "fa6705ccc3769d630609de9f533ab038c04ac0f5",
}


def bucket(rows, reference):
    groups = defaultdict(list)
    for row in rows:
        groups[reference(row), row["label"]].append(row)
    return groups


def summary(pairs):
    if not pairs:
        return {"n": 0}
    return {"n": len(pairs), **{
        arm: {
            "blank": sum(not row[arm]["corrected_text"]["full_text"].strip() for row in pairs),
            "exact_draft": sum(row[arm]["corrected_text"]["full_text"] == row["source"]["summary"] for row in pairs),
            "nli_entailment": round(mean(row[arm]["metrics"]["nli"]["entailment"] for row in pairs), 4),
            "geval_hallucination": round(mean(row[arm]["metrics"]["g_eval"]["hallucination (geval)"] for row in pairs), 4),
        } for arm in ("internal", "search")
    }}


def audit(git_dir):
    def read(key, split):
        name = ("split_" if key == "source" else "evaluation_results_") + str(split) + ".json"
        return json.loads(subprocess.check_output(["git", "--git-dir", str(git_dir), "show", TREES[key] + ":" + name]))
    pairs = []
    totals = Counter()
    observable = {arm: Counter() for arm in ("internal", "search")}
    unique_ids = set()
    for split in range(1, 92):
        source = read("source", split)
        by_source = bucket(source, lambda r: r["original_summary"])
        by_arm = {}
        for row in source:
            if row["id"] in unique_ids:
                raise ValueError("duplicate input identity")
            unique_ids.add(row["id"])
        totals["inputs"] += len(source)
        for arm in observable:
            rows = read(arm, split)
            groups = bucket(rows, lambda r: r["original_text"]["full_text"])
            if {k: len(v) for k, v in by_source.items()} != {k: len(v) for k, v in groups.items()}:
                raise ValueError("unmatched reference and label groups")
            for key, group in groups.items():
                drafts = {r["summary"] for r in by_source[key]}
                for row in group:
                    text = row["corrected_text"]["full_text"]
                    observable[arm]["total"] += 1
                    if not text.strip():
                        observable[arm]["blank"] += 1
                    elif text in drafts:
                        observable[arm]["matches_candidate"] += 1
                    else:
                        observable[arm]["differs_from_all_candidates"] += 1
            by_arm[arm] = groups
        for key, group in by_source.items():
            if len(group) == 1:
                pairs.append({"source": group[0], **{arm: rows[key][0] for arm, rows in by_arm.items()}})
            else:
                totals["ambiguous"] += len(group)
    complete = [r for r in pairs if all(r[a]["corrected_text"]["full_text"].strip() for a in observable)]
    return {"splits": 91, **totals, "all_outputs": observable, "unique_pairs": summary(pairs),
            "both_nonblank": summary(complete)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("git_dir", type=Path, help="local upstream Git objects directory containing the three pinned trees")
    print(json.dumps(audit(parser.parse_args().git_dir), indent=2))
