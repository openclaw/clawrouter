"""Pick the cases to send to a heavy reader from a batch of top-eight proposals."""

import argparse
import json
from pathlib import Path

from source_maps import unique_object


def proposal_rank(ranking, proposal):
    return ranking.index(proposal) + 1 if proposal in ranking else 9


def select_indices(ids, priorities, quota):
    if not 0 <= quota <= len(ids):
        raise ValueError("quota must be between zero and the batch size")
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate case ID")
    return sorted(range(len(ids)), key=lambda i: (-priorities[i], ids[i]))[:quota]


def plan(rows, quota):
    if not isinstance(rows, list):
        raise TypeError("expected a JSON array of proposals")
    ids, ranks = [], []
    for row in rows:
        if (
            not isinstance(row, dict)
            or not isinstance(row.get("id"), str)
            or not row["id"].strip()
        ):
            raise ValueError("each case needs a nonempty string ID")
        ranking = row.get("ranking")
        if (
            not isinstance(ranking, list)
            or len(ranking) != 8
            or not all(isinstance(v, str) and v.strip() for v in ranking)
            or len(set(ranking)) != 8
        ):
            raise ValueError(
                "ranking must contain eight distinct nonempty candidate IDs"
            )
        if "proposal" not in row or (
            row["proposal"] is not None and not isinstance(row["proposal"], str)
        ):
            raise ValueError("proposal must be a candidate ID or null")
        ids.append(row["id"])
        ranks.append(proposal_rank(ranking, row["proposal"]))
    return [ids[i] for i in select_indices(ids, ranks, quota)]


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("proposals", type=Path)
    cli.add_argument("--quota", type=int, required=True)
    a = cli.parse_args()
    try:
        rows = json.loads(a.proposals.read_text(), object_pairs_hook=unique_object)
        print(json.dumps(plan(rows, a.quota)))
    except (OSError, TypeError, ValueError) as exc:
        cli.exit(2, f"{exc}\n")


if __name__ == "__main__":
    main()
