# Low-cost repair of the remaining Glob mismatches

A targeted Luna revision fixes all six false positives found by the [expanded grammar smoke](fusion-glob-broad-smoke.md). The resulting artifact has zero mismatches in that 887,216-comparison corpus and passes the earlier correctness, original-test, concurrency and rejection gates. Its selected generation lineage costs an estimated **$0.010094** across three Luna calls, plus a deterministic import correction.

This is a development result on exposed source, not production qualification or a general success-rate estimate. It supports using cheap generation with executable feedback for this task; it does not establish that combining different models is necessary.

## Two targeted changes

The new call could edit only `match/single.go` and `match/prefix_suffix.go`. The three previously repaired files stayed byte-identical to the [import-corrected Luna review](fusion-glob-controls.md#zero-call-compiler-recovery).

- `Single.Match` rejects an empty input when decoding consumes zero bytes. A single-character wildcard must consume one character.
- `PrefixSuffix.Match` requires enough input bytes for both fixed strings after checking the prefix and suffix. A pattern such as `a*a` cannot match one `a`, and `é*é` cannot reuse one `é` for both sides.

The existing `PrefixSuffix.Index` overlap behavior is preserved because the original tests explicitly assert it. This repair changes the two `Match` methods and does not redefine that separate API.

The [incremental correction](fusion-glob-residual-correction.patch) applies to the import-corrected parent. The [complete patch](fusion-glob-final-repair.patch) applies directly to the [pinned original source](https://github.com/gobwas/glob/tree/5ccd90ef52e1e632236f7326478d4faa74f99438), including the earlier Unicode and boundary fixes. Retain the [upstream license](fusion-glob-LICENSE.txt).

## Observed qualification

| Check | Result |
| --- | --- |
| Independent production-library build | Pass |
| Original `compiler`, root and `match` tests | Pass |
| Four public Unicode cases and seven constructor cases | Pass |
| Earlier 95,506-comparison regex oracle | Zero mismatches |
| Expanded 568-pattern, 887,216-comparison oracle | Zero mismatches, zero compilation errors |
| Four additional `AnyOf` constructor cases | All expected outcomes |
| Eight workers × 1,000 calls to a shared matcher | Pass |
| Long-rejection guard | Pass; full 2,048-size probe totals 96,454 ns for three calls |

The expanded native result reproduces the independently computed JavaScript expected hash: `777416d3c7e3d36f6add7c5fae23e2c9e67ea0728c0ab7f83e0a4936d9803a39`. The concurrency check is functional, not a race-detector run. The rejection probe is a coarse regression guard, not a general performance comparison.

The worker received the six known failure examples and the relevant source/tests. The frozen expanded corpus was used for verification. Because the failure examples came from that development corpus, the successful rerun is repair validation, not an unseen held-out evaluation.

## Cost and provenance

| Selected call | Generation estimate | Cache-normalized estimate |
| --- | ---: | ---: |
| Initial Luna draft | $0.005071 | $0.004538 |
| Luna self-review | $0.003148 | $0.005001 |
| Targeted residual repair | $0.001875 | $0.001548 |
| Selected lineage | **$0.010094** | **$0.011087** |

The missing import between the second and third calls was corrected deterministically, with zero additional model calls. These lineage totals exclude unused experimental controls; the [earlier report](fusion-glob-controls.md) includes those costs. The latest stage made exactly one generation call, with no reroll, and seven native runs plus one standalone library build.

Costs are estimates from recorded usage and tariffs, not verified provider invoices. Cache normalization charges all input tokens at the uncached rate. Native execution and independent review usage are excluded. The [manifest](fusion-glob-final-results.json) records costs, source hashes, protocol/result/audit hashes, and observed outcomes. Raw receipts remain private.

## Reproduce and remaining scope

Apply the complete patch to the pinned original. Follow the [earlier fixture instructions](fusion-glob-unicode-repair.md#reproduce) for the original tests, Unicode oracle, constructors, shared matcher and rejection guard. Use the [expanded oracle generator](../scripts/fusion-glob-oracle.mjs) with one rewritten production tree:

```sh
node scripts/fusion-glob-oracle.mjs original > broad_oracle_test.go
CGO_ENABLED=0 go test -count=1 -v -run TestFusionGlobBroadOracle .
```

Run the generator from ClawRouter and write its output into the reconstructed `fusioncompare` module. Run Go in that module. Require zero mismatch and compilation-error counts and equal actual/expected hashes; the diagnostic process alone can succeed for incorrect candidates. For the added `AnyOf` cases, adapt the variant imports in the [constructor diagnostic](fusion-glob-anyof_test.go.txt) to the corrected tree or reconstruct the named variants as previously documented.

The recorded toolchain is Go 1.27.3, cross-compiled on macOS arm64 and executed in the pinned Linux arm64 image. No new image, machine or model download was used.

The finite grammar omits double stars, escaping, deeper compositions, several character-class forms, invalid UTF-8 and arbitrary custom matchers. Those remain outside this result. No routing default or production deployment changed.
