# Spew transfer: one cheap call reduces allocations

A single `openai/gpt-6-luna` call reduces Go-spew v1.1.1 allocations from **130/492 to 73/267** on public profiles and **622/4,881 to 365/2,832** on held-out profiles. Output lengths and SHA-256 hashes match the original in every profile. The call cost **$0.006487**. This is a bounded source-optimization result, not evidence that multiple models outperform one model.

The planned two-step Luna chain stopped after its first accepted candidate reached both public targets (117 and 442 allocations). The second call was never dispatched or reserved. Direct and refined snapshots therefore contain the same artifact and count as one physical request, not two independent results. This exercises the [verified target stop](https://github.com/openclaw/clawrouter/pull/1718) on a fresh library.

## Source and change

The [exact patch](fusion-spew-qualified.patch) applies to [Go-spew v1.1.1](https://github.com/davecgh/go-spew/tree/8991bc29aa16c548c550c7ff78260e27b9ab7c73), with its [ISC license](fusion-spew-LICENSE.txt). Only `spew/common.go` and `spew/dump.go` change. Applying this patch to the pinned baseline reproduced the selected candidate byte-for-byte.

The patch uses `io.StringWriter` where available, writes indentation without a temporary repeated byte slice, keeps the first 16 pointer-chain entries in an inline buffer (with append overflow), and adds a defensive nil-map guard in pointer traversal. The existing dump entry point still initializes that map, so the guard is not a demonstrated allocation-saving mechanism. It retains the original traversal logic. Writer checks cover ordinary complete-write implementations; write-call segmentation and error/short-write behavior are not promised equivalent.

The source ZIP was already cached: 60,320 bytes, SHA-256 `6b44a843951f371b7010c754ecc3cabefe815d5ced1c5b9409fb2d697e8a890d`. Cached checksum-database membership was verified, and two GitHub metadata requests bound selected ZIP blobs to the tag/tree. No archive or model download was needed. The legacy ZIP has no `go.mod`; the native harness adds only `module github.com/davecgh/go-spew` as synthetic module metadata, verified separately from the ZIP.

## Acceptance and limits

All 15 selected original top-level tests/examples and 1,536 configuration cases passed before acceptance. The configuration grid covers six shapes, 64 option masks, two depth limits and two indentation choices, comparing complete output hashes and method-call counts to the original. Some option combinations intentionally overlap. A deliberate method-dispatch mutant produced 128 differences, confirming the grid can detect that behavioral regression. The held-out nested profiles stayed outside the model request and were evaluated after selection.

The environment is Go 1.27.3, Linux arm64, CGO disabled, using the same pinned native image for both artifacts. Inactive CGO/build-constrained files are excluded from the compiled closure; the original CGO example remains staged as runtime test data. A first qualification attempt timed out before saving a native receipt. One explicitly reconciled retry passed; the timeout is not counted as a source-test failure or erased from the record.

The recorded-input scan covered 30,437 evidence files, 203 legacy cohorts and 4,212 opaque inputs. Both canonical and shorthand repository identifiers were checked across all five editable originals. Three exact allocation-only exceptions were retained. This excludes recorded campaign exposure under that scan; it says nothing about model pretraining novelty.

After selection, baseline and candidate also passed 36 pointer/writer cases: three payload shapes, depths 1/15/16/17/32/64, and method dispatch enabled/disabled. These compare `Sdump` against `Fdump` through both Write-only and StringWriter implementations, then compare complete baseline/candidate hashes. All 36 match. This post-hoc check specifically crosses the new inline-buffer boundary; it was not part of the original acceptance gate.

## Warm performance

| Workload / batch | Baseline median ns/op | Candidate median ns/op | Time reduction | Baseline median B/op | Candidate median B/op |
| --- | ---: | ---: | ---: | ---: | ---: |
| public / 4 | 8,560 | 6,138 | 28.3% | 4,104 | 3,634 |
| public / 16 | 27,966 | 21,730 | 22.3% | 16,052 | 14,213 |
| heldout / 8 | 41,298 | 34,853 | 15.6% | 31,445 | 28,640 |
| heldout / 64 | 321,552 | 307,457 | 4.4% | 252,300 | 230,204 |

These are three samples per workload and artifact using `testing.Benchmark`, following an initial correctness call. Input construction and source/output checks stay outside the timed loop; `Sdump` stays inside. The allocation counts match the earlier objective. The same pinned Linux arm64 image runs both artifacts, sequentially. This is descriptive evidence from one shared host, not a controlled latency distribution or a cold-start measurement. The largest held-out profile improves time by only 4.4% despite a roughly 42% allocation reduction. Allocations saved are not a speedup multiplier.

## Reproduction

Use an existing checkout at the pinned source commit. Apply the patch and copy the [public](fusion-spew-public_test.go.txt), [held-out](fusion-spew-heldout_test.go.txt), [configuration](fusion-spew-configuration_test.go.txt) and [pointer/writer](fusion-spew-pointer-writers_test.go.txt) fixtures into distinct `_test.go` files under `spew/`. Add the synthetic module declaration above if needed. Run `CGO_ENABLED=0 go test -v ./spew` with Go 1.27.3 on both baseline and candidate. The configuration and pointer/writer fixtures emit hashes; compare their full ordered observations across both runs, since passing a fixture alone does not establish equivalence.

For timing, replace the public and held-out allocation fixtures with the [public timing](fusion-spew-timing-public_test.go.txt) and [held-out timing](fusion-spew-timing-heldout_test.go.txt) versions: their names intentionally overlap. Run `CGO_ENABLED=0 go test -v ./spew -run 'TestFusionSpew(Public|Heldout)$'`. These fixtures retain baseline output checks outside the timed loop.

[Machine-readable results](fusion-spew-results.json) preserve costs, allocation profiles and receipt hashes. Full execution receipts and model responses remain private. No Clawrouter default, upstream Spew release, race-detector or cross-platform qualification is implied.
