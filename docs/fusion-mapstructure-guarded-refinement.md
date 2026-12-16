# Refinement with configuration checks active

A six-call development trial put the stronger configuration verifier into candidate selection. **None of the three Luna→Luna chains improved on the unchanged baseline.** All three retained it. The run cost **$0.021906** and rejected two proposals for configuration changes before they could be accepted as optimizations.

A later [matched repair comparison](fusion-counterexample-repair.md) recovered valid allocation gains from one of those rejected proposals in all four calls. Both feedback variants succeeded; the original trial scores remain unchanged.

This follows the [initial allocation trial](fusion-mapstructure-evaluation.md) and its [configuration follow-up](fusion-mapstructure-configuration-evaluation.md). It uses the same previously exposed Mapstructure v1.5.0 source. The verifier was frozen before these six new calls, but this is development evidence, not a fresh-source transfer test. [Machine-readable results](fusion-mapstructure-guarded-results.json) include costs, step outcomes and receipt hashes. Raw candidates and execution receipts remain private.

## Fixed protocol

Three independent chains start from the unchanged library, with two Luna calls each and medium reasoning. Each call may produce at most 8,192 output tokens. The configuration fixture is available in the prompt; the original allocation holdout is excluded. First-step snapshots provide direct controls from the same calls.

Before a candidate can improve the selected artifact, it must pass:

1. Production-only compilation without fixture declarations.
2. The complete original test suite and public allocation fixture, with original completion identities and measured output preserved.
3. All 2,048 baseline configuration snapshots, including metadata enabled and disabled.
4. A non-worsening public allocation vector with at least one strict improvement.

The [verified refinement helper](fusion-verified-refinement.md) preserves the current passing artifact on rejection. The [baseline comparator](fusion-baseline-equivalence.md) compares against the unchanged library, preventing successive accepted changes from drifting away from that contract. Recorded baseline executions were reused and audited; no duplicate baseline compilation or native run was needed.

All selections were saved before evaluation against the original allocation holdout. Because every chain retained the baseline, that evaluation reused its already-qualified receipt and required no new native execution.

## Outcomes

| Chain | First proposal | Second proposal | Selected public allocations | Cost |
| --- | --- | --- | --- | ---: |
| 0 | Test panic | Correct but worse allocations: 168 / 647 | 139 / 535, unchanged baseline | $0.009727 |
| 1 | 72 configuration differences | Correct but worse allocations: 158 / 616 | 139 / 535, unchanged baseline | $0.006225 |
| 2 | Unusable edit anchors | 36 configuration differences | 139 / 535, unchanged baseline | $0.005954 |

The configuration failures include the same `IgnoreUntaggedFields` behavior change identified earlier. The verifier caught them during selection. One other proposal used a non-unique source anchor, so its entire edit batch was rejected. The two correct proposals consumed more allocations and were not accepted.

The six physical calls have unique response and client request IDs and settled usage. The conservative aggregate reservation was $0.206286, below the $1 stage ceiling. The run used nine new native executions and five candidate production builds. Audit replay made no new inference or native calls.

## Consequence

The stronger gate demonstrably rejects behavior regressions while preserving a working baseline. It did not produce an optimization in this trial. That limits the case for cheap autonomous refinement: earlier measured gains in two candidates are real within their tested scope, but reliable generation under the expanded gate is unproved.

Failure feedback is a useful next target. Hash differences identify affected cases but do not explain the expected and observed behavior to the worker. A future experiment can test bounded semantic counterexamples against this feedback format, with a new frozen comparison. More unchanged sampling is not yet justified. Keep the workflow opt-in; no production policy change follows from these results.
