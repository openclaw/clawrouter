# Initial draft reasoning-effort comparison

The [shared-prefix trial](fusion-paired-prefix.md) saved model cost but missed its per-task latency gate. For ordered-map, the initial cheap draft consumed almost the entire direct-strong time. This study tests a smaller reasoning budget at that first step.

One previously exposed ordered-map task receives three independent draws from each arm: GPT-6 Luna with low effort, GPT-6 Luna with medium effort, and GPT-6.1 Sol with medium effort. The Luna requests differ only in reasoning effort. All arms use the same original source, task, output contract and token ceiling. Arm order rotates across repetitions; there are no repair calls, retries or excluded drafts.

Each recorded operation starts before provider admission and credential setup and ends after decoding and public verification. One native warmup runs first. Hidden grading starts only after all nine public selections finish; it never changes which draft is selected. These timings include local orchestration and tests, not just provider latency.

The predeclared gate requires all nine outcomes to pass. Against Luna medium, Luna low must use no more actual or normalized model cost and at most 80% of both total and median operation time. Against Sol medium, it must use at most 80% cost and 110% time. The thresholds apply to this development case, not unseen tasks.

The frozen gate **did not pass**. All low-effort and Sol drafts passed hidden grading, but the third Luna-medium draft failed the all-pairs and interleaved-operation groups despite passing public verification. That control failure remains in the comparison.

Against Sol alone, low effort met every frozen paired gate: 93.8% less model cost and 37.2% less total operation time, with three full passes in each arm. This supports testing a low-effort first draft in the complete verified workflow; it does not replace that test.

| Arm | Full passes | Model cost | Total operation time | Median operation time |
| --- | ---: | ---: | ---: | ---: |
| low | 3/3 | $0.001283 | 32.06 s | 11.58 s |
| medium | 2/3 | $0.001893 | 51.44 s | 17.98 s |
| strong | 3/3 | $0.020649 | 51.03 s | 16.19 s |

| Low-effort comparison | Actual cost ratio | Normalized cost ratio | Total time ratio | Median time ratio |
| --- | ---: | ---: | ---: | ---: |
| medium | 0.678x | 0.648x | 0.623x | 0.644x |
| strong | 0.062x | 0.047x | 0.628x | 0.715x |

The experiment made 9 physical model calls and 19 native checks for $0.023825 in new model usage. Costs are computed from frozen tariffs and recorded provider usage; they are not a billing invoice audit. The [results and all decoded output patches](fusion-prefix-effort-results.json) retain every trial outcome. Deterministic replay checked every generation and native receipt without new calls. Published hashes identify the private evidence but do not make the raw receipts publicly verifiable.

This is an initial-draft comparison on one exposed task with three draws per arm. It does not establish full repair-workflow improvement or population performance. No routing default, numeric guard, Worker path or deployment changed. A full-workflow follow-up must include any repairs and fallback costs before considering promotion.

The [complete low-effort workflow comparison](fusion-low-effort-workflow.md) follows up with independent initial drafts, any required repairs and fresh fallback, retaining the unchanged route and direct Sol controls.
