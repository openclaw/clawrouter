"""Compare observable structural, independently rendered and human-rated outcomes."""
import json
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent


def score(rows, coverage):
    n = len(rows)
    if not n or n != coverage["covered_eligible"] or len({r["id"] for r in rows}) != n:
        raise ValueError("missing or duplicate eligible pair")
    first = sum(r["first_ok"] for r in rows)
    probes = sum(r["requested"] for r in rows)
    switches = [r for r in rows if r["switched"]]
    rescues = sum(not r["first_ok"] and r["peer_ok"] for r in rows)
    after_repair = sum(r["first_ok"] or r["repairable"] for r in rows)
    paired = [r for r in rows if r["screens"]]
    rated_changes = [mean(b - a for a, b in r["screens"]) for r in paired if r["switched"]]
    selected = ["peer" if r["switched"] else "first" for r in rows]
    rate = probes / n
    return {
        "coverage": coverage, "source_texts": len({r["source"] for r in rows}),
        "source_documents": len({r["doc"] for r in rows}), "targets": len({r["lang"] for r in rows}),
        "first_pass": first, "peer_pass": sum(r["peer_ok"] for r in rows),
        "selected_pass": sum(r[side + "_ok"] for r, side in zip(rows, selected)),
        "both_fail": sum(not r["first_ok"] and not r["peer_ok"] for r in rows),
        "second_calls": probes, "switches": len(switches), "calls_on_eligible": n + probes,
        "calls_on_all_covered": coverage["covered"] + probes,
        "always_probe_calls_on_eligible": 2 * n, "random_probe_expected_pass": first + rate * rescues,
        "repair_only_pass": after_repair,
        "repair_then_probe_pass": sum(r["first_ok"] or r["repairable"] or r["peer_ok"] for r in rows),
        "repair_then_probe_calls": n + n - after_repair,
        "repaired_same_as_peer": sum(r["repaired_is_peer"] for r in rows),
        "render": {"first_pass": sum(r["first_render"] == "pass" for r in rows),
                   "peer_pass": sum(r["peer_render"] == "pass" for r in rows),
                   "selected_pass": sum(r[side + "_render"] == "pass" for r, side in zip(rows, selected)),
                   "unsupported_pair": sum("unsupported" in (r["first_render"], r["peer_render"]) for r in rows)},
        "human": {"same_screen_items": len(paired), "same_screen_documents": len({r["doc"] for r in paired}),
                  "same_screen_ratings": sum(len(r["screens"]) for r in paired),
                  "rated_switches": len(rated_changes), "higher": sum(v > 0 for v in rated_changes),
                  "same": rated_changes.count(0), "lower": sum(v < 0 for v in rated_changes),
                  "mean_change_on_switches": mean(rated_changes) if rated_changes else None,
                  "mean_routed_minus_first_all_matched": sum(rated_changes) / len(paired) if paired else None,
                  "mean_peer_minus_first_all_matched": mean(mean(b - a for a, b in r["screens"]) for r in paired)
                      if paired else None},
    }


if __name__ == "__main__":
    data = [json.loads(line) for line in (HERE / "cases.jsonl").read_bytes().splitlines()]
    counts = json.loads((HERE / "coverage.json").read_bytes())
    pairs = json.loads((HERE / "source.json").read_bytes())["pairs"]
    print(json.dumps({" → ".join(pair): score([r for r in data if r["pair"] == i], counts[i])
                      for i, pair in enumerate(pairs)}, indent=2))
