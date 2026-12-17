# Compiler feedback: one corrected case, no fresh Fusion gain

Explicit compilation caught candidates that runtime tests had incorrectly made
look complete. A cheap compiler-first repair cleared the expanded queue checks,
but the next fresh streaming task produced no accepted solution. Fusion remains
unpromoted on this evidence.

The [report](../../benchmarks/fusion/compiler-feedback-report.json) records all
24 model calls in this slice of research, including unsuccessful critique,
repair and control calls. Its $0.405674 total is incremental research spend,
not the price of one successful request. Amounts are client-side usage estimates,
not invoices; review, orchestration, CPU and latency are not included.

## Queue pressure after a ledger reset

The task is [#1912](https://github.com/openclaw/clawrouter/pull/1912). The first
frozen comparison used 27 public and 59 preservation tests. Luna and Sol passed
both runtime suites; DeepSeek's edits failed source admission. Two-model edit
consensus abstained.

A subsequent source review found missing cases. Five additional public tests
exercised same-batch pressure, retry jitter, null messages and malformed fields.
The original Luna answer failed those checks. An explicit TypeScript check also
found narrowing errors in that answer and its first cheap correction. The old
runtime scores remain recorded; they do not establish compiler correctness. The
separate compiler check passed for the original Sol control; its certificate
and candidate digest are recorded in the report.

Starting from the original Luna answer, two compiler-first Luna repairs then
passed compilation, all 32 expanded public tests and all 59 preservation tests.
An independent source review found no P0–P2 issue. The
[final research patch](../../benchmarks/fusion/queue-compiler-selected.patch)
applies to the report's queue base revision; it is not a change to current
production code.

| Logical path | Observed estimate | Cache-neutral estimate |
| --- | ---: | ---: |
| Original Luna draft + two compiler-first repairs | $0.009169 | $0.007717 |
| Original Sol draft | $0.055879 | $0.046434 |

The cheaper path cost about 84% less on this case. That is a post-hoc development
result: the expanded tests and compiler gate were added after earlier answers
had been inspected. All unsuccessful experiments remain charged in the report.
It is not a fresh generalization result or a latency result.

## Fresh streaming-error task

The task is [#1678](https://github.com/openclaw/clawrouter/pull/1678). Its public
fixture was independently reviewed before reference access. Review restored
unreadable-body accounting and reader checks, caller-abort discrimination,
native OpenAI/Anthropic SSE passthrough, and deep native-envelope preservation.
The resulting 30-test fixture was frozen before the reference implementation
was materialized. Baseline: 10/30. Reference: compiler pass, 30/30 public and
36/36 preservation tests.

One old preservation test prescribed obsolete fallback wording. Its other
assertions were restored in the public fixture before freeze. It is explicitly
excluded from the 36-test preservation roster.

The frozen policy allowed a Luna draft, at most two Luna repairs and a separate
original-source Sol control. The control also served as fallback; it was called
once, and the whole cheap prefix was charged to any fallback path. Compiler and
public feedback were available to repairs. Preservation results were sealed
until selection and never used as repair feedback.

The first Luna response truncated, the next failed compilation, and the last
failed exact source admission. The Sol control also failed compilation because
it left unused helpers. Its 36/36 preservation result did not override that
failure. All four calls settled at $0.155567; the policy accepted no candidate.

A separate post-hoc repair pair used the same Sol draft, its actual compiler
receipt and only the source file named by its diagnostics. Luna introduced a
syntax error. Sol compiled but passed 29/30 public tests, failing unreadable-body
operation/reader preservation. Neither was accepted. The pair cost $0.026913.
The report includes the shared original Sol draft in each logical path's cost,
while charging that real call only once to the campaign.

A further pair repaired that runtime failure using the same compiled candidate,
its retained public failure and the corresponding public-test snippet. Both
answers passed compilation, 30/30 public tests and 36/36 preservation tests.
The pair cost $0.028944. The cheaper answer is retained as a rejected
[research patch](../../benchmarks/fusion/stream-runtime-selected.patch) against
the pinned streaming base.

| Logical path, including shared draft and prior compiler repair | Observed estimate | Cache-neutral estimate |
| --- | ---: | ---: |
| Sol draft + Sol compiler repair + Luna runtime repair | $0.152550 | $0.129855 |
| Sol draft + Sol compiler repair + Sol runtime repair | $0.178038 | $0.150752 |

The runtime-passing cheaper path cost about 14% less. Source review then rejected
both answers: malformed UTF-8 could be rewritten lossily, and timeout-like
error text could misclassify caller/upstream failures as request deadlines.
Neither candidate is accepted despite the passing compiler and test scores.

A separate three-case diagnostic check confirmed both defects after selection:
each candidate passed 0/3; the original baseline and reference each passed 1/3.
The reference also failed the two invalid-UTF-8 preservation cases. These are
post-selection diagnostics, not replacements for the frozen 30-test scores.
The reference's original qualification therefore does not establish the full
lossless-body contract either.
This is another post-hoc result,
not a correction to the failed fresh score. Both paths include the same earlier
Sol draft and compiler repair; those real calls are counted once in campaign
spend. The unsuccessful Luna compiler repair also remains in research spend.

## What this supports

Use real compiler evidence before accepting runtime success. Keep missing or
contradictory compiler evidence distinct from a legitimate compile failure.
Localizing repair context can reduce request size, but did not itself produce
a successful repair here. A compiler pass also did not imply runtime correctness.

Tests used the cached Node 24.22.1 Linux/arm64 image; compilation used pinned
TypeScript 7.0.2 on Darwin/arm64. This is a cross-platform qualification profile,
not proof of every platform. Source, fixture, toolchain and receipt identities
were checked; owned containers and temporary source copies were removed. No new
model download, VM or GPU was allocated.

The campaign had $38.967609 remaining from its $400 cap after these calls,
including earlier retained unknown-charge holds. This is a historical snapshot.
Raw provider receipts and local test captures are not published; report hashes
identify the retained artifacts, so this repository alone cannot independently
reproduce every reported live-model result.
