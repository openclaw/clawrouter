# Joint initial draft: three paired draws

Both workflows passed all three draws on one previously studied gRPC task.
The joint workflow cost $0.003328 in total versus
$0.006193 for scoped workers: 46.3% less.
Joint was cheaper in two pairs and more expensive in one. This is a repeatability
check on one task, not a general routing result.

| Pair | Joint calls | Joint cost | Scoped calls | Scoped cost |
| --- | ---: | ---: | ---: | ---: |
| 1 | 1 | $0.000658 | 3 | $0.002461 |
| 2 | 2 | $0.001833 | 2 | $0.001457 |
| 3 | 1 | $0.000837 | 2 | $0.002275 |

Every accepted candidate passed 25 original, 6 public and 26 held-out assertions.
All six candidates were sealed before held-out grading. The runner reused cached
native results only for byte-identical candidates in the same verification phase.
All 13 native runs were retired after source and receipt checks.

## What was compared

Both arms used `openai/gpt-6-luna`, medium reasoning, the same complete public
task/context, anchored edits, a 4,096-token output ceiling and the same verifier.
`initialStrategy: 'joint'` requested all editable files in one initial call.
The default `scoped` strategy requested one file per worker. Both retained the
ordinary fresh joint fallback after rejection or failed verification. Every call,
including rejected outputs and fallbacks, is included above. No reviewer was used.

Execution order was joint/scoped, scoped/joint, joint/scoped. The batch stopped
after the three declared pairs; no reroll selected a nicer result. It made
11 calls for $0.009521, within its $0.60 ceiling.

Fully cache-neutral totals were $0.009350 for joint and
$0.016227 for scoped (42.4% less for joint).
These are gateway client estimates from recorded token usage, not provider invoices.
Local verification compute is not priced. No latency advantage is claimed because
native cache hits differed between the workflows.

## Scope and reproduction

The task follows [gRPC issue 3348](https://github.com/grpc/grpc-go/issues/3348) at
`b88d2d74656f2b9833cc78c088ebf899d2189230`. Both `grpclb.go` and
`grpclb_remote_balancer.go` were editable, but a valid repair can change only one.
This tests the cost of oversplitting the editable scope; it does not establish
an advantage on repairs requiring coordinated changes to multiple files.

The [machine-readable report](../../benchmarks/fusion/joint-repeatability-report.json)
includes every arm, its candidate hash and patches against the pinned base.
Raw request/response, budget and native receipts are retained privately; their
audit checks request hashes, one-to-one attempt ownership, repricing, exact
native plans/rosters, candidate identity, pre-heldout selection and cleanup.

Joint mode remains opt-in. More models or workers must demonstrate a task-level
benefit before their additional inference cost is justified. This result supports
keeping a direct joint baseline; it does not justify a default change.
