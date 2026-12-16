# Repairing a consumed-key panic

A two-call Luna repair/refinement chain recovered a different rejected Mapstructure proposal. The first call fixed correctness but missed the allocation target. The second improved it enough to reach **11.4% and 11.1% fewer held-out allocations** than the unchanged release. Both selected artifacts passed the expanded tests and all **2,048 configuration comparisons**.

The calls cost **$0.008690**. This is one development chain on a previously exposed source, not a reliability estimate or a cross-provider fusion result. [Machine-readable results](fusion-panic-repair-results.json) retain both steps, costs, fixture and receipt hashes. Raw candidate source and native/provider receipts remain private.

## A different failure and a stronger check

The seed came from the [guarded refinement trial](fusion-mapstructure-guarded-refinement.md). It replaced unused-key tracking with invalidated entries in the map-key slice. A later case-insensitive lookup tried to read one of those entries and panicked. This differs from the ignored-field behavior repaired in the [previous study](fusion-counterexample-repair.md).

Simply skipping invalid entries would hide another behavior change: two output fields may legitimately match the same input key. The new [shared-key fixture](fusion-shared-key-test.go.txt) requires both fields to receive the input value with exact and mixed-case keys. The unchanged baseline passes. A deliberately naive invalid-entry guard fails the mixed-case case, leaving the second field empty.

This fixture was written after inspecting the seed, then qualified and frozen before the new model calls. Two baseline runs qualified the public and full suites; one negative-control run demonstrated the inadequate fix. The expanded public suite has 103 top-level entries and 140 terminal test events; the full suite has 104 and 141. Original test completion identities and measured output hashes were preserved. Baseline allocations remained unchanged.

## Fixed workflow

The first worker receives the frozen panicking proposal, a structured panic diagnostic, the new shared-key requirement and public fixtures. It must return edits against that proposal. Production-only compilation, original/public tests, output identity and all 2,048 configuration snapshots run before selection.

The second worker uses the landed `includePreviousAttempt` option in [verified refinement](fusion-verified-refinement.md). Because the first repair was accepted, the second call receives that verified artifact. Recorded source hashes confirm that the second call used the first repair rather than restarting from the original seed. Rejected proposals would remain separate from the verified baseline; that branch was not exercised in this run.

Both workers use Luna with medium reasoning and an 8,192-token output limit. The two-call plan and $0.068849 conservative bound were frozen in advance, within a $1 stage ceiling. All public selections were saved before final evaluation against the original allocation holdout.

| Selected artifact | Public allocations, 4 / 16 rows | Held-out allocations, 8 / 64 rows | Final target |
| --- | ---: | ---: | --- |
| Unchanged release | 139 / 535 | 307 / 2,323 | Baseline |
| First repair | 127 / 487 | 281 / 2,129 | Misses 10% on both profiles |
| Second-step refinement | 123 / 471 | 272 / 2,064 | Passes both profiles |

The first call cost $0.004945 and the second $0.003745. The final total includes the first call; do not sum a first-step total and a final total as independent costs. Repricing all input at the ordinary rate gives $0.007454; this can be lower than the charged amount when cache-write input carries a premium. Local verification compute is outside these provider-charge figures.

The earlier seed search cost $0.021906. Counting that search once with this chain gives $0.030596. The new repair cost alone is not an end-to-end search cost.

The pilot used six new native runs and two production-only builds, in addition to the three qualification runs. The two provider calls have distinct response and client request IDs, settled usage, and audited request/source bindings. Offline audit added no inference or native runs.

## Consequence

Cheap repair followed by refinement has now produced a qualified gain for two different failure types within Mapstructure. The new shared-key check also shows why a fix that merely removes a panic is insufficient.

The scope remains narrow: one chain here, one library across both studies, public correctness checks tailored to observed failures, and no independent replication, latency, race-detector, multi-platform or production qualification. The next useful step is different sources and defects, not more samples of these two seeds. Keep the workflow opt-in.
