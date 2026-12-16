# Baseline behavior checks for refinement

An optimization can pass its performance fixtures while changing an unrelated configuration. Before accepting lower allocation counts or latency, compare a fixed behavior inventory against the unchanged baseline.

`scripts/fusion-baseline-equivalence.mjs` exports `compareBaselineSnapshots`. It requires a nonempty inventory of unique case IDs and exactly one SHA-256 snapshot per case from each artifact. Missing, repeated, unexpected or malformed records throw. Different valid hashes return a failed comparison with the affected IDs. Execution order does not affect comparison order.

```js
const behavior = compareBaselineSnapshots({ expectedIds, baseline, candidate });
return { passed: behavior.passed, quality: allocationCounts, feedback: behavior };
```

Use this in the `verify` callback of [verified refinement](fusion-verified-refinement.md), after checking that both executions succeeded, used the same pinned fixture and runtime, and covered the entire inventory. The helper compares supplied records; it does not authenticate receipts or run code. Freeze the baseline independently of the current best candidate to prevent successive refinements from accumulating behavior drift.

Choose snapshots that expose the behavior under test: decoded values, error content, metadata and input mutation. Serialization rules matter. JSON tags or custom marshalers can hide fields, and nil versus empty collections may be significant. Canonicalize only ordering that the contract explicitly treats as irrelevant.

Include fast-path and fallback configurations, such as metadata enabled and disabled, and check that the inventory detects a known regression. Repeat the baseline to detect unstable snapshots before grading candidates. A match proves agreement only for the declared cases; it is not general equivalence or a substitute for held-out tests.
