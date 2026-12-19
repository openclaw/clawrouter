# Can a second large model pay for itself?

On 148 held-out CodeRouteBench requests, using the cost of a DeepSeek V4 Flash answer to decide whether to buy DeepSeek V4 Pro raised acceptable answers from 99 to 101. Randomly buying a second answer at the same mean spend projects 103.48. Running Pro directly yielded 107.

| Primary split | Accepted / 148 | Mean generation cost (USD) |
| --- | ---: | ---: |
| Fixed Flash | 99 | 0.000378 |
| Fixed Pro | 107 | 0.001964 |
| Flash, then Pro on a high first-answer cost | 101 | 0.001477 |
| Random direct choice of Flash or Pro at the gate's spend¹ | 104.54 | 0.001477 |
| One worker per category under Pro's calibration budget | 106 | 0.001631 |
| Original success-first domain policy | 109 | 0.006411 |

¹ This comparison uses held-out prices and grades and reports an expectation. The separate random sequential comparison above also pays for Flash on every request.

**Post-answer escalation.** We fit the direction and threshold using the 348 calibration requests. Calibration spend could be at most the cost of Pro on those requests. The fitted rule bought Pro for 59 held-out requests whose Flash answer cost at least $0.0003861. It recovered seven answers and spoiled five. Buying the second answer on a uniformly random 59/148 fraction instead would yield 102.19 accepts at a lower mean cost of $0.001161. The rule lost to fixed Pro on every published split, and its held-out spend exceeded Pro on two. This gate assumes the first response's generation price is observable before the second call.

**Where could a better check help?** Both workers were accepted on 91 requests, only Flash on eight, only Pro on 16, and neither on 33. A selector that knows both grades can reach at most 115. To beat Pro, a check starting with Flash must rescue at least nine more answers than it spoils. The 33 shared misses require a different answer.

**Allocate the same training budget across the workload.** A second rule fitted all 125 deterministic assignments of five workers to three categories. On the primary split it used Flash for refactoring and Pro for documentation and comprehension. It lost one accept to direct Pro and cost 16.9% less. A category-blind policy fitted on the same calibration budget chose fixed Pro on all five splits.

| Author split | Requests | Flash then Pro | Shared budget by category | Fixed Pro |
| --- | ---: | ---: | ---: | ---: |
| 137 (primary) | 148 | 101 | 106 | 107 |
| 419 | 154 | 114 | 116 | 117 |
| 727 | 153 | 113 | 116 | 115 |
| 1013 | 151 | 98 | 99 | 99 |
| 2029 | 150 | 102 | 103 | 105 |

These follow-ups were designed after the earlier routing results on the same enterprise corpus. The five splits overlap. Both methods use historical generation charges and the archive’s reference-based rubric labels. Neither the escalation nor the category allocation met its primary criterion. A further test should compare an independently checkable first-answer failure with an equal-cost retry on fresh requests. The Opus reference is automatically accepted by the source benchmark and is excluded from both policies.

Run `python3 -m unittest test_budget` and `python3 budget.py` from this directory. Prices are read as decimal numbers. The scorer reuses the released worker order, author splits, fixed-policy scorer and domain-blind comparison. [Original fixture and source attribution](README.md) · [Frozen exploratory comparisons](budget-protocol.md) · [Three Types of Cost-Aware LLM Routing](https://arxiv.org/abs/2612.07500) · [COMED frontier verification experiment](https://arxiv.org/html/2609.26913v1)
