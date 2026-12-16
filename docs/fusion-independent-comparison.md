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
