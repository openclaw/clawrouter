# A critic did not improve this recovery task

The fixed critic workflow produced the same candidate as the cheap model and
cost more than the independent strong model. Both implementations passed the
original package tests, but neither compiled against the dataset's withheld API
contract. No withheld assertions ran. This comparison demonstrates no Fusion
gain and does not change default routing.

The [report](../../benchmarks/fusion/recovery-critic-report.json) follows the
[timeout and streaming study](verified-regression-followup-results.md).

## Task and fixed policy

The next unused record in the previously frozen order was
[Go-zero #1821](https://github.com/zeromicro/go-zero/pull/1821), addressing
[custom panic recovery](https://github.com/zeromicro/go-zero/issues/1606).
The source base was `ec3e02624c0b6ea726b34de08d9192d4edaacb6b`.
Its 562,879-byte source archive was downloaded once; all 939 files matched
pinned Git blobs. The existing toolchain, image and module cache were reused;
missing dependency metadata and three required dependency versions were filled
before offline qualification. No new VM, GPU or model download was used.

The issue requests a configurable panic response and suggests `SetRecoverHandler`
or an equivalent custom handler. The prompt included its title/body, five
production files and all 14 original test files in the handler package. It did
not include the reference implementation, withheld tests or the dataset's
identifier hint. No additional API signature was prescribed.

The policy was written before reference access:

- Cheap: Luna medium, at most two attempts with compiler and original-test feedback.
- Fusion: reuse that exact cheap result; one Sol low critique, then at most two
  Luna medium worker attempts using the same public feedback.
- Strong: Sol medium, at most two attempts from original source with the same
  compiler and original-test feedback.
- Seal every selection before applying the dataset's feature-test patch.
  Reuse the actual strong arm only if Fusion has no public-passing candidate;
  do not change the selection after withheld results.

The reference passed compilation and all 67 tests. The unmodified base passed
its 64 original tests and failed to compile with the withheld test patch.
Qualification used Go 1.21.13 on Linux/arm64 with read-only source/modules and
private writable build/temporary directories.

## Result and accounting

| Arm | Model calls on its path | Estimated model cost | Original tests | Withheld tests |
| --- | ---: | ---: | ---: | --- |
| Cheap | 1 | $0.003760 | 64/64 | compilation failed; none executed |
| Fusion | 3 | $0.060829 | 64/64, identical cheap candidate | compilation failed; none executed |
| Strong | 1 | $0.058239 | 64/64 | compilation failed; none executed |

There were four actual calls, because Fusion shares the cheap call. Total
observed model cost was $0.119068; no new unknown-charge reservation remains.
These are client-side provider usage estimates, not invoices. They exclude
review, local execution and orchestration. Cache-neutral estimates are retained
separately in the report. The campaign budget had $38.732850 remaining afterward,
including prior spending and holds.

The critic found no required changes. The following worker returned the same
candidate. Its $0.002950 cost was avoidable under a different no-change policy,
but that policy was not this experiment and would not fix API incompatibility.
The full-context critic alone cost $0.054119, close to the strong generation's
$0.058239. This is evidence against assuming that a critique is inherently cheap.

## API compatibility is separate from behavior

The cheap implementation adds `httpx.SetRecoverHandler`. The strong one adds a
per-server `WithRecoverHandler` middleware option. Independent source review
found no P0–P2 defect under the issue's wording, but that is not runtime proof.

The withheld tests instead expect `RecoverHandler(callback)` to return a
middleware factory. Both candidates preserve the original `RecoverHandler(next)`
shape, so those tests stop during compilation. Report this as API incompatibility,
not a zero-percent runtime score. Their user-visible custom-response behavior
was not independently established by these withheld tests.

## Interrupted sealing and exact recovery

A harness filename collision interrupted the run before any candidate was
sealed: `selection.json` already contained source-selection metadata. The
original failed result is retained. No model call was repeated.

A separate zero-call recovery reconstructed all four prepared request hashes,
replayed their exact edits, matched the resulting source to the native compiler
and public-test inputs, and verified that Fusion equals cheap. It wrote a
separate candidate file and seal before any candidate withheld test. Identical
candidates shared one withheld result. This is an interrupted prospective
comparison with explicit recovery, not an uninterrupted run.

## Reproduce the compiler boundary

Use a clean Go-zero checkout at the pinned base for each arm. Apply either
[`recovery-cheap.patch`](../../benchmarks/fusion/recovery-cheap.patch) or
[`recovery-strong.patch`](../../benchmarks/fusion/recovery-strong.patch), then run:

```sh
go build ./rest/...
go test -json -vet=off -count=1 ./rest/handler
```

The original tests pass. Apply
[`recovery-official-tests.patch`](../../benchmarks/fusion/recovery-official-tests.patch)
and repeat the test command to reproduce the API compilation failure. On a
separate clean base, applying
[`recovery-reference.patch`](../../benchmarks/fusion/recovery-reference.patch)
and the official test patch reproduces the passing reference. These patches are
covered by the [Go-zero license](gozero-LICENSE.txt).

The published patches reproduce source/test behavior. Raw provider receipts and
complete local captures remain private; artifact hashes do not make live model
billing independently reproducible. A future trial should freeze a precise API
contract before generation and test a smaller critique context with explicit
abstention. Those are hypotheses, not measured gains here.
