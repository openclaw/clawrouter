# Independent repair-policy comparisons

`runRepairPanel(tasks, callbacks)` runs independent cheap-only, strong-only and
cheap-first fallback arms for each task. A fusion arm invokes a fresh strong
attempt when its cheap candidate fails the public check. It does not reuse the
strong-only control response. Every attempt contributes to that arm's cost.

The runner saves each candidate and public result before making a fallback
decision. It saves every policy selection before any full evaluation starts.
A full failure cannot trigger another attempt or change an earlier selection.
Identical selected candidates within one task share a full evaluation receipt.

The module is an opt-in benchmark helper. It does not change gateway routing,
make provider requests itself, or enable production fusion.

## Callback contract

Pass a nonempty array of task objects with unique `id` values. Supply:

- `generate(taskIndex, role, callId)`: return `{ files, record }`. `role` is
  `cheap` or `strong`; `files` is an ordered JSON-compatible source-file array
  or `null` for a rejected artifact. `record` contains the supplied `callId` as
  `id`, plus nonnegative integer `costMicros` and `normalizedMicros`.
- `measure(task, files, full)`: return an evaluation receipt with boolean
  `valid` and `passed` fields. `full: false` must expose only public evaluation;
  `full: true` may use the held-out evaluation.
- `save(name, value)`: persist each complete receipt durably before resolving.
  Names start with `leg-`, `selection-` or `grade-`.
- `warm(task, taskIndex)`: prepare the task's runtime before policy timing starts.
  An optional monotonic `now()` callback replaces `performance.now()`.

Callers own provider admission, spending limits, request identity, source and
test integrity, response decoding, and storage privacy. Use an exclusive run
location. Generation must use the same task context and model settings for
each arm; it must not read prior control responses or hidden outcomes.

Callback errors propagate without automatic retry. The caller must preserve
uncertain provider accounting before deciding whether another run is safe.
This helper does not authenticate callback receipts or enforce their isolation.

## Matched public repair

Set `matchedRepair: true` in the callback options to compare fusion with a
strong control that can also repair a failed public check. Both adaptive arms
have at most two calls; cheap-only still has one. A public pass stops either
adaptive arm. Missing artifacts can use the same single repair allowance.

For a repair, `generate(taskIndex, role, callId, previous)` receives a copy of
that arm's prior `{ files, public, call }` receipt. The strong control uses a
`/repair` call ID; fusion retains `/fallback`. Initial calls have no fourth
argument. Apply the same public-feedback prompt policy to both repair calls;
the helper does not construct prompts. Full evaluation remains unavailable
until all selections finish. Enabled rows include `matchedRepair: true`.

The default remains a single strong attempt and a fresh fusion fallback with
the original three-argument generation callback.

## Scoring

`comparisonSummary(rows, expectedIds)` rejects mismatched panels and invalid or
overflowing cost totals. A development lead requires fusion to preserve every
strong success, solve every task, beat cheap-only quality, cost at least 10%
less than strong-only under both reported and normalized pricing, and take no
more than 20% longer. These are development screening thresholds.

`productionQualified` is always `false`. A small or previously exposed panel
cannot establish deployment readiness. A public pass is not proof of complete
correctness; the full results remain necessary even when fusion stops early.

Run the focused checks with:

```sh
node --test test/fusion-repair-panel.test.mjs
```
