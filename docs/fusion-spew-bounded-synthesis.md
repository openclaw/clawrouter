# Bounded metadata synthesis on Spew

The synthesized candidate **fails the predeclared latency criterion** against both parent implementations. It passes behavior, allocation and cache-capacity checks. This is a development result on one exposed library and four profiles, not evidence of general model-fusion superiority or a production rollout.

The [previous matched study](fusion-spew-matched-latency.md) found the mixed continuation slower than solo Sol on the held-out profiles. This experiment asks a narrower question: can a cheap model combine solo's fast per-dump lookup with reusable metadata from the mixed implementation? One Luna call, costing **$0.008046**, starts from the qualified solo source and sees the mixed source as a read-only reference. No held-out timing values or held-out fixture source are added to the prompt. Those workloads were already used by this research campaign; “heldout” is the fixture label, not a fresh independent task claim.

## Candidate and correctness

The [exact patch](fusion-spew-bounded-synthesis.patch) applies directly to the same original [Go-spew v1.1.1 commit](https://github.com/davecgh/go-spew/tree/8991bc29aa16c548c550c7ff78260e27b9ab7c73). Relative to solo it adds a mutex-protected shared map of immutable struct field names, with a maximum of 256 types. Each dump retains its own fast lookup map. Once shared capacity is full, new types are still handled by the per-dump path.

The 256-entry limit is **not a byte-memory limit**. Large type metadata and per-dump maps are not byte-bounded. Entries have no eviction; workload history can affect which types receive reuse.

All original library tests/examples, public formatting checks, 1,536 configuration cases, 36 pointer/writer checks and full-profile checks passed. Public allocation counts were 12 and 14; held-out counts were 120 and 851, with matching original output hashes and no allocation regression versus solo. These are the qualification harness counts; the matched timing harness has a different common call path and reports its own allocation measurements.

A separate [capacity fixture](fusion-spew-cache-capacity_test.go.txt) generates 512 distinct struct types across eight goroutines, checks each field's output and input value, and checks the cache stays at or below 256 entries. It passed with exactly 256 entries retained. This is a concurrent behavior check, not a race-detector run or concurrent throughput benchmark.

## Matched latency

Three unchanged production variants—mixed, solo and synthesis—are compiled into separate packages in one test binary. Shared input types remain in the root package `spew`; every output must match both parents and the previously qualified original SHA-256. Six balanced rounds put every variant in every position twice per profile. A second process reverses within-round order. Each sample uses Go's 50 ms benchmark target and `GOMAXPROCS=1`, after warmup.

The criterion was recorded before synthesis: fusion must have median within-round latency ratio ≤0.95 against **each parent** on both held-out profiles, and ≤1.05 against each parent on both public profiles, independently in both processes. With six ratios, the median averages the two middle values. All 144 samples must be present in the expected order.

| Profile / size | Parent denominator | Run 1 fusion/parent | Run 2 fusion/parent | Required per run |
| --- | --- | ---: | ---: | ---: |
| public/4 | mixed | 1.013 | 1.009 | ≤ 1.05 |
| public/4 | solo | 0.976 | 0.939 | ≤ 1.05 |
| public/16 | mixed | 0.922 | 0.949 | ≤ 1.05 |
| public/16 | solo | 0.914 | 1.075 | ≤ 1.05 |
| heldout/8 | mixed | 1.066 | 0.923 | ≤ 0.95 |
| heldout/8 | solo | 1.066 | 0.946 | ≤ 0.95 |
| heldout/64 | mixed | 0.942 | 0.897 | ≤ 0.95 |
| heldout/64 | solo | 1.045 | 1.059 | ≤ 0.95 |

These thresholds describe this experiment; they are not confidence intervals. Shared-host effects remain possible. Warm-cache timing does not establish cold-start or saturated-cache performance. The capacity fixture deliberately exercises saturation for correctness, separately from timing.

## Reproduce and artifacts

Use Go 1.27.3 on Linux arm64. Create a module `fusioncompare` declaring Go 1.27.0. Prepare separate original-source copies with the [mixed patch](fusion-spew-mixed-continuation.patch), [solo patch](fusion-spew-solo-control.patch), and [synthesis patch](fusion-spew-bounded-synthesis.patch). Copy their seven production `spew/*.go` files into `mixed/`, `solo/`, and `fusion/`, retaining the [upstream license](fusion-spew-LICENSE.txt). The [JSON manifest](fusion-spew-bounded-results.json) records exact source hashes.

At the root add `comparison.go` containing `package spew`. Install only one of the [forward](fusion-spew-bounded-forward_test.go.txt) or [reverse](fusion-spew-bounded-reverse_test.go.txt) fixtures as `comparison_test.go`. Run `CGO_ENABLED=0 go test -count=1 -v -run '^TestFusionMatched$' .` once for each fixture in separate processes. For the capacity check, use the synthesis source in its original layout and install its fixture under `spew/`; run `CGO_ENABLED=0 go test -count=1 -v -run '^TestFusionMetadataCapacity$' ./spew`.

The [CSV](fusion-spew-bounded-samples.csv) contains every matched sample. JSON includes qualification, cache observations, source manifests and hashes of private raw result/protocol/audit receipts. This cycle used one model call and seven native qualification/measurement invocations; the native measurements incur no model API charges. The private raw prompts, completions and receipts are not published. No router default or deployed runtime is changed.
