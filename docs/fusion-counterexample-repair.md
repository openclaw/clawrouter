# Repairing a rejected optimization

All four cheap-model repair calls recovered a valid allocation improvement from one rejected Mapstructure optimization. Both feedback variants passed the original tests, all **2,048 configuration cases**, and the original allocation holdout. The repaired artifacts used **173/1,293 allocations** on the two holdout profiles, versus **307/2,323** for the unchanged release: reductions of **43.6% and 44.3%**.

A later [two-step pilot on a different panicking proposal](fusion-panic-repair.md) added a shared-input-key regression check and reached a smaller qualified allocation gain. It extends defect coverage within this library, not source diversity.

This is a small development result on one previously exposed seed. It does not establish broad repair reliability or a benefit from richer feedback. The hash-only and semantic-feedback arms both succeeded **2/2** times and had identical holdout allocation counts.

[Machine-readable results](fusion-counterexample-repair-results.json) include selection-time and final metrics, costs, artifact hashes and receipt hashes. Candidate source, requests and raw execution receipts remain private; this is not a standalone reproduction package.

## Fixed comparison

The [previous guarded trial](fusion-mapstructure-guarded-refinement.md) produced a candidate that passed the original tests and reduced public allocations from 139/535 to 115/437, but changed 72 configuration cases. It was rejected and never replaced the baseline. That frozen proposal is the common input for this comparison.

Two repetitions each contain one hash-only repair call and one semantic-feedback repair call, with order reversed in the second repetition. All calls use Luna, medium reasoning and an 8,192-token output limit. Source, public fixtures, model settings and instructions are identical between arms. Only the semantic arm adds one authenticated expected/observed counterexample.

The [counterexample](fusion-counterexample-feedback.md) exposes a concrete difference: the baseline writes `Name="new"`, `Enabled=true` and `Tags=["a","b"]`, while the rejected proposal retains `"old"`, `false` and `["old"]`. Three earlier native runs checked that these witness snapshots match their recorded full-suite hashes. Those runs made no inference calls.

Every repaired proposal must compile independently of tests, preserve the complete original test outcomes and public measured outputs, match all 2,048 configuration snapshots, and improve public allocations without worsening either profile. The unchanged release remains the fallback. All four selections were saved before evaluating the original allocation holdout.

## Results and costs

| Feedback | Calls meeting final target | New generation cost | Cache-neutral cost | Holdout allocations |
| --- | ---: | ---: | ---: | --- |
| Hash-only | 2/2 | $0.004237 | $0.005994 | 173 / 1,293 |
| Semantic counterexample | 2/2 | $0.004705 | $0.006477 | 173 / 1,293 |

The four physical calls cost **$0.008942**, below the $0.061592 conservative reservation. They produced two distinct artifacts; three calls produced the same source. Reusing verification for identical artifacts required four public/configuration native runs, two final native runs and two production-only builds. Response and client request IDs are unique, and all usage settled.

The earlier six-call seed search cost $0.021906. Counting it once with these four repairs gives **$0.030848**. The repair-only cost is not an end-to-end search cost. Cache-neutral figures reprice input tokens at the ordinary rate, and local verification compute is outside provider-charge figures.

Selection-time public counts were 116/440 for three calls and 116/439 for one. Final public counts were 113/438 and 114/438 for the two distinct artifacts. Both observations are retained; the small context-dependent count changes do not affect the holdout target or establish a portable per-call allocation invariant.

## What this supports

Keeping a promising rejected proposal available for repair can recover its optimization while retaining a verified fallback. The newly available `includePreviousAttempt` option in [verified refinement](fusion-verified-refinement.md) supports that adapter pattern. The paid comparison supplied the frozen proposal explicitly; a separate zero-call replay checked that the new option carries the rejected source into the repair step and selects the qualified result. The new API itself was not used to generate these four samples.

Richer feedback did not outperform hashes here. One known defect, two repetitions per arm and two distinct repaired artifacts cannot establish population reliability. There is no cross-provider, latency, race-detector, multi-platform or production qualification. The next useful test is the same bounded repair policy on different failures and sources, rather than more samples of this seed.
