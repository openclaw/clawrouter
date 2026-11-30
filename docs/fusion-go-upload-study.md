# Native Go upload compatibility study

Cheap-first routing failed to preserve strong-only correctness on this historical
HTTP upload repair. All three policies passed the public test after one call.
Only strong-only passed the withheld test. The public pass stopped the cascade
before its strong fallback, so lower model charges did not satisfy the quality
gate.

The [observations](fusion-go-upload-study.json) retain all three calls, usage,
frozen tariffs, timings and protocol hashes. The initial result is negative. Exposed-task follow-ups below show one repaired
draft and one rejected review, with no production routing or deployment change.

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

## Exposed-task requirements review

A follow-up reused the same task with a three-call ceiling for every policy.
After the first public pass, cheap-only and cascade performed one cheap review
against the author requirements and effective current source. Strong-only still
stopped on its first public pass. The cascade reserved a strong third call if
needed. Reviewers received no withheld-test feedback. Order was cheap-only,
strong-only, then cascade.

| Policy | Combined tests | Calls | Model cost USD | Warm workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | 2/2 | 2 | 0.006685 | 24.094 |
| Strong-only | 2/2 | 1 | 0.033408 | 24.841 |
| Cascade | 2/2 | 2 cheap | 0.006676 | 28.681 |

This draw passed the development gate: cascade used 80.02% less model cost and
15.46% more workflow time than strong-only. The five calls cost $0.046769.
However, a later zero-call replay showed that both initial cheap drafts already
passed both tests before review. One review changed source; the other did not.
The result does **not** establish that review caused the quality result. The
policy and call ceiling also changed together, so this is not an isolated
ablation or fresh held-out evidence.

## Conditional replay of the original drafts

A separate replay selected both initial-study cheap drafts by policy identity
and their public pass. Each received one new cheap requirements review using
its saved source and public feedback. Selection did not filter for favorable
withheld outcomes; neither reviewer received withheld feedback. Both seeds had
failed the original withheld transport test.

| Original draft | Review outcome | New model cost USD | Draft plus review cost USD | Review workflow seconds |
| --- | --- | ---: | ---: | ---: |
| Cheap-only | Both tests passed | 0.003212 | 0.006557 | 11.809 |
| Cascade | Invalid anchored edits; no native validation | 0.003469 | 0.006604 | 9.817 |

One failed draft was repaired; the other review was rejected before compilation.
The replay therefore failed its all-drafts-recovered gate. Its two calls cost
$0.006681; inherited generation costs are shown once for comparison and were
not charged again. These timings exclude inherited generation and later
combined grading. There is no new strong control or end-to-end speed claim.
An original public-passing artifact remains available when review fails, but
that does not turn the rejected repair into a success.

## Later review draws and exact retry

A second draw reviewed both original failed drafts again. Each received a
maximum of two cheap calls, with a retry carrying the rejected edits and precise
public feedback. Both passed the public and combined tests on the first call,
so this draw did not exercise that retry path.

A separate diagnostic then retried the **exact rejected review** from the
first conditional replay. It supplied that rejected edit batch and the
`source_anchor_not_unique` error against the same saved source. The new cheap
response produced valid edits and passed both tests. It was selected because of
the observed failure; this is a targeted recovery check, not an unbiased comparison.

| Follow-up | Original draft | Combined tests | New model cost USD | Inherited plus new cost USD | Review workflow seconds |
| --- | --- | --- | ---: | ---: | ---: |
| Second review draw | Cheap-only | 2/2 | 0.003025 | 0.006370 | 9.486 |
| Second review draw | Cascade | 2/2 | 0.003142 | 0.006277 | 9.757 |
| Exact rejected-review retry | Cascade | 2/2 | 0.003185 | 0.009789 | 10.437 |

These three new calls cost $0.009352. The last row includes the original draft
and its failed review once; those charges were not incurred again. The second
draw starts from the original drafts, independently of the earlier reviews.
Timing covers only each new review and public validation. It excludes inherited
generation, inherited reviews and later combined grading. None of these rows
has a new strong control or establishes an end-to-end cost or latency gain.

## Limits and implication

One historical task and one draw per policy cannot establish population accuracy
or a general model ranking. Training exposure is unknown; model weight revisions
are not independently pinned. Private raw traces and harness files are not
published, so hashes bind the observations without independently reproducing
the model calls.

This result exposes a stopping-policy weakness: a partial public test can accept
an incomplete repair and suppress fallback. Requirements review initially repaired one saved failed draft and
rejected the other. Later draws and an exact retry repaired both seeds. This
remains an exposed-task development lead requiring fresh repeated validation,
not a qualified routing policy. All follow-ups here reuse the same task.
