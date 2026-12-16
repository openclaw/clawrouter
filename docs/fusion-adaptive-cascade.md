# Adaptive repair after a failed fallback

The [single-fallback live cascade](fusion-prospective-cascade.md) saved money but failed repr's shared-reference test. Independent strong self-review repaired that class of failure. This experiment adds one bounded strong repair only when a fresh strong fallback fails public verification.

The actual cascade is: one cheap draft; a fresh strong fallback after public failure; one strong repair after another public failure. A missing fallback artifact uses an explicitly labelled admission retry. It cannot satisfy the semantic artifact-repair rescue gate. Independent controls still use a fresh strong draft and one strong self-review, retaining a public-passing prefix when the review fails.

Kong, repr and TOML use the same frozen tasks, complete public verifiers, original contexts and model settings as the previous run. Cascade/control order alternates. At most fifteen new calls and thirty native checks are allowed. All twelve selected outcomes are fixed before full grading. No task or hidden outcome changes the schedule.

## Caller configuration

The experiment uses the existing caller-side workflow API with bounded attempts:

```js
await runVerifiedWorkflow({
  models: { draft: cheapModel, repair: strongModel },
  strategy: 'cascade',
  maxAttempts: 3,
  fallbackAttempts: 2,
  fallbackMode: 'fresh',
  invoke,
  verify,
});
```

The caller supplies model invocation, budget reservations and isolated public verification. The gateway does not execute repository tests automatically. `strong-fallback-repair` receives the failed fallback artifact and its verification feedback; all edits must still target the declared original source.

## Separate quality-matched gate

This gate does not revise the previous failed experiment. Cascade and strong self-review must both pass all three full suites. The cascade must exercise a real fallback rescue and a successful repair of a valid, failing fallback artifact. Aggregate charged and normalized cost must each be at most 80% of strong self-review, and aggregate elapsed time must be no higher. Every per-source ratio and slowdown is reported.

A passing result only justifies two more complete-panel repetitions. These exposed tasks cannot establish a production default or generalization to unseen tasks. Public fixtures bind private receipts and support consistency checks; they do not independently authenticate native or provider execution.


## Result

The repairs restored full correctness on all three sources, matching strong self-review. The predeclared efficiency gate failed: charged cost fell only 8.7%, normalized cost fell 17.8%, and total elapsed time increased 50.9% relative to strong self-review. The target required at least 20% savings on both cost bases and no aggregate slowdown.

| Policy | Full passes | Charged estimate | Normalized estimate | Attributed time |
| --- | ---: | ---: | ---: | ---: |
| Cheap only | 0/3 | $0.005796 | $0.010611 | 95.7 s |
| Adaptive cascade | 3/3 | $0.082712 | $0.240587 | 274.6 s |
| Direct strong | 2/3 | $0.039198 | $0.140832 | 84.2 s |
| Strong self-review | 3/3 | $0.090571 | $0.292598 | 182.0 s |

All three cascades used a strong fallback. repr and TOML then required a genuine repair of a valid failing artifact; both passed full grading. No admission retry was counted as an artifact repair. The mechanism works on these cases, but the sequential stages are too slow for the stated efficiency target.

| Source | Adaptive full outcome | Adaptive/direct time | Adaptive/self-review time |
| --- | --- | ---: | ---: |
| Kong | Pass | 2.43× | 1.08× |
| repr | Pass | 3.26× | 1.54× |
| TOML | Pass | 4.63× | 2.19× |

The run used 14 new model calls and 28 native checks. Physical estimated model spend was $0.173283, leaving $48.026503. The [complete result](../test/fixtures/fusion/adaptive-cascade-results.json) retains every attempt and selected outcome. Private replay checked all 14 generation receipts, 28 native receipts and controller decisions without new execution; every admitted patch was reapplied byte-identically.

This is a correctness recovery on an exposed panel, not an efficiency qualification or production recommendation. Further work must reduce unnecessary serial stages or establish useful model complementarity; repeating this same failed gate would not answer that question.
