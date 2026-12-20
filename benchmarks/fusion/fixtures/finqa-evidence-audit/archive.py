"""Publish arithmetic and quote spans, and score them against the pinned filing source."""
import argparse
import json
from pathlib import Path

from experiment import ARMS, cohort, encoded, score, sha, sign_p, source, value


def project(receipt, filing):
    arm, answer = receipt["arm"], receipt["answer"]
    item = {k: receipt[k] for k in ("id", "arm", "input", "output", "duration_ns", "reason")}
    expr = answer.get("expression")
    if value(expr) is not None:
        item["expression"] = expr
    if arm.startswith("audit"):
        if answer.get("action") in ("keep", "replace"):
            item["action"] = answer["action"]
        quote = answer.get("quote")
        if isinstance(quote, str) and quote and quote in filing:
            item["span"] = [filing.index(quote), len(quote), sha(quote.encode())]
    return item


def restore(item, filing):
    receipt = {k: item[k] for k in ("id", "arm", "input", "output", "duration_ns", "reason")}
    answer = {k: item[k] for k in ("expression", "action") if k in item}
    if "span" in item:
        start, length, digest = item["span"]
        if (type(start) is not int or type(length) is not int or start < 0
                or length <= 0 or start + length > len(filing)):
            raise ValueError("invalid quote span")
        quote = filing[start:start + length]
        if sha(quote.encode()) != digest:
            raise ValueError("quote span digest mismatch")
        answer["quote"] = quote
    return {**receipt, "answer": answer}


def replay(rows, observations, labels):
    filings = {r["id"]: r["filing"] for r in rows}
    receipts = [restore(item, filings[item["id"]]) for item in observations]
    return score(rows, receipts, labels)


def order_report(rows, observations, labels, base):
    if [(x["id"], x["arm"]) for x in observations] != [(r["id"], "order_large") for r in rows]:
        raise ValueError("incomplete or unordered question-first receipts")
    original = replay(rows, base, labels)
    correct = wins = losses = 0
    recovery = {a: {"extra_calls": 0, "usable": 0, "rescues": 0} for a in ("direct_peer", "audit_large", "order_large")}
    for row, record, previous in zip(rows, observations, original["details"]):
        result = value(record.get("expression"))
        hit = previous["numeric_gold"] and result is not None and result == round(float(labels[row["id"]]), 5)
        was_correct = previous["correct"]["direct_large"]
        if previous["answers"]["direct_large"] is None:
            for arm, counts in recovery.items():
                if arm == "order_large":
                    usable = result is not None
                    solved = hit
                else:
                    usable = previous["answers"][arm] is not None
                    solved = previous["correct"][arm]
                counts["extra_calls"] += 1
                counts["usable"] += usable
                counts["rescues"] += solved
        correct += hit
        wins += hit and not was_correct
        losses += was_correct and not hit
    return {"filing_first": original["total_correct"]["direct_large"], "question_first": correct,
            "wins": wins, "losses": losses, "sign_p": sign_p(wins, losses),
            "usage": {k: sum(item[k] for item in observations) for k in ("input", "output", "duration_ns")},
            "calls": len(rows), "invalid_draft_recovery": recovery}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("pack", "replay"))
    parser.add_argument("dataset", type=Path)
    parser.add_argument("observations", type=Path)
    parser.add_argument("--block", type=int, choices=(1, 2), required=True)
    parser.add_argument("--sealed", type=Path)
    parser.add_argument("--order-against", type=Path, help="compare question-first rows with the original block archive")
    args = parser.parse_args()
    dataset = source(args.dataset)
    start = (args.block - 1) * 24
    rows = cohort(dataset)[start:start + 24]
    labels = {r["id"]: r["qa"]["exe_ans"] for r in dataset}
    if args.order_against:
        base = [json.loads(line) for line in args.order_against.read_bytes().splitlines()]
        if args.action == "pack":
            if not args.sealed:
                parser.error("pack requires --sealed")
            legs = json.loads(args.sealed.read_bytes())
            if len(legs) != len(rows):
                raise ValueError("missing order observations")
            compact = [project(leg, row["filing"]) for leg, row in zip(legs, rows)]
            order_report(rows, compact, labels, base)
            args.observations.write_bytes(b"".join(encoded(item) for item in compact))
        else:
            compact = [json.loads(line) for line in args.observations.read_bytes().splitlines()]
            print(json.dumps(order_report(rows, compact, labels, base), indent=2))
        return
    if args.action == "pack":
        if not args.sealed:
            parser.error("pack requires --sealed")
        sealed = json.loads(args.sealed.read_bytes())
        raw_results = score(rows, sealed, labels)
        observations = [project(receipt, rows[i // len(ARMS)]["filing"]) for i, receipt in enumerate(sealed)]
        if replay(rows, observations, labels) != raw_results:
            raise ValueError("archive does not reproduce original verdicts and usage")
        args.observations.write_bytes(b"".join(encoded(item) for item in observations))
    else:
        observations = [json.loads(line) for line in args.observations.read_bytes().splitlines()]
        print(json.dumps(replay(rows, observations, labels), indent=2))


if __name__ == "__main__":
    main()
