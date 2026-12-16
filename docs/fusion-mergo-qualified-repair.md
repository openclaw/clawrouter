# Mergo repair: allocation gains survive the expanded checks

The repaired candidate reduces warm public allocations from **30/114 to 10/34** and held-out allocations from **130/1,026 to 58/450**. It passes all 88 original tests, 1,024 configuration cases, 528 alias cases, six compatibility probes and 14 additional visited-storage cases. These are bounded checks on one library, not a proof of equivalence or a production rollout.

The previous [apparent gain](fusion-mergo-expanded-checks.md) failed broader behavior checks. This repair keeps the original address/type visitation semantics and changes their storage instead. An inline set holds up to 32 visits; larger traversals use a hash set. Callers supplying the legacy visit table retain that path. It also caches immutable type mergeability metadata and uses map iterators.

The [exact source patch](fusion-mergo-qualified.patch) applies to [Mergo v1.0.2](https://github.com/imdario/mergo/tree/7b33b2b01026fbbbbfcfbb1ee2c9c0a5e0c9a9f7). Its [BSD license](fusion-mergo-LICENSE.txt) is included. Applying the published patch to the verified baseline reproduced the measured candidate byte-for-byte. This patch is a research artifact; neither Clawrouter routing defaults nor an upstream Mergo release changed.

## What the model chain contributed

The first Sol call received the previously rejected candidate, the original production sources as read-only reference, and the expanded behavioral tests. It produced the selected repair. The subsequent Luna call passed the checks but did not improve the allocation objective, so the verifier retained Sol's artifact.

The two calls cost **$0.092794**: $0.089134 for Sol and $0.003660 for Luna. All 16 Mergo calls across the initial search and repair stages total **$0.182093**, counting each physical request once. The last Luna step added no measured benefit; this result does not establish that the mixed chain beats Sol alone.

The 528 alias cases and six compatibility probes were now visible to the workers and required before acceptance. The two nested allocation profiles remained outside the prompts. After selection, 14 additional cases checked the new storage implementation around its capacity boundary: 1, 30, 31, 32, 33, 64 and 128 scalar fields, with aliases and transformer callbacks. Baseline and candidate passed all of them.

## Warm performance

| Workload / batch | Baseline median ns/op | Candidate median ns/op | Time reduction | Baseline B/op | Candidate B/op |
| --- | ---: | ---: | ---: | ---: | ---: |
| public / 4 | 1,817 | 1,020 | 43.9% | 1,240 | 600 |
| public / 16 | 8,180 | 3,990 | 51.2% | 5,016 | 2,456 |
| heldout / 8 | 8,240 | 5,420 | 34.2% | 6,168 | 3,928 |
| heldout / 64 | 72,293 | 42,640 | 41.0% | 48,921 | 31,000 |

These are three samples per workload and artifact using `testing.Benchmark`, after an initial correctness call warms the type metadata. The source and output are checked outside each timed loop. Destination allocation and Merge calls remain inside it. The pinned environment is Go 1.27.3, Linux arm64, using the same native image for both artifacts.

This is descriptive evidence from one shared host. It does not measure cold-start cache population, statistically establish a latency distribution, or bound memory growth from many dynamically generated types. The type metadata cache retains entries; deployments using many distinct runtime types need separate capacity testing.

## Evidence and reproduction

[Machine-readable results](fusion-mergo-qualified-results.json) include the original allocation objective, complete timing samples, selected artifact hash and receipt hashes. The trial used 11 native checks and two production builds; storage and timing validation added two native runs each. Existing baseline receipts were reused where their complete inputs matched. A parser-order error after the first timing execution was corrected by reusing that baseline receipt and running only the remaining candidate.

In an existing checkout at the source commit, apply the patch and copy the public, held-out, configuration, compatibility, alias, post-repair and overflow fixtures into uniquely named `_test.go` files. Run `go test ./...`. For timing, replace the public and held-out allocation fixtures with [the public timing fixture](fusion_timing_public_test.go.txt) and [the held-out timing fixture](fusion_timing_heldout_test.go.txt); their test/helper names intentionally match the allocation versions, so do not install both versions together. Then run `go test -v -run 'TestFusionMerge(Public|Heldout)$'`.

Raw model responses and full native execution receipts remain private. The published source patch and fixtures enable independent execution, while the hashes identify the recorded artifacts. No race-detector, cross-platform or production-readiness claim is made.
