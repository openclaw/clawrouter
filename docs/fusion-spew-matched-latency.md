# Matched warm latency on the Spew variants

The mixed chain **fails the predeclared latency criterion in both runs**. It is slower than solo Sol on both held-out profiles in both processes. The cheap chain retains a useful latency improvement over the original on these workloads, but the experiment does not justify a default switch to mixed-model escalation.

This follows the [continuation and solo-control study](fusion-spew-marginal.md). It uses the same already-qualified source artifacts and makes no new model calls. It tests their implementations, not a fresh estimate of model-generation performance.

## Measurement design

Five copies of the production source are compiled into separate local packages in one test binary: original release, first Luna seed, Luna→Luna, Luna→Sol, and solo Sol. The input types live in the shared root package `spew`, preserving the original printed type names. Every variant receives the same input object and formatting options; its output must match the original, and the original SHA-256 must match the earlier qualified fixture.

There are four workload profiles. Each execution has five rounds per profile, with five variants in each round. Rotation puts each variant in every position once. The second independent process reverses the within-round order. Each variant is warmed before measurement, and each `testing.Benchmark` sample targets 50 ms with `GOMAXPROCS=1`. Input construction, JSON mutation checks and output comparisons stay outside the timed loops.

The criterion was frozen before the first measurement: in **both** processes, mixed/solo median within-round latency ratios must be at most **0.95** on both held-out profiles and at most **1.05** on both public profiles. This is an operational threshold for this fixture, not a confidence interval or a claim about all coding tasks.

| Profile / size | Run 1 mixed/solo paired ratio | Run 2 ratio | Required in each run |
| --- | ---: | ---: | ---: |
| public / 4 | 0.781 | 0.916 | ≤ 1.05 |
| public / 16 | 1.103 | 0.968 | ≤ 1.05 |
| heldout / 8 | 1.028 | 1.137 | ≤ 0.95 |
| heldout / 64 | 1.036 | 1.054 | ≤ 0.95 |

Lower ratios favor mixed. The primary criterion fails; the public/16 condition also fails in run 1. For context, these are the observed held-out medians in nanoseconds per operation:

| Variant | Run 1 / 8 | Run 1 / 64 | Run 2 / 8 | Run 2 / 64 |
| --- | ---: | ---: | ---: | ---: |
| original | 33,055 | 236,277 | 34,069 | 242,244 |
| seed | 26,962 | 226,950 | 28,584 | 192,736 |
| cheap | 25,066 | 168,219 | 25,823 | 172,606 |
| mixed | 23,685 | 173,520 | 24,695 | 168,755 |
| solo | 22,922 | 167,533 | 23,624 | 148,455 |

The cheap/original comparison is descriptive, not the predeclared primary test. On the larger workload, the cheap/original median within-round ratios are 0.748 and 0.721: about 25% and 28% lower, respectively. Its generation cost remains the earlier **$0.012295**; this timing experiment incurred no new model cost.

The common function-value call path, Go 1.27.0 module language declaration, shorter benchmark target and single-thread setting differ from the earlier timing study. Compare variants within this study; do not interpret differences between the two studies as speedups. Shared-host noise, thermal state and runtime effects remain possible. Five rounds and two processes do not establish a population-wide latency distribution.

## Checks and retained evidence

Both repaired executions passed, with **100 complete samples each**, matching the exact expected order and original output hashes. The JSON contains source/fixture hashes, per-process summaries and the primary decision; the CSV contains all 200 samples. Six focused unit/parser/receipt/compactor checks and independent source review preceded execution.

The initial attempt exposed two harness issues: an absent empty fixture list was compared with `[]`, and one large test exceeded the recorder's 8 KB per-test output tail. The initial native test passed, but only 32 of its 100 metric rows survived. That partial receipt remains separate and is excluded from these results. The repaired fixture uses one subtest per profile/round, retaining all five sample rows within each limit; its regression test runs through the actual event compactor. No output cap was raised and no missing measurements were inferred.

## Reproduce

Use Go 1.27.3 on Linux arm64 for the recorded environment. Start each variant from [Go-spew v1.1.1 at the pinned commit](https://github.com/davecgh/go-spew/tree/8991bc29aa16c548c550c7ff78260e27b9ab7c73). Apply these patches directly to separate copies of that original source:

| Directory | Patch |
| --- | --- |
| `original` | none |
| `seed` | [qualified seed](fusion-spew-qualified.patch) |
| `cheap` | [Luna continuation](fusion-spew-luna-continuation.patch) |
| `mixed` | [mixed continuation](fusion-spew-mixed-continuation.patch) |
| `solo` | [solo control](fusion-spew-solo-control.patch) |

Create a new module named `fusioncompare`, declaring Go 1.27.0. Copy `bypass.go`, `common.go`, `config.go`, `doc.go`, `dump.go`, `format.go` and `spew.go` from each prepared copy's `spew/` directory into the corresponding directory above. The [source manifest](fusion-spew-matched-results.json) gives their expected content hashes. Keep the [upstream ISC license](fusion-spew-LICENSE.txt).

At the module root, add `matched.go` containing `package spew`. Copy the [forward fixture](fusion-spew-matched-forward_test.go.txt) to `matched_test.go`, then run `CGO_ENABLED=0 go test -count=1 -v -run '^TestFusionMatched$' .`. Replace it with the [reverse fixture](fusion-spew-matched-reverse_test.go.txt) and run the same command in a fresh process. Install only one fixture at a time; both define the same declarations.

The `FUSION_MATCHED` rows expose all sample identities, timing, allocation counts and output hashes. Check the complete ordered census and all original output hashes before interpreting performance. The [recorded CSV](fusion-spew-matched-samples.csv) contains every retained sample. Raw native receipts remain private; their hashes are included in the JSON.

No cold-start, race-detector, concurrent-load or production-rollout claim is made. The mixed implementation still retains its global type metadata cache; the solo implementation's cache ends with each dump.

The [bounded metadata synthesis follow-up](fusion-spew-bounded-synthesis.md) combines the parent strategies, checks concurrent cache capacity, and compares the resulting candidate against both parents. It fails the predeclared latency threshold despite passing behavior and allocation checks.
