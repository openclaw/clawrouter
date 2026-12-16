# Glob continuation controls and Unicode regression

The four-call experiment **does not establish a mixed-model gain**. The second Luna candidate passes public checks but fails the frozen Unicode workload. The Luna seed, mixed continuation and solo control preserve the tested outputs and raw zero-allocation condition. A later matched comparison of those passing artifacts is explicitly exploratory. In that follow-up, the single Luna seed reduced the two public ASCII profile timings by about 12–15% versus original in both processes, but did not meet the required held-out improvement.

## Frozen comparison

The source is [gobwas/glob v0.2.3 at the pinned commit](https://github.com/gobwas/glob/tree/5ccd90ef52e1e632236f7326478d4faa74f99438). Its cached archive was checksum-checked and its 59 selected Go files matched the Git tree. The three editable files had no overlap in a scan of 30,464 recorded campaign evidence files. This is recorded-input exclusion, not evidence that the old public library was absent from model training.

The baseline passed 33 top-level tests across all six packages with tests. Each candidate separately compiled the production packages and ran the unchanged original tests in the three affected or dependent packages: `compiler`, the root package, and `match`. Public verification also required original output hashes and zero raw allocation totals on both public profiles.

Four calls were fixed before dispatch: Luna from original, Luna from that seed, Sol from the same seed, and Sol from original. Both continuations used the same passing Luna source and public feedback. Full workload grading ran only after all four generations completed. There were no rerolls.

| Policy | Actual generation cost | Cache-neutral cost | Public checks | Full checks |
| --- | ---: | ---: | --- | --- |
| Luna seed | $0.004033 | $0.003471 | pass | pass |
| Luna → Luna | $0.008151 | $0.007019 | pass | **fail** |
| Luna → Sol | $0.076477 | $0.064515 | pass | pass |
| Sol alone | $0.071036 | $0.059793 | pass | pass |

Continuation costs include the shared seed. Do not sum these policy rows: there were four physical calls costing **$0.151631 total**. Cache-neutral values reprice cached input at the ordinary input rate; they are comparison estimates, not additional charges. The primary execution used 20 native candidate checks and skipped its planned three-way timing when the cheap control failed full grading. No router or deployed default changed.

The full fixture contains four matching profiles and a differential corpus with 16 patterns, 16 inputs and two separator policies. Valid compilations produce match decisions; rejected patterns produce error outcomes. This yields 452 recorded corpus outcomes. Comparisons preserve the baseline's behavior, including inherited limitations; they are not a proof that every baseline match is semantically correct.

## The rejected continuation

The two-Luna candidate changes Unicode consumption in `Row.matchAll` but leaves `Row.Index` returning a rune count where `BTree` expects a byte count. Independent source review found this concrete false positive:

```text
pattern: *a?b{b,cd}
input:   aéb
expected match: false
```

The row consumes the input, but the wrong segment length allows the right branch to reuse the final `b`. A separate [regression probe](fusion-glob-unicode-regression_test.go.txt) confirmed the result in both follow-up processes: original, seed, mixed and solo return false; the two-Luna candidate returns true. The frozen full Unicode profile had already rejected the candidate through its output hash. The artifact was preserved unchanged, not repaired and relabeled as the original draw.

Exact patches apply directly to the pinned original: [Luna seed](fusion-glob-seed.patch), [rejected two-Luna candidate](fusion-glob-cheap.patch), [mixed continuation](fusion-glob-mixed.patch), and [solo control](fusion-glob-solo.patch). Retain the [upstream license](fusion-glob-LICENSE.txt).

## Exploratory matched timing

After the primary failure, a separate protocol measured original, seed, mixed and solo together. It used eight balanced rounds per profile, forward order in one process and reverse order in another: **256 complete samples**. Each sample targets 50 ms with `GOMAXPROCS=1`; matching uses precompiled patterns. Setup, compilation, output checks and input construction are outside the timed loops. Each operation evaluates the profile's eight cases.

Only parsed import literals were rewritten to place source copies in separate packages. The [rewriter](fusion-glob-import-rewrite.go.txt) preserves other source bytes, aliases, comments and runtime strings. All measured outputs matched the original, and every sample had zero `MemAllocs` and `MemBytes`. Using only rounded allocations-per-operation would not establish this: an initial baseline used rounded counters, so it was replaced with raw-counter qualification before any paid calls.

Ratios below are medians of within-round candidate/control ratios, with the middle two averaged. Lower is faster. The same descriptive threshold is used for each comparison: at most 0.95 on both held-out profiles and at most 1.05 on public profiles, in both processes.

| Profile | Seed/original R1 | R2 | Mixed/seed R1 | R2 | Mixed/solo R1 | R2 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| public/small | 0.877 | 0.857 | 0.952 | 0.935 | 0.849 | 0.824 |
| public/large | 0.862 | 0.848 | 0.955 | 0.962 | 0.814 | 0.819 |
| heldout/unicode | 1.011 | 0.997 | 1.002 | 0.981 | 1.142 | 1.125 |
| heldout/mixed | 0.967 | 1.011 | 0.996 | 0.986 | 1.014 | 1.028 |

Seed/original meets this follow-up threshold: **false**. Mixed against both seed and solo meets it: **false**. These comparisons were specified after the primary experiment's outcomes were known; they do not repair its failed claim or demonstrate transfer to another task. The data can motivate a future confirmation, not a default switch.

## Reproduce and limits

Measurements ran in the pinned Linux/arm64 container. Test binaries were cross-compiled with Go 1.27.3 on a macOS/arm64 host; the manifests' `go version ... darwin/arm64` identifies that host compiler, not the execution platform. The native runner inspected the pinned image and set `GOOS=linux` and `GOARCH=arm64` for compilation. Reproduce with Go 1.27.3 targeting Linux arm64. Start with the pinned source and apply each patch to a separate copy. Feed the production Go files (excluding `_test.go`) to the rewriter as JSON with `from: "github.com/gobwas/glob"`, `to: "fusioncompare/<variant>"`, and `files: [{path, content}]`. Place the returned files under the corresponding variant directory. Prepare `original`, `cheap`, `seed`, `mixed` and `solo`; `cheap` is used only by the regression probe.

At the module root, use `module fusioncompare` with `go 1.27.0` and a `comparison.go` containing `package globtest`. Install the [regression fixture](fusion-glob-unicode-regression_test.go.txt) and one of the [forward](fusion-glob-forward_test.go.txt) or [reverse](fusion-glob-reverse_test.go.txt) fixtures. Run `CGO_ENABLED=0 go test -count=1 -v -run '^(TestFusionGlob|TestFusionGlobUnicodeRegression)$' .` once per timing fixture, in separate processes. Install only one timing fixture at a time.

The [primary manifest](fusion-glob-results.json) contains policy costs, outcomes and source hashes. The [follow-up manifest](fusion-glob-followup-results.json) and [256-row CSV](fusion-glob-followup-samples.csv) retain every timing, raw allocation counter, comparison and fixture hash. Raw native/provider receipts remain private; their hashes are included. Shared-host noise, short warm benchmarks, a single source task, no race-detector run and baseline behavior limitations constrain interpretation. This work does not establish general multi-model superiority or production readiness.

The [Unicode correctness follow-up](fusion-glob-unicode-repair.md) uses an independent oracle to distinguish inherited errors from regressions, then validates a targeted repair with constructor and concurrency checks.
