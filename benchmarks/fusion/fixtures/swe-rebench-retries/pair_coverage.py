"""Coverage of two archived attempts and the selection accuracy needed to break even."""

import csv
from fractions import Fraction
import hashlib
from itertools import combinations, product
import json
from pathlib import Path
from statistics import mean

from replay import GPT, OPUS, load_snapshot


def issue_rates(opus, sol):
    if len(opus) != 5 or len(sol) != 5:
        raise ValueError("expected five indexed draws per model")

    def two_draws(values):
        return Fraction(sum(a or b for a, b in combinations(values, 2)), 10)

    both = opus_only = sol_only = 0
    for a, b in product(opus, sol):
        both += a and b
        opus_only += a and not b
        sol_only += b and not a
    return {
        "both": Fraction(both, 25),
        "opus_only": Fraction(opus_only, 25),
        "sol_only": Fraction(sol_only, 25),
        "two_opus": two_draws(opus),
        "two_sol": two_draws(sol),
    }


def summarize(rows):
    if not rows:
        raise ValueError("empty issue panel")
    rates = {key: mean(row[key] for row in rows) for key in rows[0]}
    discordant = rates["opus_only"] + rates["sol_only"]
    rates["mixed"] = rates["both"] + discordant
    rates["opus"] = rates["both"] + rates["opus_only"]
    rates["sol"] = rates["both"] + rates["sol_only"]
    # A selector limited to the two drafts solves both-correct pairs automatically.
    thresholds = {key: (rates[key] - rates["both"]) / discordant if discordant else None
                  for key in ("opus", "two_opus", "two_sol")}
    return rates, thresholds


def main():
    issues, excluded = load_snapshot()
    path = Path(__file__).with_name("issues.csv")
    if hashlib.sha256(path.read_bytes()).hexdigest() != "64bdede5e389efcd6c5f96ca2b4f51a4fe835ee447a4e4f818d0ffad02a3b8f8":
        raise ValueError("unexpected issue snapshot")
    with path.open(newline="") as source:
        repos = {r["issue"]: r["repo"] for r in csv.DictReader(source)}
    if excluded or set(issues) != set(repos):
        raise ValueError("incomplete paired panel")
    rows = {issue: issue_rates([runs[OPUS, i].solved for i in range(5)], [runs[GPT, i].solved for i in range(5)])
            for issue, runs in issues.items()}
    all_rates, thresholds = summarize(list(rows.values()))
    gains = []
    for repo in set(repos.values()):
        rates, _ = summarize([row for issue, row in rows.items() if repos[issue] != repo])
        gains.append(rates["mixed"] - max(rates["two_opus"], rates["two_sol"]))
    print(json.dumps({"issues": len(rows), "repositories": len(gains), "rates": all_rates,
                      "discordant_accuracy_to_tie": thresholds,
                      "leave_one_repo_out_mixed_minus_best_same": [min(gains), max(gains)]},
                     default=float, indent=2))


if __name__ == "__main__":
    main()
