# Verified component repairs and repository regressions

The streaming-error repair now passes its compiler, 30 public checks, five
additional audit checks and 36 preservation tests, with no P0–P2 finding in the
reviewed component. A new Go timeout comparison still rejected the cheap policy:
it passed the new-feature checks but broke an existing repository assertion.
These results do not promote a default Fusion policy or establish a general gain.

The [report](../../benchmarks/fusion/verified-regression-followup-report.json)
continues the [compiler-feedback study](compiler-feedback-results.md). It retains
failed attempts as well as passing gates. Costs are client-side usage estimates,
not invoices; CPU, orchestration and source-review costs are excluded.

## Closing the streaming-error gaps

The earlier 30/30 public and 36/36 preservation scores did not cover malformed
UTF-8, a caller cancellation reason containing timeout-like words, or a leading
UTF-8 BOM. Source review found those gaps. Separate diagnostic fixtures confirmed
them; the original frozen scores were retained unchanged.

A cheap correction fixed malformed UTF-8 replay and used the operation's actual
timeout classification. A later correction addressed BOM preservation. Its
first response had an exact search at an incorrect line number. A zero-call
unique-anchor replay admitted those bytes, but the BOM checks still failed:
the attempted fix changed parsing after decoding had already removed the BOM.
The next correction used the source reviewer's decoder diagnosis and passed all
gates. It then passed an independent component source review.

The [final component patch](../../benchmarks/fusion/stream-verified-component.patch)
is a research artifact against the report's historical base, not a production
change. Its selected model path costs $0.159124, including the reused Sol draft,
its compiler correction and every selected Luna correction. Earlier unsuccessful
experiments remain in research spending. This is post-hoc development evidence,
not a fresh comparison or an all-in service price.

## A new derived Go timeout task

The next task came from an unused Go-zero dataset row, selected by a recorded
hash order before inspecting its reference patch. The public issue asks for
route-level timeout bypass for SSE. The pre-reference benchmark contract chose
`WithTimeout(0)`; the upstream patch instead adds `WithIgnoreTimeout()`. The
upstream reference passed only 4/11 of the chosen checks.

That mismatch is retained. This is a derived behavior challenge, not a
Multi-SWE-bench score. A separate coordinator-authored positive control proved
the chosen API and real two-frame SSE behavior testable. Neither its source nor
the upstream patch was sent to the model participants.

The fixture was reviewed before reference access. It checks default and positive
timeouts, option ordering, mixed routes, caller context, middleware, flushing,
and delivery beyond the global timeout. A test-only compatibility adapter keeps
an original assertion usable across the reference's internal helper signature
change; its reference-assisted origin is recorded. The positive control passed
compilation, all 11 public checks and all 24 preserved package tests.

Luna and Sol received the same medium reasoning setting and a three-round limit,
with compiler and public-test feedback. Both started from original source. The
policy preferred a public-passing cheap result and reused the independent Sol
arm only as fallback. Selections were sealed before the 24 original tests.

| Frozen arm | Calls | Estimated model cost | Public checks | Original tests |
| --- | ---: | ---: | ---: | ---: |
| Luna | 2 | $0.004595 | 11/11 | 22/24 |
| Sol | 1 | $0.033871 | 11/11 | 24/24 |

The two failed Luna test identities were one assertion and its parent. Source
review confirmed the underlying defect: it removed the server write deadline
even when no route disabled timeouts. The initial source review found no P0–P2 issue in Sol; later mixed-route
diagnostics below found an additional gap. It disables connection-level read/write deadlines server-wide when any
route disables timeouts; normal routes retain their timeout middleware. That
tradeoff belongs to this derived contract.

The cheaper result was not accepted. It was also slower in this single run:
69.3 seconds for its generation/verification arm versus 51.5 seconds for Sol,
before final preservation grading. These are observations, not latency estimates
for a service. The [strong control patch](../../benchmarks/fusion/gozero-strong-control.patch)
is retained against the pinned base under the [Go-zero license](gozero-LICENSE.txt).

## Public repository tests belong in repair feedback

The failed assertion was already part of the public repository. A separate
post-hoc experiment therefore treated those 24 tests as visible repair feedback,
while retaining the frozen trial's failure. It also added three public regression
checks for default connection deadlines, disabled connection deadlines and
negative-duration fallback. Luna improved from 12/14 to 13/14, then regressed to
12/14, while the existing suite stayed at 22/24. Neither correction was accepted.
The two new calls cost $0.004022.

A separate DeepSeek flash correction also failed: 13/14 public checks and
22/24 repository tests for $0.004106. A metered Sol critic followed by one Luna
worker then passed compilation, all 14 public checks and all 24 repository tests
for an additional $0.007863. Its selected path cost $0.012458, including the
original cheap attempts and both critic/worker calls.

That runtime pass was still insufficient. Source review found that a positive
route override longer than the global timeout retained the shorter global HTTP
connection deadline. A separate real-HTTP diagnostic used a 100 ms global limit,
a one-second route limit and a response after 200 ms. The baseline and the
critic/worker candidate failed; the independent strong control passed. This
post-selection diagnostic does not rewrite the frozen comparison, and the
critic/worker result remains rejected at this stage.

The next Luna call cost $0.002307 and corrected the positive-override behavior,
passing the 14 public checks, 24 repository tests and first transport diagnostic.
Source review then found a second interaction: with a global timeout of zero,
a positive timed route imposed a transport deadline on its otherwise untimed
siblings. The strong control had this gap too. A second post-selection diagnostic
adds that mixed-route case; it does not change the original frozen test scores.

The final follow-up uses another $0.001854 Luna call. Its selected model path
costs $0.016619 across six calls, compared with the strong control's single
$0.033871 call. All Go experiments together cost $0.058618, including that
control and every rejected repair. These are model-usage estimates: the source
reviews, diagnostic authoring and local execution are not priced. The extra
round trips also prevent treating this as a latency win. The final candidate passes compilation, 14 public checks, 24 original tests and
both transport diagnostics, with no remaining P0–P2 finding in the reviewed
component. The [verified patch](../../benchmarks/fusion/gozero-verified-component.patch)
is retained separately from the strong control. Runtime and source acceptance
are reported separately in the machine-readable artifact.

This distinguishes ordinary repository regression feedback from genuinely
withheld evaluation. An operational repair loop should use the repository tests
it can already run; a research evaluator must keep its reserved checks separate.

## Reproduce the Go checks

Use a clean checkout of `zeromicro/go-zero` at
`93b3f5030fbf5cad686d552ab22b0d2506124a44`. Apply the desired candidate patch
from this report. Copy
[`gozero-public_test.go.fixture`](../../benchmarks/fusion/gozero-public_test.go.fixture)
and [`gozero-mixed-timeouts_test.go.fixture`](../../benchmarks/fusion/gozero-mixed-timeouts_test.go.fixture)
into its `rest` directory as two files ending in `_test.go`. The second fixture
already includes the positive-override diagnostic; do not also copy the earlier
single-test diagnostic. The published fixtures are formatted copies of the
executed sources; their hashes are listed separately from native receipt hashes.

Run `go build ./rest`, then `go test -json -vet=off -count=1 ./rest`.
The reproduction did not run `go vet`. Go 1.21.13 was used for
this study. The commands may need to fetch the base revision's pinned modules
unless those dependencies are already cached. These checks reproduce the
candidate behavior; they do not reproduce model generation or its billed cost.
The combined reproduction passed 40/40 checks with the published fixtures and
unmodified original tests. Its container and temporary source copy were removed.

## Qualification and limits

The Go runs reuse a checksum-qualified Go 1.21.13 toolchain, the existing cached
Linux/arm64 image and module cache. The new source archive was 606,960 bytes and
all 1,004 files were verified against pinned Git blobs. Missing dependency
metadata and one reported test dependency were filled before offline execution.
No new model download, VM or GPU was allocated.

Preflight review caught two harness defects before any model call: a missing
roster in the child summary, and a writable alias to supposedly read-only source.
The runner now returns complete receipts, mounts only scratch/build directories
writable, and checks the whole materialized source inventory. Production code is
compiled separately. Public runs exclude original test sources; the frozen
comparison's original tests ran only after sealing. Owned containers and working
copies are retired before a result is accepted.

Raw provider receipts and local captures are not published. The report binds
retained artifacts by hash; this repository alone cannot reproduce every live
model result. The Go task is one derived component exercise, and the streaming
result used post-hoc diagnostics and review feedback. Neither establishes broad
Fusion reliability or justifies changing default routing.
