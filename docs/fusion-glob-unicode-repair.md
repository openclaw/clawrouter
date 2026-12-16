# Unicode repair with explicit correctness checks

The final candidate passes **95,506 Unicode matching comparisons**, the original tests in affected packages, seven constructor contracts, and an eight-worker shared-matcher check. It fixes both missing valid matches and false positives. The first two repair candidates passed the large matching oracle but failed additional constructor checks; they remain recorded as rejected artifacts.

This is a post-hoc repair study following the [Glob continuation experiment](fusion-glob-comparison.md). It changes the objective explicitly: preserve the documented matching semantics rather than reproduce an incorrect original output. It does not change the earlier experiment's failed optimization verdict.

## A stronger oracle

The earlier behavior-preservation tests correctly rejected a changed Unicode output, but that alone did not say whether the new answer was right. The independent oracle maps 17 selected glob forms to anchored Go regular expressions. It covers literal characters, single-character wildcards, stars, character lists and alternatives, under both unrestricted and slash-separated matching.

Inputs enumerate strings up to four characters from `a`, `b`, `c`, `d`, `é`, `😀` and `/`, plus eight longer edge cases. The 2,809 input entries include repeated edge cases. Across 17 patterns and two separator modes, there are 95,506 comparisons per implementation. Explicit true and false sanity cases check the oracle itself. The [fixture](fusion-glob-unicode-oracle_test.go.txt) contains the complete construction.

| Artifact | Mismatching comparisons |
| --- | ---: |
| Original Glob | 491 |
| Earlier Luna seed | 491 |
| Earlier two-Luna continuation | 85 |
| Earlier mixed continuation | 491 |
| Earlier Sol-from-original control | 491 |
| First Luna repair | 0 |
| First Sol repair | 0 |
| Final boundary repair | 0 |

The two-Luna continuation had fixed many inherited errors while introducing the false positive already reported. For example, `a?b` should match `aéb`, whereas `*a?b{b,cd}` should reject `aéb` and match `aébb`. Both repair models received the same broken two-Luna artifact and four public examples. The exhaustive oracle was not included in their prompts; both generations completed before evaluation.

## Why the first repairs were insufficient

Independent source review found a boundary bug in both initial repairs. After reserving the fixed Unicode suffix, an empty value slice was never evaluated. Thus `NewBTree(NewAny(nil), nil, NewText("é")).Match("é")` incorrectly returned false. Additional cases cover ASCII suffixes, Unicode prefixes, both sides, empty input, nonempty values and rejection of a wrong suffix. The [constructor fixture](fusion-glob-unicode-contracts_test.go.txt) asserts all seven outcomes.

The initial Luna repair also scanned an entire fixed-length row at each search position before testing its first matcher. A failed search could become quadratic. A diagnostic with `*[ab]`, a long literal sequence of `x`, and `?`, searched against only `c` characters, showed the effect:

| Variant | 512 literal characters | 1,024 | 2,048 |
| --- | ---: | ---: | ---: |
| Original | 8,083 ns | 17,456 ns | 39,121 ns |
| First Luna repair | 793,539 ns | 3,156,076 ns | 11,010,436 ns |
| First Sol repair | 7,750 ns | 15,457 ns | 30,539 ns |
| Final repair | 9,082 ns | 22,914 ns | 40,412 ns |

Each cell is total time for three calls, not time per call. These are diagnostic observations from separate runs, not matched latency distributions or a general performance claim. The large slowdown agrees with the source-level repeated-scan finding.

## The final repair

The final step starts from the Sol repair and allows Luna to edit only `match/btree.go`. The working `Row` code stays byte-identical to the Sol parent. The change evaluates `offset == limit`, releases acquired segments, and terminates when an unsuccessful empty boundary cannot advance. It preserves the Unicode byte-length handling without retaining the first Luna candidate's repeated scan.

The [final patch](fusion-glob-unicode-final.patch) applies directly to the same [pinned original source](https://github.com/gobwas/glob/tree/5ccd90ef52e1e632236f7326478d4faa74f99438). It includes the selected parent changes and the final boundary correction. The [first Luna](fusion-glob-unicode-luna-repair.patch) and [first Sol](fusion-glob-unicode-sol-repair.patch) patches are preserved for diagnosis; both fail the expanded constructor requirements and should not be mistaken for the final repair. Retain the [upstream license](fusion-glob-LICENSE.txt).

Validation of the final candidate included:

- Independent production-library compilation and unchanged tests in `compiler`, the root package and `match`.
- Four explicit public Unicode cases and all 95,506 oracle comparisons, with zero mismatches.
- All seven constructor outcomes and the long-rejection diagnostic.
- Eight workers making 1,000 calls each to one compiled matcher, using varying Unicode widths and both matching and nonmatching inputs.
- Independent source review, which found no actionable defects in the final candidate.

The shared-matcher check is a functional concurrency test, not a race-detector run. This study does not claim exhaustive correctness for every glob grammar form, invalid UTF-8, arbitrary custom matchers or all performance workloads.

## Cost and what this establishes

| New repair call | API generation cost |
| --- | ---: |
| Luna repair of the broken continuation | $0.005383 |
| Sol repair of the same broken continuation | $0.071796 |
| Targeted Luna boundary correction of the Sol repair | $0.003852 |
| Total new repair calls | **$0.081031** |

The selected lineage includes the earlier two-Luna artifact ($0.008151), the Sol repair and the final Luna correction: **$0.083799** across four generation calls. The alternative initial Luna repair is included in total experimental spend but is not on that selected lineage. Costs describe generation API charges; they exclude native compute and independent review usage.

The result demonstrates a verified artifact-repair sequence with a real correctness improvement. It does not prove that mixing models outperforms a single model given the final expanded requirements: the last worker received additional counterexamples, and no fresh single-model control was run against that complete prompt. No router default or production deployment changed.

## Reproduce

Use Go 1.27.3 targeting Linux arm64. The recorded binaries were cross-compiled on macOS arm64 and executed in the pinned Linux arm64 image; the [results manifest](fusion-glob-unicode-results.json) distinguishes host and target.

Apply the final patch to the pinned original, then use the [import-literal rewriter](fusion-glob-import-rewrite.go.txt) to place its production source under `original/` in a `fusioncompare` module. Rewrite imports from `github.com/gobwas/glob` to `fusioncompare/original`. Keep a root `comparison.go` containing `package globtest`, and declare `go 1.27.0` in `go.mod`.

For public checks, install the [public Unicode fixture](fusion-glob-unicode-public_test.go.txt) and constructor fixture. For full checks, replace the public fixture with the oracle fixture, add the [concurrency fixture](fusion-glob-unicode-concurrent_test.go.txt), and retain the constructor fixture. Do not install the public and full oracle files together; both declare the same helper interface. Run `CGO_ENABLED=0 go test -count=1 -v .`.

The full oracle test records mismatch counts rather than failing solely on those counts, so require `mismatches == 0` and matching actual/expected hashes in every `FUSION_GLOB_ORACLE` row. This allows the same fixture to measure broken baselines without hiding their failures. The public, constructor and concurrency tests do fail on wrong outcomes. Also run the original affected-package tests in the original source layout. The JSON manifest records outcomes, source hashes, protocol/result/audit hashes and diagnostic timings; raw model/native receipts remain private.

The follow-up [complete-requirements control panel](fusion-glob-controls.md) compares direct models, same-model review and cross-model review with the expanded requirements supplied upfront.
