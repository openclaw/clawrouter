# Actionable feedback from baseline counterexamples

Hash differences can reject an invalid optimization but cannot explain how to repair it. `scripts/fusion-counterexample-feedback.mjs` turns a pair of authenticated JSON snapshots into bounded expected/observed differences for a worker.

```js
const feedback = counterexampleFeedback({
  id: 'configured-decode',
  baseline: { snapshot: expectedJSON, sha256: expectedHash },
  candidate: { snapshot: observedJSON, sha256: observedHash },
  maxDifferences: 8,
  maxBytes: 8192,
});
```

Each snapshot is an exact UTF-8 JSON string, at most 64 KiB. Its SHA-256 must match the supplied hash before parsing. Use hashes already bound to the verified full-run evidence and match the case identity and fixture provenance before calling this helper. The helper cannot establish those bindings itself.

Differences use JSON Pointer paths and distinguish an absent field from a present `null`. Large values become bounded previews with their full encoded value hash. Values too deep for preview serialization carry a `preview-depth-limit` reason instead. Output defaults to eight differences and 8 KiB; supported limits are 1–16 differences and 2–16 KiB. Depth and traversal limits set `truncated` instead of allowing unbounded diagnostics. The helper performs no logging or provider calls.

This is diagnostic feedback, not an acceptance gate. `equal` means the exact input hashes match. Different serialization of equivalent JSON can produce `equal: false` with no leaf differences. Truncated output can omit the actual defect. Keep [complete baseline comparison](fusion-baseline-equivalence.md), execution checks and quality measurement as the admission authority.

In the Mapstructure development case, both rejected proposals produced the same authenticated witness: the baseline decoded `Name` as `new`, `Enabled` as `true` and `Tags` as `["a", "b"]`, while the proposals retained `old`, `false` and `["old"]`. This makes the skipped-field behavior visible to a repair worker. Extracting the witness required three native runs and no inference calls; improving model repair success still requires a separate experiment.
