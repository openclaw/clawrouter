"""Recompute the two staged selection policies from their frozen per-pair evidence."""
import json
from pathlib import Path

root = Path(__file__).resolve().parent
panel = json.loads((root / "panel.json").read_text())
case_counts = {p: len(json.loads((root / f"{p}.json").read_text())) for p in ("openrouter", "deepgram")}
seen = set()
for row in panel:
    provider = row["provider"]
    key = (provider, *row["sources"])
    if key in seen or len(row["sources"]) != 2:
        raise ValueError("duplicate or incomplete pair")
    seen.add(key)
    for field in ("checks", "fullGrade", "historicalMicros"):
        if len(row[field]) != 2:
            raise ValueError(f"incomplete pair for {field}")
    if any(len(values) != case_counts[provider] or not all(type(x) is bool for x in values)
           for values in row["checks"]):
        raise ValueError("missing caller outcome")
    if any(type(x) is not bool for x in row["fullGrade"]):
        raise ValueError("missing historical grade")
    if any(type(x) is not int or x < 0 for x in row["historicalMicros"]):
        raise ValueError("missing historical worker cost")

print("provider  first  pairs  solo  selected  rescues  harms  escalations  solo_USD  staged_USD")
for provider in (*case_counts, "combined"):
    cohort = [r for r in panel if provider == "combined" or r["provider"] == provider]
    for first, name in enumerate(("Sol", "Luna")):
        second = 1 - first
        solo = selected = rescues = harms = escalations = solo_cost = staged_cost = 0
        for row in cohort:
            original = row["fullGrade"][first]
            escalate = not all(row["checks"][first])
            switch = escalate and all(row["checks"][second])
            result = row["fullGrade"][second] if switch else original
            solo += original
            selected += result
            rescues += result and not original
            harms += original and not result
            escalations += escalate
            costs = row["historicalMicros"]
            solo_cost += costs[first]
            staged_cost += costs[first] + escalate * costs[second]
        print(provider, name, len(cohort), solo, selected, rescues, harms, escalations,
              f"{solo_cost / 1e6:.6f}", f"{staged_cost / 1e6:.6f}", sep="  ")

# An availability fallback pays for the incomplete Luna attempt and the Sol run.
incomplete = json.loads((root / "incomplete.json").read_text())
assert all(row["lunaOutcome"] == "tool-limit" and row["solPassed"] for row in incomplete)
all_sol_cost = sum(r["historicalMicros"][0] for r in panel + incomplete)
all_staged_cost = sum(r["historicalMicros"][1] + (not all(r["checks"][1])) * r["historicalMicros"][0]
                      for r in panel) + sum(sum(r["historicalMicros"]) for r in incomplete)
all_staged_solves = sum(r["fullGrade"][0] if not all(r["checks"][1]) and all(r["checks"][0])
                        else r["fullGrade"][1] for r in panel) + len(incomplete)
print(f"Including missing Luna submissions with a Sol fallback: {all_staged_solves}/{len(panel + incomplete)}"
      f" for ${all_staged_cost / 1e6:.6f}; Sol alone ${all_sol_cost / 1e6:.6f}")

# Choose the worker before seeing the response. Each run in a group receives
# the same Sol probability. The group costs and accuracy are historical means.
groups = []
for provider in case_counts:
    runs = [r for r in panel + incomplete if r["provider"] == provider]
    gains = sum(r["fullGrade"][0] - r["fullGrade"][1] for r in runs if "fullGrade" in r)
    gains += sum(r["solPassed"] for r in runs if "lunaOutcome" in r)
    premium = sum(r["historicalMicros"][0] - r["historicalMicros"][1] for r in runs)
    assert premium > 0 and gains > 0
    groups.append((gains, premium))
all_luna_cost = sum(r["historicalMicros"][1] for r in panel + incomplete)
all_luna_solves = sum(r["fullGrade"][1] for r in panel)
available = all_staged_cost - all_luna_cost
probability = available / (all_sol_cost - all_luna_cost)
assert 0 <= probability <= 1
expected = all_luna_solves + probability * sum(gains for gains, _ in groups)
print(f"Matched single-worker mixture: P(Sol)={probability:.4f}, expected solves={expected:.2f}")
best = float(all_luna_solves)
for gains, premium in sorted(groups, key=lambda g: g[0] / g[1], reverse=True):
    spend = min(available, premium)
    best += gains * spend / premium
    available -= spend
print(f"Matched single-worker mixture optimized on these two callers: expected solves={best:.2f}")
