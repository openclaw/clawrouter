# Whole-panel review after the verifier fixes

The [single-source comparison](fusion-repr-complete-feedback.md) found a local cross-review improvement. This follow-up generates fresh drafts and reviews on all three fixed challengers: Kong, repr and TOML. It includes the earlier sources that did not improve; no task is selected using a new outcome.

The original source context and existing tests are preserved. Only repr adds the separately qualified typed-nil and core custom-zero contracts. Both its model-visible test excerpts and executable test-name lists include those additions. The panel binder rejects omitted original tests even when their source files remain present.

## Fixed comparison

Each source uses five physical calls: a fresh Luna draft, an independent Sol draft, Sol review of Luna, Luna self-review and Sol self-review. All calls use medium reasoning effort and the same output cap. Draft order alternates and review order rotates. A missing artifact receives one labelled admission retry in its review slot. A failed review cannot discard a public-passing draft, but remains recorded and charged.

The five reported outcomes share the two drafts, so their attributed costs overlap. Physical spending counts each call once. All fifteen selections are saved before any full grading. Identical final artifacts can explicitly reuse full-test receipts.

## Unchanged smoke target

A lead requires an actual cross-review rescue beyond the cheap draft, a full-pass win against cheap self-review and direct strong, no per-source loss against strong self-review, and aggregate charged and normalized costs no higher than strong self-review. Latency is reported separately. Passing this target would justify two more complete-panel repetitions, not a default deployment.

These are exposed development sources. The result is not a fresh holdout or a population success estimate. Original provider responses and native receipts remain private; public patches and hash bindings support consistency checks, not independent authentication of execution.


## Result

The unchanged smoke target failed. Cross-review passed 2/3, matching direct strong but below strong self-review's 3/3. It recorded no actual review rescue beyond a failing cheap draft: its Kong success was an admission retry, and TOML's cheap draft already passed. Its repr review failed the existing shared-reference test.

| Policy | Full passes | Charged estimate | Normalized estimate | Sum of attributed time |
| --- | ---: | ---: | ---: | ---: |
| Cheap only | 1/3 | $0.006806 | $0.010408 | 98.5 s |
| Direct strong | 2/3 | $0.049808 | $0.151442 | 114.6 s |
| Cross-review | 2/3 | $0.060294 | $0.164614 | 197.9 s |
| Cheap self-review | 1/3 | $0.012055 | $0.020426 | 183.3 s |
| Strong self-review | 3/3 | $0.111856 | $0.313554 | 244.2 s |

| Source | Cheap only | Direct strong | Cross-review | Cheap self-review | Strong self-review |
| --- | --- | --- | --- | --- | --- |
| Kong | No artifact | Pass | Pass (admission retry) | Fail (admission retry) | Pass |
| repr | Fail | Pass | Fail | Fail | Pass |
| TOML | Pass | Fail | Pass | Pass | Pass |

All nine public-passing selected outcomes also passed full grading. That supports the verifier changes on these examples, not a general guarantee. The local repr cross-review result from the preceding experiment did not reproduce here. Cross-review was cheaper than strong self-review, but solved fewer tasks and was more expensive than direct strong on both cost bases.

The run made 15 new model calls and 29 native checks. Physical estimated spending was $0.177399, leaving $48.344865. Fourteen admitted patches reapplied byte-identically. Private replay verified every generation, native receipt and controller selection without new execution. The [complete result](../test/fixtures/fusion/challenger-complete-results.json) retains all attempts and explicitly reused receipts.

## Post-hoc routing candidate

A [separate deterministic replay](../test/fixtures/fusion/challenger-complete-cascade-replay.json) uses the existing public verifier to select the cheap draft when it passes, otherwise the independent strong draft. It selects strong for Kong and repr, and cheap for TOML. All three selected outputs pass full grading.

This replay attributes $0.045264 charged and $0.118328 normalized cost, versus direct strong's $0.049808 and $0.151442. Its summed component time is 183.4 seconds versus 114.6 seconds for direct strong; this is not a measured live-route latency. It improves correctness and cost on these saved draws by retaining the cheap TOML answer that the strong draft missed.

This is post-hoc policy selection, not a new prospective result or evidence of collaborative repair. No model or native calls were made for the replay. It motivates a separately frozen live cascade comparison across the whole panel, with matched strong controls and explicit latency measurement. It does not rescue the failed cross-review smoke target.

The [prospective live-cascade comparison](fusion-prospective-cascade.md) evaluates the routing candidate with fresh responses and actual route timing.
