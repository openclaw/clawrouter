# Pay for a reasoning-prompted response only on disagreement

The earlier 931/998 science panel requested Palmyra's reasoning response on every question. We tested a cheaper first round with direct Mixtral and direct Palmyra. Two matching valid labels settle the vote. Otherwise, ask Palmyra the reasoning-prompted question. If its new answer agrees with Mixtral, stop. On a remaining disagreement or abstention, ask reasoning-prompted DeepSeek-R1. It decides unresolved ties under the existing third-voter rule. The new Palmyra view replaces its direct answer.

## Transfer measurements

| Policy | Science correct / 998 | Calls | Estimated tokens | Everyday correct / 1,000 | Calls | Estimated tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed reasoning-prompted Palmyra | 922 | 998 | 508,217 | 842 | 1,000 | 551,373 |
| Always use the stronger initial pair | 931 | 2,166 | 816,684 | 845 | 2,259 | 1,022,613 |
| Delay Palmyra reasoning, then use DeepSeek on residual disputes | 924 | 2,347 | 528,905 | 845 | 2,482 | 774,142 |
| Direct pair, DeepSeek decides disputes | 920 | 2,212 | 482,224 | 850 | 2,275 | 679,520 |
| Direct pair, revised Palmyra decides disputes | 928 | 2,212 | 426,380 | 849 | 2,275 | 581,736 |

Science comprises 499 ARC-Challenge and 499 OpenBookQA questions. Everyday comprises 500 CommonsenseQA and 500 HellaSwag questions. Each routes one question at a time. All voting rows delivered a valid answer on both transfers. [Initial handoff benchmark](CHOICES.md) · [All pilots, controls and per-workload grades](deferred-observations.json)

- On the everyday transfer the delayed policy saved 24.3% of estimated tokens relative to the stronger initial pair. They both solved 845; eight answers improved and eight regressed. The 95% paired bootstrap interval for equal-workload accuracy change was −0.8 to +0.8 percentage points. It passed the frozen screen of at least 20% token savings with a lower bound above −1 point.
- On science it saved 35.2% but lost seven net answers. The interval was −1.50 to 0.00 points, outside the accuracy screen. All seven net losses were on direct-pair agreements, where the stronger initial panel would sometimes have changed the decision.
- Stopping after Palmyra's revision used less compute and solved four more than continuing to DeepSeek on each transfer. On science that simpler policy gained 19 and lost 13 versus fixed reasoning-prompted Palmyra. On everyday it gained 26 and lost 19. Neither paired accuracy difference establishes general superiority. On everyday the direct pair with a DeepSeek adjudicator got one more correct than the revision-only policy at an additional 97,784 estimated tokens.
- On 207 residual everyday disputes, DeepSeek rescued 59 and lost 19 compared with another Mixtral view on those same dispatches. That comparison favors DeepSeek over the alternative fourth call. The three-call policy can skip both.

## Reference and cost accounting

The policy, controls, accuracy margin and token target were fixed before scoring the combined routes. The individual responses on the everyday tasks were previously used in a single-call routing study. For this study each question and ordered option set had to match exactly one independently sourced release record and all six archived references had to agree with its key. The HellaSwag join reproduces the upstream preparation of activity, context and endings. The 100 everyday pilot questions matched official validation records; 1,000 disjoint transfer questions matched official training records. Public training data may have been seen during model training. [CommonsenseQA](https://huggingface.co/datasets/tau/commonsense_qa/tree/94630fe30dad47192a8546eb75f094926d47e155/data) · [HellaSwag](https://huggingface.co/datasets/Rowan/hellaswag/tree/218ec52e09a7e7462a5400043bb9a69a41d06b76/data) · [FusionFactory preparation](https://github.com/ulab-uiuc/FusionFactory/blob/ef62645a48b9e2167201047da047854415e2bc89/data_process/data_combine.py)

The replay composes decisions from the public choice CLI. A deferred trace pays for each distinct requested model view once, including the initial direct Palmyra read on questions that then request its reasoning view. The report includes a theoretical round count if the two initial calls run concurrently. The archive has no corresponding end-to-end latency or billed cost. Token totals use FusionFactory's shared tokenizer estimate. Intervals are 4,000 paired bootstrap samples within each fixed workload, with equal workload weights. A pilot with no discordant observations can yield a zero-width empirical interval; it does not establish equivalence on future requests.

Use the [choice study cache layout](CHOICES.md#reproduce). Add train and validation files from the two official releases to its `official/` directory as `commonsense_qa-{train,validation}.parquet` and `hellaswag-{train,validation}.parquet`. The replay checks the [pinned hashes](everyday-sources.json), uses temporary CLI inputs and prints aggregate JSON.

```sh
uv run --no-project --with duckdb==2.0.1 python deferred.py "$CACHE"
```

The [live voter study](LIVE.md) compares changing the deciding instruction with repeating the original prompt on fresh official questions.
