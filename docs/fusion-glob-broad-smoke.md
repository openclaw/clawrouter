# Expanded Glob grammar smoke

A later [targeted repair](fusion-glob-final-repair.md) fixes the six recorded mismatches and passes this same frozen corpus. The results below preserve the earlier artifacts and their failures.

This follow-up tests the immutable mixed-model and import-corrected cheap patches from the [complete-requirements control panel](fusion-glob-controls.md) against a larger generated grammar. It adds no model calls and changes neither patch.

The corpus contains 568 distinct patterns made by concatenating one to three tokens from `a`, `b`, `é`, `/`, `?`, `*`, `[ab]` and `{a,é}`. Adjacent stars are excluded because `**` has separate path semantics. Inputs enumerate zero to four characters from `a`, `b`, `é`, `😀` and `/`: 781 strings. Each pattern is evaluated with unrestricted matching and with `/` as a separator, yielding **887,216 comparisons per variant**.

JavaScript regular expressions compute the expected result hash before native execution. The Go fixture independently uses Go's regular-expression engine. Every variant must reproduce that expected hash, compile every generated pattern, and report zero mismatches. Four explicit oracle sanity checks cover Unicode characters and separator behavior. This broadens the previous finite oracle; it does not make it exhaustive.

## Results

| Variant | Comparisons | Compile errors | Wrong answers | Expanded gate |
| --- | ---: | ---: | ---: | --- |
| Original Glob | 887,216 | 0 | 7,018 | Fail |
| Mixed-model repair | 887,216 | 0 | 6 | Fail |
| Import-corrected cheap review | 887,216 | 0 | 6 | Fail |

Both repaired variants produce the same complete answer hash. They retain the large correctness improvement, but neither qualifies under this expanded gate. A successful earlier finite suite must not be treated as complete validation.

All six remaining mismatches are false positives shared by the two repaired variants:

| Pattern | Input | Separator mode | Expected | Observed |
| --- | --- | --- | --- | --- |
| `/*/` | `/` | unrestricted | false | true |
| `?` | empty string | unrestricted | false | true |
| `a*a` | `a` | unrestricted | false | true |
| `b*b` | `b` | unrestricted | false | true |
| `é*é` | `é` | unrestricted | false | true |
| `?` | empty string | slash-separated | false | true |

`?` must consume one character, and prefix/suffix matches cannot reuse the same character on both sides of a star. These cases identify the next repair scope. This report preserves every prior candidate; it applies no additional fix and makes no deployment change.

## Reproduce

The [oracle generator](../scripts/fusion-glob-oracle.mjs) has no external dependencies. It exports the deterministic corpus, a Go fixture generator, and a receipt parser that requires a complete comparison count, zero compilation errors, zero mismatches, and matching hashes for acceptance.

Reconstruct the three production trees as described in the [control-panel report](fusion-glob-controls.md#reproduce), using the original, [mixed](fusion-glob-control-cross.patch), and [import-corrected cheap](fusion-glob-control-recovered.patch) sources under `original/`, `cross/` and `recovered/`. Keep the same `fusioncompare` module and import rewriting. Generate the exact fixture with:

```sh
node scripts/fusion-glob-oracle.mjs original cross recovered > broad_oracle_test.go
CGO_ENABLED=0 go test -count=1 -v -run TestFusionGlobBroadOracle .
```

Run the generator from the ClawRouter checkout, and write its output into the reconstructed comparison module. Run the Go command in that module. The recorded execution used Go 1.27.3 targeting Linux arm64, cross-compiled on macOS arm64.

The Go test records mismatches so it can measure incorrect baselines; process success is not semantic acceptance. For each `FUSION_GLOB_BROAD` row, require `patterns == 568`, `inputs == 781`, `comparisons == 887216`, `compileErrors == 0`, `mismatches == 0`, and equal actual/expected hashes. The expected hash is `777416d3c7e3d36f6add7c5fae23e2c9e67ea0728c0ab7f83e0a4936d9803a39`. The [manifest](fusion-glob-broad-results.json) records the observed counts, previews, hashes and execution pins. Raw native receipts remain private.

## Limits

This is a development smoke test on already exposed source. It adds one native execution, no model calls and no generation spend. The grammar deliberately omits double stars, escaping, negated or ranged character classes, deeper compositions, invalid UTF-8 and many constructor-level cases. It measures matching semantics, not general performance or race freedom. The earlier concurrency, original-test and rejection checks remain separate obligations for any subsequent repair.
