# Repairing the cheap graph-copy draft with test feedback

This follows the [matched-feedback controls](fusion-graph-matched-results.md). That trial's direct Luna draft passed 78 of 82 checks: the hidden pointer-map-key case and all three supplied pointer-normalization cases failed. The direct Sol control passed all 82.

The repaired draft passed all **52 original tests and 30 added cases**, after one additional Luna call costing **$0.003151**. Draft plus repair cost **$0.007321**, about **89% less** than the matched direct Sol call at **$0.065651**. It also passed the predeclared local performance gate. These are results on one exposed task, with the inherited-feedback limitation below.

## Frozen follow-up

One Luna repair receives the failed draft, its original public information, and the deterministic failed-group summaries. Those summaries identify `map_pointer_keys` and normalization cases 0, 1 and 2. They do not add a model-written critique, new replacement code or the rest of the hidden fixture. All original public fixtures remain visible; all original checks remain in the acceptance gate.

The run allows exactly one new model call and at most ten native executions. It runs all seven correctness groups before timing a passing candidate. The performance order is direct Sol → repaired Luna → direct Sol, with one warmup and three timed copies at each of five graph sizes. Every copy checks source preservation and result topology.

To qualify locally, the repaired workflow must pass all checks, cost no more than half the direct Sol call, take no more than twice the smaller Sol median at 4,096 nodes, grow no more than 8× from 1,024 to 4,096 nodes, and observe no more than 2× disagreement between the two Sol measurements at 4,096. These thresholds were frozen before generation.

## Measured result

| Workflow | Correctness | Estimated model cost | Largest graph median |
| --- | ---: | ---: | ---: |
| Direct Luna draft | 78/82 | $0.004170 | Not timed after correctness failure |
| Draft plus one Luna test-feedback repair | 82/82 | $0.007321 | 0.816 ms |
| Direct Sol reference | 82/82 | $0.065651 | 1.147–1.157 ms |

The repaired result took about 71% of the smaller Sol median at 4,096 nodes. Its 4,096/1,024 timing growth was **3.98×**; the two Sol medians differed by about **0.93%**. Cost, correctness and all timing conditions passed. The run used one new model call and ten native executions; no further repair was attempted.

The [result manifest](fusion-graph-test-repair-results.json) retains all timing samples, validation summaries, hashes and the exact gate. The full patch applies to the pinned [original source](https://github.com/mitchellh/copystructure/tree/d4ce1f938f7a7ea2a40bff4544b56be9c00b5e84): [repaired candidate](fusion-graph-test-repair.patch). The [incremental patch](fusion-graph-test-repair-delta.patch) applies after the [matched cheap draft](fusion-graph-direct-cheap-matched.patch). Both were applied and compared byte-for-byte with the recorded final source. Keep the [upstream license](fusion-graph-copy-LICENSE.txt).

Reproduce correctness with the [graph-copy fixtures](fusion-graph-copy-results.md#reproduce), and capture timing with the [scaling helper](fusion-graph-scale.md#reproduce). Compare the three complete Go JSON streams or native receipts with:

```sh
node scripts/fusion-graph-scale.mjs compare-repair strong-before.jsonl repaired.jsonl strong-after.jsonl 7321 65651
```

The last two arguments are declared workflow and control costs in integer microdollars. The helper validates timing samples and emits the cost/latency gate, including `qualified`; it does not authenticate input files, audit those declared costs, run the full correctness suite, or enforce acceptance through its exit status. The frozen study used separately audited costs and required full correctness as well. Its public CLI replay exactly matched the recorded gate.

This result favors a verified cheap draft plus executable feedback as the next baseline. An additional expensive reviewer should show a repeatable benefit beyond it. It does not establish that mixed-model orchestration never helps.

## Limits

The cheap draft already inherited public diagnostics from the earlier development, including a Sol critique. This is a marginal follow-up using that supplied specification, not an independent experiment with no strong-model knowledge. The direct Sol control did not receive this second-step feedback. The added repair is driven by deterministic tests, but the full history contains human test development and model advice.

This is one exposed task and one repair. Costs use recorded token usage and pinned tariffs, exclude native execution and review, and are not verified invoices. No router default, deployment or production qualification changes.

A [separate cached-codec trial](fusion-base36-append.md) applies the predeclared cheap-first policy without inherited graph diagnostics. Both drafts pass; the cheap path skips repair and lowers its recorded model cost.
