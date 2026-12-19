"""Compare small-first and frontier-first empty-patch retries within one agent release."""
import argparse
import json
from pathlib import Path

from agreement import digest, heldout, list_patches
from empty_patch import SNAPSHOT, collect_statuses, evaluate, validate_statuses
from replay import TRANSFER_DIGESTS, load_submission

MINI = "20260217_mini-v2.0.0_gpt-5-mini"
MINI_DIGEST = "b98b3f03cf9fbcf0eaa878ccde6d34a72483149ceb04559c90fd52277cb9d1ae"
MINI_SNAPSHOT = Path(__file__).with_name("empty-mini-patches.json")


def score(models, initial, mini_snapshot, frontier_snapshot):
    issues = sorted(models["opus"])
    fingerprint = digest("\n".join(issues).encode())
    if (mini_snapshot["submission"] != MINI or mini_snapshot["issuesSha256"] != fingerprint
            or frontier_snapshot["issuesSha256"] != fingerprint):
        raise ValueError("wrong source or issue roster for the empty-patch snapshots")
    statuses = {"mini": mini_snapshot["statuses"], "opus": frontier_snapshot["cohorts"]["february"]}
    for status in statuses.values():
        validate_statuses(issues, status)
    folds = {"initial": initial, "replication": sorted(set(issues) - set(initial)), "all": issues}
    output = {}
    for fold, ids in folds.items():
        solo = {m: {"resolved": sum(rows[i]["resolved"] for i in ids),
                    "cost": sum(rows[i]["cost"] for i in ids)} for m, rows in models.items()}
        choices = {}
        for first, second in [("mini", "gpt"), ("mini", "opus"), ("opus", "mini"), ("opus", "gpt")]:
            choices[f"{first}_then_{second}"] = evaluate(ids, models[first], models[second], statuses[first])
        output[fold] = {"solo": solo, "fallback": choices}
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("mini", "opus", "gpt"):
        parser.add_argument(name, type=Path, help=f"February {name} per-instance details")
    parser.add_argument("--collect", action="store_true", help="print a fresh mini-only patch status snapshot")
    args = parser.parse_args()
    models = {m: load_submission(getattr(args, m), checksum)
              for m, checksum in {"mini": MINI_DIGEST, **TRANSFER_DIGESTS}.items()}
    initial = heldout(models)
    if args.collect:
        issues = sorted(models["mini"])
        output = {"submission": MINI, "issuesSha256": digest("\n".join(issues).encode()),
                  "statuses": collect_statuses(issues, list_patches(MINI, issues))}
    else:
        output = score(models, initial, json.loads(MINI_SNAPSHOT.read_text()), json.loads(SNAPSHOT.read_text()))
    print(json.dumps(output, indent=2, sort_keys=True, default=str))
