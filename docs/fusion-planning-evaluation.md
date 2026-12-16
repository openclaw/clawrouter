# Planning before implementation: YAML repair evaluation

A stronger planner did not make the cheap implementer a better replacement for the stronger model on this task. Strong-plan-to-Luna passed **2/3** for **$0.171899**; direct Sol passed **3/3** for **$0.142942**. The predeclared development criterion was not met.

[Machine-readable results](fusion-planning-results.json) include all outcomes, charges and receipt hashes. Raw responses and source capsules are omitted; this is not a standalone reproduction package.

## Task and qualification

The independent task uses a public [five-file YAML serialization repair](https://github.com/pb33f/go-yaml/commit/64b83dc9025af2e76932810a5fdf4e8b77d18b58). The defect changes a caller's node tree while dumping it, affecting later reads, repeated serialization and concurrent use. The module archive was already cached. Its checksum and the selected parent/reference Git blobs were verified; no new archive or model was downloaded.

Six qualification runs established that the parent passes all 88 original root-package test/example entry points and 1,004 test events. It fails the added public immutability regression and the full set of three added regressions. The reference passes every scope, including all 91 entry points and 1,022 events. Original test and subtest identities and statuses were preserved.

All five edited files passed a recorded-input exclusion screen covering 30,317 evidence files. This is campaign-input exclusion, not a claim about model pretraining. The benchmark covers the root public API; changed internal-package tests, the race detector and allocation performance require separate qualification.

## Controlled comparison

Each arm has three samples of the same repair. Luna and Sol receive the same original files, read-only context and public test input. Direct implementers have an 8,192-token output limit. Planners have a 2,048-token limit and return at most six findings, each with an exact original source path, line and quote. A Luna worker receives the validated findings and produces the repair.

All three Sol plans were valid. All three Luna plans were rejected by the plan contract, so their workers received empty advice. Rejected plans were still charged and were not retried. Arm order was rotated. All 18 calls completed before candidate grading, and all 12 public selections were saved before hidden tests ran.

| Arm | Full-suite successes | Generation charge | Cache-neutral cost |
| --- | ---: | ---: | ---: |
| Luna alone | 2/3 | $0.008857 | $0.015842 |
| Sol alone | 3/3 | $0.142942 | $0.291674 |
| Sol plan → Luna implementation | 2/3 | $0.171899 | $0.332620 |
| Luna plan → Luna implementation, empty advice | 2/3 | $0.012714 | $0.031876 |

Charges include every planner and implementer call, including invalid plans. Cache-neutral cost reprices all input tokens at the ordinary input rate; it is a comparison measure, not an additional invoice. The 18 physical calls cost **$0.336412** in total.

Twenty native evaluations were retained and audited. One earlier native evaluation has no retained outcome: its adapter rejected a 95-file source inventory against Go's 39-file compiled closure before saving the receipt. The recovery used the already-qualified closure paths and hashes, retained every root test and editable file, and reused every paid response. No model call was repeated.

Every candidate that passed public tests also passed the held-out tests in this pilot. An unsuccessful candidate failed an original zero-node regression, demonstrating why preserving the original suite matters. Other failures included the new immutability contract. These observations do not establish that the verifier is complete.

## Consequence

This result rejects the proposed stronger-plan/cheap-implementation substitution for this source. It improves neither full-test success nor generation cost against direct Sol, and it does not beat the cheap-planner control. Keep this strategy out of default routing on the strength of this experiment.

Three samples of one bug are not three independent bugs. All models here are from OpenAI, so this is not a cross-family review study. The evaluation also does not compare runtime allocations or serving latency: functionally passing repairs may differ in implementation quality and performance. Broader qualification remains required before any production claim.

A [subsequent allocation audit](fusion-yaml-allocation-evaluation.md) found identical overhead in all nine passing repairs. It is separate from the functional comparison above.
