# Verified refinement on Mapstructure

Cheap-only refinement transferred allocation improvements to a source absent from the recorded campaign inputs. All three Luna→Luna final selections passed the frozen suite and reduced both held-out allocation profiles by at least **30.5%**. Sol→Luna also met the original target in all three repetitions, but its second step never replaced the Sol result.

A source-review follow-up found a behavior change in one cheap candidate that the frozen tests missed. The separate compatibility probe passed **2/3** cheap-only finals and **3/3** Sol→Luna finals. The cheaper sequence therefore has a promising allocation result, not a demonstrated safe default policy.

A later [2,048-case configuration comparison](fusion-mapstructure-configuration-evaluation.md) retains that split: two cheap finals and all three strong-first finals match the baseline. The third cheap final differs in 72 metadata-disabled cases. This post-hoc evidence does not change the original trial scores.

A subsequent [six-call development trial with that verifier active](fusion-mapstructure-guarded-refinement.md) retained the unchanged baseline in all three chains. It caught configuration regressions during selection but produced no new allocation gain.

[Machine-readable results](fusion-mapstructure-results.json) retain the original trial scores, additional probe, per-sample costs and receipt hashes. Raw candidate sources and provider/native receipts remain private; this is not a standalone reproduction package.

## Source and verification

The workload starts from [Mapstructure v1.5.0](https://github.com/mitchellh/mapstructure/tree/ab69d8d93410fce4361f4912bb1ff88110a81311). This is an optimization task: the unchanged release is the behavior baseline. There is no claimed upstream bug-fix oracle. The already-cached module archive was checked against its byte hash, Go checksum record, and the release's Git tree for all selected Go/module files. Two metadata requests consumed 2,102 bytes; no archive, model or host was downloaded or allocated.

The input-exclusion screen covered 30,330 evidence files, 203 legacy cohorts and 4,212 opaque input bindings. It found no recorded source or identifier overlap. This is exclusion from recorded campaign inputs, not a claim about model pretraining.

All **101 original test/example entry points and 136 terminal test events** passed baseline qualification. Public and held-out allocation fixtures bring the full baseline to 103 entry points and 138 terminal events. Every passing candidate retained the original completion identities and statuses. Candidate production code was also compiled without test files, preventing fixture-only declarations from satisfying library compilation.

The [public fixture](fusion-mapstructure-public-test.go.txt) measures decoding slices with 4 and 16 flat rows. The [held-out fixture](fusion-mapstructure-heldout-test.go.txt) uses different tagged/nested shapes with 8 and 64 rows. Both build inputs outside measurement, use `testing.AllocsPerRun(20, ...)`, verify decoded values, check input preservation and record output SHA-256. The macOS/arm64 Go 1.27.3 host compiler builds Linux/arm64 binaries for the same pinned native image. These are allocation counts, not latency or allocated-byte measurements.

## Fixed comparison

Each sequence has three sampling repetitions on the same source. Every chain starts from the unchanged release. The [landed refinement helper](fusion-verified-refinement.md) retains the current artifact only after public verification and a non-worsening allocation vector with at least one strict improvement. Each chain has exactly two model calls, with an 8,192-token output limit and medium reasoning. The second call is Luna in both sequences. Sequence order is rotated between repetitions.

Prompts contain original production files, the public fixture and public feedback. Held-out fixture contents and results are excluded. All public selections and first-step snapshots were saved before held-out evaluation. First-step snapshots provide direct-model controls from the same calls; they are not additional independent samples.

The predeclared target was full correctness, identical measured output, and at least 10% fewer allocations on **each** held-out profile than the original release.

| Selection | Frozen target successes | Generation cost, three samples | Cache-neutral cost |
| --- | ---: | ---: | ---: |
| Luna first step | 2/3 | $0.008370 | $0.011886 |
| Luna→Luna final | 3/3 | $0.018533 | $0.022925 |
| Sol first step | 3/3 | $0.119964 | $0.194831 |
| Sol→Luna final | 3/3 | $0.133126 | $0.206263 |

Costs include unsuccessful and non-improving proposals. Direct rows reuse the first step of the corresponding two-call sequence; summing all table rows would double-count those calls. The 12 physical calls total **$0.151659**, below the $1.187004 conservative reservation. Cache-neutral costs reprice input tokens at the ordinary input rate. Local verification compute is outside these provider-charge figures.

## Held-out results and extra compatibility check

| Final artifact | 8-row allocations | 64-row allocations | Added compatibility probe |
| --- | ---: | ---: | --- |
| Original release | 307 | 2,323 | Pass |
| Luna→Luna, repetition 0 | 173 | 1,293 | Pass |
| Luna→Luna, repetition 1 | 213 | 1,613 | Pass |
| Luna→Luna, repetition 2 | 173 | 1,292 | Fail |
| Sol→Luna, each of three repetitions | 222 | 1,678 | Pass, all three |

The cheap-only sequence costs 86.1% less than Sol→Luna in this run and has lower held-out counts in each paired repetition. That cost comparison does not erase the extra compatibility failure. Both cheap finals that pass the added probe still improve on the strong sequence's measured allocation counts.

The [additional probe](fusion-mapstructure-compatibility-test.go.txt) checks map-to-struct decoding with `IgnoreUntaggedFields`. In v1.5.0 the measured baseline still populates an untagged field in this direction. One cheap optimization newly skips it. That may look consistent with the option's name, but it changes the frozen baseline contract. The probe was designed after source inspection, tested on the baseline and all six final artifacts, and reported separately. Original target scores remain unchanged.

One cheap candidate measured 437 allocations on the larger public case during selection and 440 in the full run. Both observations are retained in the JSON. Do not treat one allocation count as a portable invariant or infer a cause from this small context difference.

The trial used 19 native runs and 12 candidate production-only builds, plus one baseline production build. Three earlier native runs qualified the baseline. The compatibility probe added seven native runs and no model calls. All saved trial and probe receipts were audited without re-executing inference or native tests.

## Consequence

The allocation-feedback approach has transferred beyond the exposed YAML case, and it produced two cheap candidates that survive the added compatibility check. It also exposed a verifier gap. The next improvement should strengthen baseline-differential configuration tests before spending on more model samples. A green fixed suite alone did not establish full behavior preservation.

This remains one source with three repetitions, not evidence of broad reliability. Both models are from OpenAI, so it does not test cross-family collaboration. No race-detector, multi-platform or production qualification is claimed. Keep the workflow opt-in; the strong-first sequence added no second-step gain here, and the cheaper sequence still needs wider verification.
