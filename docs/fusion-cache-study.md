# Fusion cache-placement studies

Changing adviser text before a long conversation can discard reuse of the
conversation's cached prefix. Moving it after the conversation may reduce input
charges, but it also changes the model's input order. Measure correctness,
output cost and latency alongside cache reads before choosing a layout.

`summarizeFusionCacheStudy(records, schedule)` in
[`scripts/fusion-cache-study.mjs`](../scripts/fusion-cache-study.mjs) summarizes
saved paired calls without making new requests. Each schedule entry declares an
`id`, `conditionId` and `warmup` boolean. Each pair needs one `baseline` and one
`candidate` record:

```js
{
  pairId: 'pair-1', conditionId: 'task-1/adviser-1/model-settings-1',
  variant: 'baseline',
  artifactValid: true, fullValid: true, fullPassed: true,
  inputTokens: 10000, cachedInputTokens: 9000,
  inputCostMicros: 200, totalCostMicros: 1200, modelMs: 15000,
}
```

The condition identifier asserts matching task, adviser, model, endpoint and
generation settings within a pair. The caller must verify those inputs against
the frozen protocol; matching labels alone cannot prove matching requests.
Use actual usage and cost receipts, not serialized byte counts. Records require
complete native grading for every accepted artifact. A rejected artifact is a
failed workflow outcome with `artifactValid`, `fullValid` and `fullPassed` all
false. An infrastructure error during grading is incomplete evidence and must
be resolved before summarizing.

The result separates measured calls from physical totals including warmups,
reports paired correctness gains and losses, and distinguishes invalid artifacts
from failing tests. Savings are baseline minus candidate; negative time savings
mean the candidate was slower. Zero baselines produce a null savings fraction.
This is descriptive accounting, not statistical significance, proof of causation,
or a production selector. `qualifiedProductionGain` always remains false.

## Development observation

One exposed Go repair task was evaluated with ten Luna-medium root calls:
one warmup pair and four measured pairs. Each pair used the same retained
adviser and generation settings. The measured order alternated. The baseline
used the published Fusion builder's system-message placement before conversation
history. The candidate moved only that injected system message after history.

| Four measured calls per layout | Baseline | Candidate |
| --- | ---: | ---: |
| Input tokens | 39,531 | 39,531 |
| Cached input tokens | 21,084 | 36,256 |
| Input cost (microUSD) | 2,518 | 691 |
| Total root-call cost (microUSD) | 6,244 | 5,143 |
| Summed model time (ms) | 54,314.469 | 75,381.625 |
| Strict accepted and fully passing artifacts | 4/4 | 3/4 |

Input cost fell 72.6%, while total root-call cost fell 17.6%. Candidate model time
increased 38.8%. All ten physical calls, including warmups, cost 16,148 microUSD
($0.016148). Retained adviser generation is excluded, so these are not full
Fusion-system costs. Repeated exposed work, four pairs, cache state and sequential
calls limit generalization and latency interpretation.

The rejected candidate used a unique exact source search with a line number off
by one. A separate post-hoc replay enabled the existing
`relocateUniqueSearch` option, made no model calls, and passed all 14 native test
events. This explains a recoverable artifact failure; it does not rewrite the
strict study's 3/4 result or establish a prespecified quality result.

The experiment used the Responses API; production Fusion uses Chat Completions.
No placement default changes follow from this observation. Qualify the actual
production wire, provider message-role compatibility, complete system cost and
fresh paired correctness before promotion.
