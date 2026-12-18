"""Compare two existing patch submissions before running a third model."""

import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree

from replay import DIGESTS, TRANSFER_DIGESTS, load_submission


BUCKET = "https://swe-bench-submissions.s3.amazonaws.com"
SUBMISSIONS = {
    "opus": "20251124_mini-v1.16.0_claude-opus-4-5-20251101",
    "gpt": "20251124_mini-v1.16.0_gpt-5.1-codex",
}
SNAPSHOT = Path(__file__).with_name("patch-agreement.json")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def heldout(models):
    issues = sorted(models["opus"])
    if len(issues) != 500 or any(sorted(rows) != issues for rows in models.values()):
        raise ValueError("expected three submissions covering the same 500 issues")
    return [issue for issue in issues if hashlib.sha256(issue.encode()).digest()[0] % 2]


def list_patches(submission, issues):
    prefix = f"bash-only/{submission}/logs/"
    wanted = {f"{prefix}{issue}/patch.diff": issue for issue in issues}
    params = {"list-type": "2", "prefix": prefix}
    records = {}
    while True:
        with urlopen(f"{BUCKET}/?{urlencode(params)}", timeout=30) as response:
            page = ElementTree.parse(response).getroot()
        for entry in page.findall("{*}Contents"):
            key = entry.findtext("{*}Key")
            if key in wanted:
                size, etag = int(entry.findtext("{*}Size")), entry.findtext("{*}ETag")
                if size < 0 or not etag or wanted[key] in records:
                    raise ValueError("invalid patch listing")
                records[wanted[key]] = (key, size, etag)
        if page.findtext("{*}IsTruncated") != "true":
            return records
        token = page.findtext("{*}NextContinuationToken")
        if not token or token == params.get("continuation-token"):
            raise ValueError("missing continuation in truncated patch listing")
        params["continuation-token"] = token


def read_patch(record):
    key, size, etag = record
    request = Request(f"{BUCKET}/{quote(key)}", headers={"If-Match": etag})
    with urlopen(request, timeout=30) as response:
        data = response.read(size + 1)
    if len(data) != size:
        raise ValueError("patch length differs from listing")
    return data


def observe(issues, indexes, read=read_patch):
    agreed = {}
    counts = dict(missing=0, empty=0, unmatched=0, unverified=0)
    for issue in issues:
        a = indexes["opus"].get(issue)
        b = indexes["gpt"].get(issue)
        if a is None or b is None:
            counts["missing"] += 1
        elif not a[1] or not b[1]:
            counts["empty"] += 1
        elif a[1:] != b[1:]:
            counts["unmatched"] += 1
        else:
            try:
                first, second = read(a), read(b)
            except HTTPError as error:
                if error.code not in (404, 412):
                    raise
                error.close()
                counts["unverified"] += 1
                continue
            if first == second:
                agreed[issue] = digest(first)
            else:
                counts["unmatched"] += 1
    return {"issuesSha256": digest("\n".join(sorted(issues)).encode()),
            "listed": {model: len(index) for model, index in indexes.items()},
            "abstentions": counts, "agreements": agreed}


def score(models, issues, snapshot):
    agreed = snapshot["agreements"]
    if snapshot["issuesSha256"] != digest("\n".join(sorted(issues)).encode()) or not set(agreed) <= set(issues):
        raise ValueError("agreement snapshot does not match evaluation IDs")
    if any(not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value) for value in agreed.values()):
        raise ValueError("invalid patch fingerprint")
    if len(agreed) + sum(snapshot["abstentions"].values()) != len(issues):
        raise ValueError("agreement snapshot has incomplete accounting")
    old_gpt, old_opus, newer = (models[name] for name in ("gpt", "opus", "newer"))
    resolved = rescued = regressed = third_cost = 0
    for issue in issues:
        baseline = newer[issue]
        if issue in agreed:
            selected = old_gpt[issue]
        else:
            selected = baseline
            third_cost += baseline["cost"]
        resolved += selected["resolved"]
        rescued += selected["resolved"] and not baseline["resolved"]
        regressed += baseline["resolved"] and not selected["resolved"]
    old_cost = sum(old_gpt[i]["cost"] + old_opus[i]["cost"] for i in issues)
    solo = {m: {"resolved": sum(rows[i]["resolved"] for i in issues),
                "cost": sum(rows[i]["cost"] for i in issues)} for m, rows in models.items()}
    return {"total": len(issues), "earlyExits": len(agreed), "thirdAttempts": len(issues) - len(agreed),
            "resolved": resolved, "rescued": rescued, "regressed": regressed,
            "acceptedResolved": sum(old_gpt[i]["resolved"] for i in agreed),
            "olderLabelsDisagreeOnMatches": sum(old_gpt[i]["resolved"] != old_opus[i]["resolved"] for i in agreed),
            "olderPairCost": old_cost, "thirdCost": third_cost, "policyCost": old_cost + third_cost,
            "alwaysRunThreeCost": old_cost + solo["newer"]["cost"], "solo": solo}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("opus", "gpt", "newer"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--collect", action="store_true", help="read public objects and print a fresh snapshot")
    args = parser.parse_args()
    inputs = {**DIGESTS, "newer": TRANSFER_DIGESTS["opus"]}
    models = {key: load_submission(getattr(args, key), checksum) for key, checksum in inputs.items()}
    issues = heldout(models)
    if args.collect:
        indexes = {m: list_patches(submission, issues) for m, submission in SUBMISSIONS.items()}
        output = observe(issues, indexes)
    else:
        output = score(models, issues, json.loads(SNAPSHOT.read_bytes()))
    print(json.dumps(output, indent=2, sort_keys=True, default=str))
