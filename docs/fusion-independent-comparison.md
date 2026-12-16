# Independent repair comparison

This comparison tests two tiny scoped workers against one stronger model on
[the independent regression cohort](fusion-independent-regressions.md).
It keeps the original tests and distinguishes public selection from later full
grading. These are development measurements on two selected source defects.

## Fixed protocol

The candidate gives one file to each of two `openai/gpt-6-luna` workers. A single
local Luna repair is available for compilation or admission failure, followed
by a fresh `openai/gpt-6.1-sol` whole-task fallback if needed. The control uses a
whole-task Sol draft and at most one fresh Sol fallback. Luna workers use low
reasoning effort; the Sol control and whole-task fallback use medium effort.
All requests use a 4,096-token completion limit and anchored edits.

Each worker receives its full owned source, module metadata and public
regressions. The control receives exactly the union of these source/context
views. Both arms use the same existing Go-CLI image and original shellwords
fixture. The verifier pool uses two isolated compiler workspaces and fresh
restricted containers, with at most two running concurrently. No image or
source download is required.

The schedule is candidate/control, then control/candidate. All four selections
are fixed using the 27 public top-level tests before running the 32 full tests.
The strict smoke gate requires every selection to pass full grading, lower
candidate aggregate actual and cache-neutral cost, and faster candidate route
time in each pair. Cache-neutral pricing preserves token counts while treating
cached input as uncached. Costs are client tariff estimates, not invoices.

Route timing includes model calls, response capture, coordination and public
native verification including container cleanup. Later full grading is outside
that timing. Every attempt has a locally generated ID before dispatch; full
verdicts bind to exact selected artifact digests. Accounting is audited after
workspaces close. The protocol allows at most 12 model calls and 30 native
repository checks, with a 6,432,162-microUSD reservation ceiling.

## Observed result

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | No public-pass selection | 3 | 24,473 | 21,590 | 24,740.058 |
| 1 | Control | 32/32 | 1 | 11,944 | 22,348 | 22,626.425 |
| 2 | Candidate | 32/32 | 3 | 16,854 | 27,782 | 35,155.279 |
| 2 | Control | 32/32 | 1 | 10,244 | 20,648 | 17,806.508 |

The strict gate **failed**. Candidate full-pass selections: 1/2; control: 2/2. Candidate was faster in 0/2 pairs. The run used 8 model calls and 20 native repository checks.

New estimated spend was 63,515 microUSD ($0.063515); cumulative campaign spend or reservation is 355,251,244 microUSD, with $44.748756 remaining. The older unresolved reservation is unchanged.

In the first candidate, the distance worker declared an `[]int` row but retained
`[]uint16` allocations. Those ordinary Go type errors were not given a local
repair hint by the current syntax-only selector. The whole-task fallback then
failed public verification. This identifies a concrete follow-up: bind located
compiler type errors to the affected worker and test that repair route in a
separately frozen comparison. It does not turn this failed attempt into a gain.

The [audited summary](../benchmarks/fusion/independent-comparison.json) retains
all four outcomes, costs, artifact digests and the protocol hash. Authenticated
raw receipts, source snapshots and native outputs remain private. Small sample
size, reused public source and capture overhead limit generalization; this is
not a deployed latency SLO or an invoice reconciliation. No runtime default is
changed by this report.

## Follow-up: localized type-error feedback

This follow-up keeps the prior batch, initial requests, model/effort settings,
source/context, runtime fixtures, two-pair order and strict gate unchanged. The
only repair-policy addition is the published assignment-type hint: a verified
initial public compiler failure in exactly one worker's current source may
trigger the existing single local-repair slot. It does not add another repair
or fallback. Exact candidate source is also saved before each verification in
both arms, adding a small journaling cost to measured route time.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 4 | 16,015 | 27,098 | 36,952.345 |
| 1 | Control | No public-pass selection | 2 | 18,928 | 39,736 | 34,532.015 |
| 2 | Candidate | 32/32 | 4 | 15,776 | 26,853 | 34,622.104 |
| 2 | Control | No public-pass selection | 2 | 19,648 | 40,456 | 34,618.847 |

The strict gate **failed**. Candidate full-pass selections: 2/2; control: 0/2. Candidate was faster in 0/2 pairs. There were 0 initial compiler hints and 0 successful public local repairs.

The run used 12 model calls and 18 native repository checks. New estimated spend was 70,367 microUSD ($0.070367); cumulative campaign spend or reservation is 355,321,611 microUSD, with $44.678389 remaining. All calls settled and compiler workspaces closed before the audit.

The [audited result](../benchmarks/fusion/type-feedback-comparison.json) and
[hint events](../benchmarks/fusion/type-feedback-events.json) retain the gate,
per-pair outcomes and source/feedback hashes. This is a new small-sample draw,
not a replay of identical model outputs or a causal latency estimate. A hint
that never fires cannot explain a gain. Broader quality and production latency
remain unqualified, and this report changes no routing default.

In this follow-up both distance workers hit `source_anchor_not_unique`, and
both admission-repair attempts repeated that rejection. No assignment-type
hint fired. Both accepted candidate artifacts came from the whole-task
fallback, so their passing grades do not demonstrate successful composition
of the two worker patches. The next isolated question is whether the existing
line-range edit format removes this earlier obstacle.

## Follow-up: line-range edit format

This follow-up changes edit encoding in both arms to inclusive line ranges
with boundary preservation. It keeps the prior models, effort, token caps,
source/context user payloads, runtime fixtures, type-error hint, order and
strict gate. Source hashes, ownership checks and complete verification still
apply; the model no longer copies an exact search anchor. All candidate source
views are retained before verification, as in the preceding follow-up.

| Pair | Arm | Full result | Calls | Cost (microUSD) | Cache-neutral cost | Route (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Candidate | 32/32 | 2 | 1,094 | 948 | 6,289.175 |
| 1 | Control | 32/32 | 2 | 29,172 | 36,860 | 28,858.093 |
| 2 | Candidate | 32/32 | 2 | 492 | 1,017 | 4,900.356 |
| 2 | Control | No public-pass selection | 2 | 13,452 | 34,320 | 25,356.366 |

The strict gate **failed**. Candidate full-pass selections: 2/2; control: 1/2. Candidate was faster in 2/2 pairs. There were 0 initial compiler hints and 0 successful public local repairs.

The run used 8 model calls and 20 native repository checks. New estimated spend was 44,210 microUSD ($0.044210); cumulative campaign spend or reservation is 355,365,821 microUSD, with $44.634179 remaining. All calls settled and compiler workspaces closed before the audit.

The [audited result](../benchmarks/fusion/line-range-comparison.json) and
[hint events](../benchmarks/fusion/line-range-events.json) retain the gate,
per-pair outcomes and source/feedback hashes. This is a new small-sample draw,
not a replay of identical model outputs or a causal latency estimate. The individual admission and repair events identify whether a selected artifact
came from the workers or the whole-task fallback. Broader quality and production latency
remain unqualified, and this report changes no routing default.

Both line-range candidate selections composed the two initial Luna batches;
neither used a local repair or the whole-task fallback. All four worker edit
batches admitted, and both resulting artifacts passed 32/32 full tests. The
candidate totals were 1,586 microUSD actual and 1,965 cache-neutral microUSD,
versus 42,624 and 71,180 for the control: 96.3% and 97.2% lower respectively.
Total measured route time was 11,189.531 ms versus 54,214.459 ms, 79.4% lower,
and the candidate was faster in both pairs.

The control passed one of its two full selections. Its failed selection and
all of its calls remain in the totals. The strict gate requires every control
selection to pass as well, so **this is a promising observed quality/cost/time
advantage, not a passed strict qualification**. The small sample and fresh
model draws do not isolate a causal effect of the format change. No type-error
hint fired, so this run does not measure that helper's live benefit.

The successful configuration uses existing caller options:

```json
{"editFormat":"line-range","preserveLineBoundaries":true}
```

Keep this opt-in for independently verifiable file tasks. Confirmation needs
more fixed, prospectively declared draws with every outcome retained; broader
repository coverage remains necessary before a default-routing recommendation.
These successful artifacts came from two instances of one model, not a
qualified OpenAI/Claude mixed-provider run.
