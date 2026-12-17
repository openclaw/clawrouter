# A tiny mentor smoke exposed missing line labels

The bounded mentor rejected its only finding because it cited the wrong line.
It skipped the revision worker, kept the candidate unchanged and added $0.000770
in estimated model cost. The known diagnostic defect remained. This is a
negative development result, not evidence of a capability gain.

The [report](../../benchmarks/fusion/bounded-mentor-smoke-report.json) records the
run against the [scoped mentor adapter](../fusion-scoped-repair-cli.md#optional-grounded-mentor-review)
at `b1839cc850f7bf931bf8e35a1d920c9ca0cbe065`. The engineering follow-up labels
source lines explicitly. That format change has offline tests; this run does
not measure its effect on model quality.

## Fixed development case

The seed is the passing-but-defective timeout candidate from the
[earlier Go follow-up](verified-regression-followup-results.md). On a fresh
qualification with the cached source and Go toolchain, it compiled and passed
all 14 public checks and 24 original tests. It passed one of two existing
transport diagnostics and failed the positive-override check.

Those diagnostics were already known to the experimenter. Their source and
results were excluded from the mentor prompt and worker feedback, but this is
still a development case rather than a fresh held-out sample. The original
`WithTimeout(0)` task contract was supplied unchanged.

The fixed policy allowed one `openai/gpt-6-luna` review and at most one Luna
revision, with 2,048 completion tokens per call. It allowed no repair retry.
The maximum quoted cost was $0.089088 within a $0.25 trial cap. The prompt used
changed-region windows with a 32 KiB cap on the actual wire request. Compiler
and complete public/original checks remained mandatory.

## Observed result

The mentor returned a quote from `rest/engine.go` and cited line 275. That quote
occurs at line 292. The strict location check rejected it; the experiment did
not assess the semantic correctness of the finding. No worker call followed.
The existing candidate and its 1/2 diagnostic result were preserved.

| Measurement | Result |
| --- | ---: |
| Actual mentor / revision calls | 1 / 0 |
| Source-window bytes | 12,744 |
| Full wire bytes | 15,905 |
| Incremental estimated model cost | $0.000770 |
| Incremental cache-neutral estimate | $0.000664 |
| Prior seed-path estimated cost | $0.012458 |
| Combined selected-path estimate | $0.013228 |

All usage settled, with no new unknown charge. The campaign had $38.697335
remaining. These are client-side estimates rather than invoices; local CPU,
source review and orchestration are excluded.

## Engineering response

The review supplied window bounds without per-line labels. The adapter now renders each visible line as `lineNumber|content`, including
windows that start midway through a file. The prompt tells the mentor to use
those numbers and omit the labels from its exact quote. CRLF, tabs, embedded
pipes and final empty lines are preserved. The context and wire byte limits
include the labels. On this seed, source context grows from 12,744 to 14,562
bytes, still below the 32 KiB cap.

Location and quote checks stay strict. This change does not relocate findings,
accept a quote from an omitted file, or establish that a grounded finding is
correct. A separate model comparison is needed to measure whether numbering
improves admission or useful repairs.

## Reproduce the candidate behavior

At Go-zero base `93b3f5030fbf5cad686d552ab22b0d2506124a44`, apply the
[seed patch](../../benchmarks/fusion/mentor-smoke-seed.patch). Copy the existing
[public fixture](../../benchmarks/fusion/gozero-public_test.go.fixture) and
[mixed-timeout fixture](../../benchmarks/fusion/gozero-mixed-timeouts_test.go.fixture)
into `rest` as two `_test.go` files. The mixed fixture already includes the
positive-override check; do not also copy the single-check fixture.

```sh
go build ./rest
go test -json -vet=off -count=1 ./rest
```

The seed patch reconstructs the captured candidate exactly. The public fixture
matches the executed bytes; the published mixed fixture is the exact `gofmt`
output of the executed diagnostic source. The Go-zero-derived patch retains
its [license](gozero-LICENSE.txt). The private run separated compiler, public,
original and diagnostic suites. It used a compatibility wrapper for an original
internal-method call while preserving its assertion; the seed keeps that
original method signature and does not need the wrapper for reproduction.

Four isolated native runs reused the qualified source, image, module cache and
Go 1.21.13 toolchain. Source mounts were read-only, networking disabled, and all
capabilities dropped. Their containers and temporary workspaces were verified
removed. Raw provider receipts remain private; their hashes bind the report but
do not independently reproduce billing. No default routing or deployment changed.

The [single numbered-window follow-up](numbered-mentor-smoke-results.md) retained
another rejection: the start line was correct, but the quote and declared end
line disagreed. It led to deriving the end line in the caller.
