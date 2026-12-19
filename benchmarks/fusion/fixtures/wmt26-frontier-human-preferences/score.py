"""Measure scorer-based answer selection against both fixed models on identical human screens."""
import json
import random
from collections import defaultdict
from pathlib import Path
from statistics import mean

from build import PAIRS

HERE = Path(__file__).resolve().parent


def estimate_grades(rows, choices, *, cluster_against=None):
    by_doc = defaultdict(list)
    selected, diffs = [], [[], []]
    for row, choice in zip(rows, choices, strict=True):
        value = row["grades"][choice]
        selected.append(value)
        if cluster_against is not None:
            by_doc[row["family"]].append(value - row["grades"][cluster_against])
        for i in (0, 1):
            diffs[i].append(value - row["grades"][i])
    result = {"mean": mean(selected), "delta_vs_fixed": [mean(d) for d in diffs],
              "win_tie_loss_vs_fixed": [[sum(v > 0 for v in d), d.count(0), sum(v < 0 for v in d)] for d in diffs]}
    if cluster_against is not None:
        clusters = [(sum(by_doc[k]), len(by_doc[k])) for k in sorted(by_doc)]
        result["equal_family_delta_vs_anchor"] = mean(s / n for s, n in clusters)
        interval = None
        if len(clusters) >= 2:
            rng = random.Random(20261220)
            draws = []
            for _ in range(10000):
                sample = rng.choices(clusters, k=len(clusters))
                draws.append(sum(s for s, _ in sample) / sum(n for _, n in sample))
            draws.sort()
            interval = [draws[249], draws[9749]]
        result["family_bootstrap_interval_vs_anchor"] = interval
    return result


def switch_counts(rows, choices, anchor):
    switches = [(r, i) for r, i in zip(rows, choices, strict=True) if i != anchor]
    return {"switches": len(switches), "text_changes": sum(not r["equal"] for r, _ in switches),
            "mean_keeping_anchor_grade_on_equal_text": mean(r["grades"][anchor if r["equal"] else i]
                                                            for r, i in zip(rows, choices, strict=True))}


def summarize(rows):
    if not rows or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("empty or duplicate matched set")
    n = len(rows)
    result = {"items": n, "screens": sum(r["screens"] for r in rows), "equal_text": sum(r["equal"] for r in rows),
              "families": len({r["family"] for r in rows}), "targets": len({r["lang"] for r in rows}),
              "fixed": [mean(r["grades"][i] for r in rows) for i in (0, 1)],
              "random_half": mean(mean(r["grades"]) for r in rows), "hindsight": mean(max(r["grades"]) for r in rows)}
    if not rows[0]["votes"]:
        result["external"] = estimate_grades(rows, [0] * n, cluster_against=1)
        return result
    rules = {}
    for key in rows[0]["votes"]:
        votes = [r["votes"][key] for r in rows]
        paired = [r for r, v in zip(rows, votes) if v is not None]
        for anchor in (0, 1):
            if anchor == 1 and key == "terra":
                continue
            target = 1 if anchor == 0 else -1
            decisions = [1 - anchor if v == target else anchor for v in votes]
            stats = estimate_grades(rows, decisions, cluster_against=anchor)
            stats.update(switch_counts(rows, decisions, anchor))
            stats.update({"both_scored": len(paired),
                          "means_on_scored": ([mean(r["grades"][i] for r in paired) for i in (0, 1)] +
                              [mean(r["grades"][1 - anchor if r["votes"][key] == target else anchor] for r in paired)])
                              if paired else None})
            rules[key + ("_first" if anchor == 0 else "_peer")] = stats
    # The second worker in PAIRS was selected as anchor on the software calibration slice.
    choices = [0 if r["votes"]["comet"] == r["votes"]["sol"] == -1 else 1 for r in rows]
    result["unanimous"] = estimate_grades(rows, choices, cluster_against=1)
    result["unanimous"].update(switch_counts(rows, choices, 1))
    result["unanimous"]["both_scored"] = sum(None not in (r["votes"]["comet"], r["votes"]["sol"]) for r in rows)
    result["judges"] = rules
    return result


def report(rows, coverage):
    grouped = defaultdict(list)
    for row in rows:
        grouped[row["domain"], row["pair"]].append(row)
    expected = {(d, int(i)) for d, by_pair in coverage.items() for i in by_pair}
    if grouped.keys() != expected:
        raise ValueError("missing or unexpected domain/model comparison")
    results = {}
    for domain, by_pair in coverage.items():
        results[domain] = {}
        for index, counts in by_pair.items():
            pair = int(index)
            items = grouped[domain, pair]
            if len(items) != counts["matched_items"] or sum(r["screens"] for r in items) != counts["matched_screens"]:
                raise ValueError("incomplete human observations")
            results[domain][" → ".join(PAIRS[pair])] = {"coverage": counts, "human": summarize(items)}
    return results


if __name__ == "__main__":
    rows = [json.loads(line) for line in (HERE / "cases.jsonl").read_bytes().splitlines()]
    print(json.dumps(report(rows, json.loads((HERE / "coverage.json").read_bytes())), indent=2))
