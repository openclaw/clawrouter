# Native Go upload compatibility study

Cheap-first routing failed to preserve strong-only correctness on this historical
HTTP upload repair. All three policies passed the public test after one call.
Only strong-only passed the withheld test. The public pass stopped the cascade
before its strong fallback, so lower model charges did not satisfy the quality
gate.

The [observations](fusion-go-upload-study.json) retain all three calls, usage,
frozen tariffs, timings and protocol hashes. This is a negative development
result, with no production routing or deployment change.

## Task and qualification

The task is a public [Crawlkit upload compatibility fix](https://github.com/openclaw/crawlkit/commit/eff687079b22663b7ca2cf8a0b0d62d0f2017259).
Mutable file uploads must support an unknown declared length while checking the
local file size, and permit missing digests while verifying supplied digests.
The task description came from the author's commit title and revised release-note
bullet, with before/after content hashes. It did not come from withheld tests.

Two preparation attempts stopped before native execution or model calls: the
first extractor supported only inserted release notes, and the next grouped
adjacent Markdown bullets together. Both exclusions remain recorded. Explicit
revised-bullet extraction then preserved the complete author requirement.

Before inference, a deterministic hash assigned one original changed test to
public feedback and one to withheld grading. The original parent compiled and
failed both partitions and their union; the fixed revision passed all three,
with matching complete native test counts. No tests or production stubs were
invented. The original module and test file were retained, with only standard
library and local package imports admitted.

A pinned Go compiler built Linux binaries. Tests ran in an immutable, non-root
Linux sandbox without network access. Repository tests did not execute on the
host. The two selected tests are not the complete project test suite.

## Fixed comparison

Each policy received identical author requirements, numbered original source
and the public test. Models were `openai/gpt-6-luna` and
`openai/gpt-6.1-terra`, with low reasoning effort, at most two calls per policy,
and 8,192 output tokens per call. Filtered compiler feedback and a validated
compiler-error correction were equally available. Neither was needed here.
Order was strong-only, cascade, then cheap-only. Combined grading happened
after all three policies finished.

| Policy | Public tests | Combined tests | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | --- | ---: | ---: | ---: |
| Strong-only | 1/1 | 2/2 | 1 | 0.033788 | 24.706 |
| Cascade | 1/1 | 1/2 | 1 | 0.003135 | 10.226 |
| Cheap-only | 1/1 | 1/2 | 1 | 0.003345 | 14.096 |

Both cheap drafts failed the withheld unknown-length transport test. The public
test covered optional digests. Passing it did not prove that the draft preserved
the second behavior described in the author requirements.

The prespecified gate required both strong-only and cascade to pass, cascade
cost below 90% of strong-only, and workflow time no more than 120% of strong-only.
The correctness requirement failed. All calls cost $0.040268 in total under the
frozen usage tariffs; this is not invoice reconciliation or current pricing.
Workflow time includes generation and public validation, and excludes the
separate 19.464-second compiler warmup and later combined grading.

## Limits and implication

One historical task and one draw per policy cannot establish population accuracy
or a general model ranking. Training exposure is unknown; model weight revisions
are not independently pinned. Private raw traces and harness files are not
published, so hashes bind the observations without independently reproducing
the model calls.

This result exposes a stopping-policy weakness: a partial public test can accept
an incomplete repair and suppress fallback. A requirements review after a public
pass is a candidate follow-up, but this study does not test or validate it. Any
follow-up on this task must be labelled exposed-task development rather than new
held-out evidence.
