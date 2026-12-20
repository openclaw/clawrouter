"""Post-hoc check of the explicit museum TSV request implicated in a language rescue."""
import argparse
import csv
import json
from pathlib import Path
from build import HERE, PAIRS, SCRIPTS, read_output, run_lines


def has_table(text):
    # Necessary format evidence only. A real header and a data row share their field count.
    prior = 0
    for line in text.splitlines():
        fields = next(csv.reader([line], delimiter="\t", quoting=csv.QUOTE_NONE))
        count = len(fields) if len(fields) >= 2 and all(v.strip() for v in fields) else 0
        if count and count == prior:
            return True
        prior = count
    return False


def audit(root, cases):
    result = {}
    for i, models in enumerate(PAIRS):
        texts = [read_output(root, model) for model in models]
        rows = [r for r in cases if r["pair"] == i and r["task"] == "crosslingual"
                and r["source"] == "complex_prompts" and r["family"] == "24"]
        if len(rows) != 18:
            raise ValueError("museum request coverage changed")
        for first, model in enumerate(models):
            first_tables = selected_tables = first_both = selected_both = 0
            gated_tables = gated_both = 0
            requests = []
            for row in rows:
                key = tuple(row[k] for k in ("task", "source", "lang", "id"))
                primary, peer = texts[first][key], texts[1 - first][key]
                requests.append(dict(script=SCRIPTS[row["lang"]], first=primary, peer=peer, eligibleByContract=has_table(peer)))
            decisions = run_lines(["node", str(HERE / "check.mjs")], requests)
            for row, req, decision in zip(rows, requests, decisions, strict=True):
                selected = 1 - first if row["strict"][first] == "peer" else first
                gated = 1 - first if decision["strict"] == "peer" else first
                primary_ok, peer_ok = has_table(req["first"]), req["eligibleByContract"]
                after = primary_ok if selected == first else peer_ok
                checked = primary_ok if gated == first else peer_ok
                first_tables += primary_ok
                selected_tables += after
                gated_tables += checked
                first_both += primary_ok and row["grades"][first][0]
                selected_both += after and row["grades"][selected][0]
                gated_both += checked and row["grades"][gated][0]
            result[model] = dict(requests=len(rows), first_tables=first_tables, selected_tables=selected_tables,
                                 gated_tables=gated_tables, first_both=first_both,
                                 selected_both=selected_both, gated_both=gated_both)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("outputs", type=Path)
    args = parser.parse_args()
    cases = [json.loads(line) for line in (HERE / "cases.jsonl").read_bytes().splitlines()]
    print(json.dumps(audit(args.outputs, cases), indent=2))
