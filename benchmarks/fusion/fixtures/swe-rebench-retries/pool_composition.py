"""Replay every pair of nonempty frontier drafts and audit preservation per observation."""
import argparse
from collections import Counter
import hashlib
from itertools import combinations
import json
from pathlib import Path
import subprocess

DATA = Path(__file__).with_name("pool-composition.json")


def covers(merged, parent):
    return (set(merged["valid_callers"]) >= set(parent["valid_callers"])
            and set(merged["matched_styles"]) >= set(parent["matched_styles"])
            and set(merged["failed_nodes"]) <= set(parent["failed_nodes"]))


def score(row, targets, preservation_count):
    failed = set(row["failed_nodes"])
    valid = row["valid_callers"]
    return [len(valid), sum(n.startswith("hold-") for n in valid), len(row["matched_styles"]),
            len(targets - failed), preservation_count - len(failed - targets)]


def envelope(rows):
    return list(map(max, zip(*rows, strict=True)))


def exceeds(result, baseline):
    return all(x >= y for x, y in zip(result, baseline, strict=True)) and result != baseline


def replay(data):
    drafts = {n: r for n, r in data["drafts"].items() if not r.get("empty")}
    pairs = list(combinations(sorted(drafts), 2))
    if set(data["merges"]) != {a + "/" + b for a, b in pairs}:
        raise ValueError("pair inventory does not match the nonempty drafts")
    outcomes = data["outcomes"]
    targets = set(data["registered_targets"])
    scores = [score(row, targets, data["preservation_count"]) for row in outcomes]
    original = [scores[r["outcome"]] for r in drafts.values()]
    original_bound = envelope(original)
    groups = {}
    dominates, new_checks, above_parents = [], [], []
    merged_scores = {}
    same_family = []
    for a, b in pairs:
        pair = a + "/" + b
        record = data["merges"][pair]
        group = groups.setdefault(a[0] + b[0], Counter())
        group["attempts"] += 1
        if record is None:
            continue
        group["clean"] += 1
        candidate = outcomes[record["outcome"]]
        left, right = (outcomes[drafts[n]["outcome"]] for n in (a, b))
        if covers(candidate, left) and covers(candidate, right) and candidate != left and candidate != right:
            dominates.append(pair)
            if (set(candidate["valid_callers"]) - set(left["valid_callers"]) - set(right["valid_callers"])
                    or set(candidate["matched_styles"]) - set(left["matched_styles"]) - set(right["matched_styles"])
                    or (set(left["failed_nodes"]) & set(right["failed_nodes"])) - set(candidate["failed_nodes"])):
                new_checks.append(pair)
        result = scores[record["outcome"]]
        merged_scores[pair] = result
        if a[0] == b[0]:
            same_family.append(result)
        if exceeds(result, envelope([scores[drafts[n]["outcome"]] for n in (a, b)])):
            above_parents.append(pair)
    same_bound = envelope(original + same_family)
    prior_bound = envelope(data["prior_revision_scores"].values())
    return {"groups": groups, "draftScores": {n: scores[r["outcome"]] for n, r in drafts.items()},
            "aboveBothParentScores": above_parents, "strictlyCoversBoth": dominates,
            "coversBothAndAddsObservation": new_checks,
            "originalEnvelope": original_bound, "originalAndSameFamilyEnvelope": same_bound,
            "priorAstraEnvelope": prior_bound,
            "mergedEnvelope": envelope(merged_scores.values()) if merged_scores else [],
            "aboveOriginalEnvelope": [p for p, v in merged_scores.items() if exceeds(v, original_bound)],
            "aboveOriginalAndSameFamily": [p for p, v in merged_scores.items() if exceeds(v, same_bound)],
            "abovePriorAstraEnvelope": [p for p, v in merged_scores.items() if exceeds(v, prior_bound)]}


def verify_sources(data, directory):
    names = {"parent": data["parent_sha256"]}
    names.update({n: r["source_sha256"] for n, r in data["drafts"].items() if not r.get("empty")})
    paths = {n: (directory / (n + ".py")).resolve() for n in names}
    for name, path in paths.items():
        if hashlib.sha256(path.read_bytes()).hexdigest() != names[name]:
            raise ValueError(f"source hash mismatch for {name}")
    for key, record in data["merges"].items():
        a, b = key.split("/")
        merged = subprocess.run(["git", "merge-file", "-p", str(paths[a]), str(paths["parent"]), str(paths[b])],
                                capture_output=True)
        if merged.returncode < 0 or merged.returncode > 127:
            raise RuntimeError(merged.stderr.decode(errors="replace"))
        if (merged.returncode != 0) != (record is None):
            raise ValueError(f"conflict disposition mismatch for {key}")
        if record is not None and hashlib.sha256(merged.stdout).hexdigest() != record["source_sha256"]:
            raise ValueError(f"merged source hash mismatch for {key}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-sources", type=Path, metavar="DIRECTORY")
    args = parser.parse_args()
    data = json.loads(DATA.read_bytes())
    report = replay(data)
    if args.verify_sources:
        verify_sources(data, args.verify_sources)
    print(json.dumps(report, indent=2))
