# Two-repository Fusion maintenance batch

This development comparison moves beyond the single xstrings example to a batch of two independent feature requests. The candidate assigns one file to low-effort Luna and one to medium-effort Sol, then verifies the complete batch. The control asks medium-effort Sol to complete both requests. This is fixed mixed-model task decomposition, not weight merging or a trained coordinator.

## Tasks and verification

| Repository snapshot | Request | Original runnable tests | Contract group | Selected tests |
| --- | --- | ---: | ---: | ---: |
| humanize `40736da3e8ed16369b5e6f109548f243d43a7e34` | Add exact decimal byte parsing without changing the existing parser | 41 | 1 | 42 |
| JSON5 `26d9d39d556a377e79fbaa9f2ed2816f1572833d` | Add ordered-map rename and move-before operations while preserving metadata and order | 78 | 1 | 79 |

These are explicit feature contracts against cached source, not claims that the original releases contained those features. Both repositories were previously exposed in this research campaign. JSON5 retains the pre-existing `TestConformance` exclusion; it is not counted as passing. Public selection and later full grading each run 121 selected tests across two isolated repository executions. Full grading replaces the public contract group with a separate hidden contract group while retaining the original runnable suite.

Before inference, eight fresh native checks qualified the batch: both missing implementations failed compilation, both reference implementations passed public and full checks, and both deliberately incorrect implementations failed the public checks. File closures and test counts were verified. This establishes these fixed contracts, not unseen-source generalization.

## Comparison

The candidate assigns ordered-map operations to `openai/gpt-6-luna` at low effort and exact decimal parsing to `openai/gpt-6.1-sol` at medium effort. It may use one fresh whole-batch Sol fallback. The control uses medium-effort Sol with at most one repair using its own public feedback. Both routes receive the same requirements and original source, use line-range edits with explicit line-boundary preservation, and must pass the complete public batch before selection.

Two pairs run in opposite order. Every public verification executes fresh after an untimed reference warmup. All selections precede full grading. Identical full receipts may be reused only with exact source/test/toolchain bindings. Partial repository test execution is recorded separately; a compiler failure cannot earn a passing batch verdict. Every attempted model call is reserved and accounted for.

## Results

Both routes passed both complete batches, including the deferred full checks. The combined quality/cost/time gate failed.

| Route | Complete batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Mixed workers | 2/2 | $0.047058 | $0.062752 | 76.638 s |
| Single-model control | 2/2 | $0.044345 | $0.051105 | 64.114 s |

The mixed route was 6.12% more expensive by usage, 22.79% more expensive normalized, and 19.53% slower. Its first pair passed without fallback and was cheaper and faster than its paired control. The second pair needed a fresh whole-batch fallback and lost those advantages. All seven model calls and 20 fresh native executions were retained and reconciled; new usage-priced spend was $0.091403.

The second mixed draft's humanize output passed all 42 public tests. Its ordered-map edit admitted but began with an extra closing brace when inserting at a blank line after an already closed function. Compilation correctly rejected it; the batch could not pass on the successful sibling alone. The fresh fallback then passed complete verification. Line-boundary preservation did not introduce the extra brace.

Generation occupied 69.390 s of mixed route time versus 58.996 s for the control. Public verification occupied 7.234 s and 5.109 s respectively. The additional model call and verification are part of the measured cost of this policy, not excluded overhead. The run does not establish a broadly viable mixed-worker policy.

## Localized repair control-flow replay

A subsequent offline replay fed the failed second-pair draft through the opt-in localized-repair runner. The repair position used the already-recorded passing ordered-map response from the first pair; it was not a newly generated response to the diagnostic. The humanize sibling stayed byte-identical to its passing second-pair draft.

The runner requested only the failing worker, recomposed the batch and passed all 121 full tests. Three mock requests and six fresh native repository checks were observed, with zero new model calls. This qualifies the integration and sibling preservation, not a fresh repair success rate or cost/latency gain.

- Replay protocol SHA-256: `342ea45b09c4f8d042181d297178f159eb84abbbfb5aa9ebb65884b6e1d875f7`.
- Replay result SHA-256: `2a486099275a5dcb9ca9191ea79fc25c98d1a3a14984e4200d046de78c7a8169`.

## Fresh localized-repair comparison

The follow-up keeps the same sources, roles, efforts, initial prompts and single-model control. It enables one localized repair only when exactly one repository has a structured compiler location in the cheap worker's file and every sibling passed. Other failures still use the ordinary fresh fallback. Both initial and fallback request bodies are identical to the preceding comparison.

The prospective gate requires complete candidate correctness, no paired quality loss, lower aggregate usage-priced cost, normalized cost and route time, and at least one localized repair that produces a full-passing batch. A route that wins without exercising repair does not qualify the repair policy. All selections still precede full grading.

The localized-repair policy failed its primary gate because one candidate batch failed full grading despite passing the public checks.

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Mixed workers with localized repair | 1/2 | $0.023040 | $0.041140 | 71.287 s |
| Single-model control | 2/2 | $0.032658 | $0.051004 | 73.177 s |

Costs fell 29.45% by usage and 19.34% normalized, and measured route time fell 2.58%, but those improvements do not compensate for the quality loss. Seven fresh model calls and 20 fresh native executions reconciled to $0.055698. The first candidate used one localized repair, retained the humanize sibling and passed full grading. That repair call cost $0.000378 by the pinned usage estimate. The second candidate needed no public repair but failed the hidden ordered-map contract.

The rejected implementation handled backward and adjacent moves but put an earlier entry after a later destination when moving forward across more than one position. Existing public cases did not detect that semantic error. Full grading rejected it in both all-pairs and interleaved-operation groups. The error belongs to the generated ordered-map method; the humanize part passed. This is a public-verifier coverage gap to address separately, not a reason to rescore this run or accept the candidate.

The localized repair was exercised successfully once, but the broader quality gate and therefore the route gate both remain false. This run does not qualify the policy for default use.

- Localized-repair result SHA-256: `05b8450924b581bf5ec459601722dc4e8d08e6f6fe3ce2c79291264ea56de18d`.
- Localized-repair protocol SHA-256: `b1bd0f885ac30d2698a0e2ea54b755c66b116d580bcf46e2291e1d3d611d6de8`.

## Forward-move verifier follow-up

The public verifier now has a reusable [ordered-move contract](../scripts/fusion-ordered-move-contract.mjs). It checks all source/destination pairs in maps of zero through six entries, plus missing-key cases: 112 cases covering forward, backward, adjacent and self moves. An independent remove-then-find-destination model supplies the expected order. Each case also checks return status, map length, lookup consistency, values and both comment fields.

Seven fresh native checks qualified the new contract alongside the original runnable suite and existing public/full contract groups (80 top-level tests in each run). The reference, the previously passing mixed output, and the single-model control passed public and full qualification. The recorded false acceptance failed 20 new cases. The existing `TestConformance` exclusion remains explicit.

This contract was developed after observing the failure. It closes that demonstrated class of public-check gap but does not turn the failed comparison into a success, establish coverage of all operation sequences, or provide new unseen-source evidence. No new model calls or model-spend changes were involved.

- Verifier qualification protocol SHA-256: `55e50813449e443caefbf7b233e2679416d1f2d91353668e34bcf130ee4f73a4`.
- Verifier qualification result SHA-256: `1b3bebc30d9b443deb8e0818dbc57be4310b9052ebbc1027bc233f0cf7d0f8dd`.

## Fresh repair with stronger public tests

A new prospective comparison includes the 112-case ordered-move contract in both public and full grading. The batch now selects 122 top-level tests (humanize 42, ordered-map 80). It enables one localized repair after either a conclusive compiler rejection or a complete failed public test run. Only the initial cheap-worker failure can supply a hint, and all sibling repositories must pass. Test feedback contains output from failed public tests only. The two options share one repair attempt; full grading still happens after every route has selected its output.

The original prompt bodies, source snapshots, worker roles, efforts and single-model control remain unchanged. The public test roster and repair policy both changed, so differences from earlier runs cannot be attributed to either change alone. The preceding failed quality result remains unchanged.

Both routes passed both full batches. The candidate was cheaper in each pair, but slower in each pair. The predeclared combined quality/cost/time gate remains **false**.

| Route | Full batches | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Mixed workers with public-test/compiler repair | 2/2 | $0.021886 | $0.040351 | 74.017 s |
| Single-model control | 2/2 | $0.031068 | $0.049414 | 66.140 s |

Usage-priced cost fell 29.55% and normalized cost fell 18.34%; route time increased 11.91%. These are observed cost gains on the exposed batch, not a cost-and-speed win or evidence for default adoption.

| Pair | Candidate cost / time | Control cost / time | Candidate repair |
| --- | ---: | ---: | --- |
| 1 | $0.011858 / 39.323 s | $0.015749 / 32.249 s | Complete failed public tests |
| 2 | $0.010028 / 34.694 s | $0.015319 / 33.892 s | Compiler rejection |

The first candidate completed 122 public tests but failed 20 forward-move cases. Public feedback drove a fresh same-worker repair, costing $0.000502, that passed public and full grading. The second candidate had an extra closing brace at line 92 of its ordered-map file. Its compiler-localized repair cost $0.000385 and also passed both checks. Both repairs kept the successful humanize sibling unchanged; neither candidate used the whole-batch fallback. Each control passed on its initial call.

All eight model calls, 22 native repository executions and 11 aggregate verification stages were reconciled. Total new usage-priced spend was $0.052954. Generation occupied 62.355 s of candidate route time versus 58.143 s for the control; public verification occupied 11.630 s versus 7.979 s. Reverification is part of the measured policy cost. These two successes demonstrate useful localized repairs, while the small exposed workload and slower route limit the conclusion.

Before the fresh run, a zero-model replay verified the new test-failure path: a recorded bad draft failed the stronger public suite, a recorded replacement preserved its sibling, and public/full grading passed all 122 tests. Three mock requests and six native executions established control flow only; they are not included as fresh repair successes.

- Fresh comparison protocol SHA-256: `8781eb91fe512339a54b362f485a3a36a84d571ef5fd7628cc78d6872bdd5af4`.
- Fresh comparison result SHA-256: `0f3d4e27fef4a3a08b292851f6f3cd1d60406b9b873d50f4b520b3ff7e59bf11`.
- Strengthened batch input SHA-256: `250550612c9e2a795be7dd7de765dd22f2dbd9fd5f1042d557d0375951c83a4e`.
- Test-repair replay result SHA-256: `d4108ad99aab02cba7b4ea4d9250c8c2c3baca735c088716391094168bfdd842`.
- Evaluated runner commit: `17a1a626e734edceb74c70272805dcf456c3cf74`, subsequently published in [the localized public-test repair change](https://github.com/openclaw/clawrouter/pull/1815).

## Reproducibility and limits

- Qualification result SHA-256: `9c51d0bc16d598b614a3adb159a34505ed6dc026ab0a0ca2047d2489d96842a1`.
- Prepared batch input SHA-256: `5f5b3b0266b6735b2ea59f818190ff5c860784c5fa74b6258c2ddbce2c398396`.
- Comparison result SHA-256: `f2eab13b13f7a450bac73ab61fcd4418516b00d10444f0f720b6202caaf4cdd7`.
- Comparison protocol SHA-256: `0576bad3c19a9e71f4362d1bda07a29504eb5229974c66014dde15490442bbcf`.

The run uses native API adapters around the published caller-side runner, not a deployed ClawRouter gateway. Route timing includes provider calls, credential/process setup and public verification; it excludes the untimed warmup and deferred full grading. Costs are usage-priced estimates, with normalized costs reported separately to expose cache effects. Raw receipts remain private. No production route or default changes follow from this small exposed-code batch alone.

A [three-repository follow-up](fusion-three-repository-smoke.md) adds semver, records the native-verifier failure, and compares workers with only their own repository context.
