"""Join a completed two-model trace to the archived Verified grades and costs."""
import argparse
from decimal import Decimal
import json
from pathlib import Path

from replay import HERE, checked_file

GRADE_HASHES = {
    "mini": "b98b3f03cf9fbcf0eaa878ccde6d34a72483149ceb04559c90fd52277cb9d1ae",
    "opus": "c669276c9b7c23ffe967df0d7cc9f1f6406001ae02095761ddb2ac067103430d",
    "gpt": "8bac088fcc87374906a207a3cf93e25df715546ace895b3a588cc075f6353fd1",
}


def score(trace, grades, ids):
    if [row["id"] for row in trace] != ids:
        raise ValueError("missing, duplicate or out-of-order issue")
    cost = Decimal(0)
    resolved = acquired = abstained = false_accept = 0
    for row in trace:
        issue, attempts, selected = row["id"], row["attempts"], row["selected"]
        if (len(attempts) not in (1, 2) or len(set(attempts)) != len(attempts)
                or any(model not in grades for model in attempts)
                or selected not in (None, attempts[-1])):
            raise ValueError("invalid model attempts or selection")
        cost += sum(grades[model][issue]["cost"] for model in attempts)
        acquired += len(attempts)
        if selected is None:
            abstained += 1
        elif grades[selected][issue]["resolved"]:
            resolved += 1
        else:
            false_accept += 1
    return {"resolved": resolved, "acquisitions": acquired, "abstained": abstained,
            "falseAccept": false_accept, "historicalCost": str(cost)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selections", type=Path)
    for model in GRADE_HASHES:
        parser.add_argument("--" + model, required=True, type=Path)
    args = parser.parse_args()
    grades = {model: json.loads(checked_file(getattr(args, model), digest).read_bytes(), parse_float=Decimal)
              for model, digest in GRADE_HASHES.items()}
    ids = list(json.loads((HERE / "inputs.json").read_bytes()))
    traces = {model: [{"id": i, "attempts": [model], "selected": model} for i in ids] for model in grades}
    traces["cascade"] = json.loads(args.selections.read_bytes())
    report = {name: score(trace, grades, ids) for name, trace in traces.items()}
    report["selectionCeiling"] = sum(any(records[i]["resolved"] for records in grades.values()) for i in ids)
    print(json.dumps(report, indent=2))
