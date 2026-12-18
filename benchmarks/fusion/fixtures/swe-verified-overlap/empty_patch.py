"""Replay a second coding attempt only when the primary submitted zero bytes."""

import argparse
import json
from pathlib import Path
from urllib.error import HTTPError

from agreement import SUBMISSIONS, digest, heldout, list_patches, read_patch
from replay import DIGESTS, TRANSFER_DIGESTS, load_submission


SOURCES = {"november": SUBMISSIONS["opus"], "february": "20260217_mini-v2.0.0_claude-4-6-opus"}
SNAPSHOT = Path(__file__).with_name("empty-primary-patches.json")


def collect_statuses(issues, records, read=read_patch):
    result = {"empty": [], "missing": sorted(set(issues) - records.keys()), "unverified": []}
    for issue in sorted(records):
        record = records[issue]
        if record[1] == 0:
            try:
                if read(record) != b"":
                    raise ValueError("listed empty patch returned nonempty bytes")
            except HTTPError as error:
                if error.code not in (404, 412):
                    raise
                error.close()
                result["unverified"].append(issue)
                continue
            result["empty"].append(issue)
    return result


def validate_statuses(issues, statuses):
    if set(statuses) != {"empty", "missing", "unverified"}:
        raise ValueError("incomplete primary status categories")
    records = [issue for entries in statuses.values() for issue in entries]
    if len(set(records)) != len(records) or not set(records) <= set(issues):
        raise ValueError("invalid or overlapping primary status IDs")


def evaluate(issues, primary, fallback, statuses):
    triggered = set(issues).intersection(statuses["empty"])
    unknown = set(issues).intersection(statuses["missing"] + statuses["unverified"])
    solo = sum(primary[i]["resolved"] for i in issues)
    rescued = sum(fallback[i]["resolved"] and not primary[i]["resolved"] for i in triggered)
    regressed = sum(primary[i]["resolved"] and not fallback[i]["resolved"] for i in triggered)
    base_cost = sum(primary[i]["cost"] for i in issues)
    extra_cost = sum(fallback[i]["cost"] for i in triggered)
    return {"issues": len(issues), "unknown": len(unknown), "fallbacks": len(triggered),
            "rescued": rescued, "regressed": regressed, "soloResolved": solo,
            "resolved": solo + rescued - regressed, "soloCost": base_cost,
            "extraCost": extra_cost, "cost": base_cost + extra_cost,
            "alwaysRunBothCost": base_cost + sum(fallback[i]["cost"] for i in issues)}


def compare_fallbacks(ids, primary, gpt, alternate_opus, statuses):
    result = evaluate(ids, primary, gpt, statuses)
    alternate = evaluate(ids, primary, alternate_opus, statuses)
    triggered = set(ids).intersection(statuses["empty"])
    misses = [i for i in triggered if not primary[i]["resolved"]]
    result["alternateOpus"] = {k: alternate[k] for k in ("resolved", "rescued", "regressed", "extraCost", "cost")}
    result["onlyGptRescues"] = sum(gpt[i]["resolved"] and not alternate_opus[i]["resolved"] for i in misses)
    result["onlyAlternateOpusRescues"] = sum(alternate_opus[i]["resolved"] and not gpt[i]["resolved"] for i in misses)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("opus", "gpt", "opus_feb", "gpt_feb"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--collect", action="store_true", help="print a fresh public primary-patch snapshot")
    args = parser.parse_args()
    november = {k: load_submission(getattr(args, k), h) for k, h in DIGESTS.items()}
    february = {k: load_submission(getattr(args, k + "_feb"), h) for k, h in TRANSFER_DIGESTS.items()}
    initial = heldout({**november, **{k + "_feb": rows for k, rows in february.items()}})
    issues = sorted(november["opus"])
    fingerprint = digest("\n".join(issues).encode())
    if args.collect:
        output = {"issuesSha256": fingerprint, "cohorts": {
            name: collect_statuses(issues, list_patches(source, issues)) for name, source in SOURCES.items()}}
    else:
        snapshot = json.loads(SNAPSHOT.read_bytes())
        if snapshot["issuesSha256"] != fingerprint:
            raise ValueError("primary status snapshot covers different issues")
        output = {}
        folds = {"initial": initial, "replication": sorted(set(issues) - set(initial)), "all": issues}
        for name, runs, alternate in (("november", november, february), ("february", february, november)):
            statuses = snapshot["cohorts"][name]
            validate_statuses(issues, statuses)
            output[name] = {fold: compare_fallbacks(ids, runs["opus"], runs["gpt"], alternate["opus"], statuses)
                            for fold, ids in folds.items()}
    print(json.dumps(output, indent=2, sort_keys=True, default=str))
