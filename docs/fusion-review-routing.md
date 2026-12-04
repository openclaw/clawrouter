# Review routing: training savings did not transfer

The offline review router fails its development gate. Keep the current review
policy; these results do not justify skipping review based on draft size.

The replay contains 32 saved development trials across 12 tasks and five
repositories. It compares the selected small-model draft with its reviewed
result. All reviewed results pass; some drafts fail hidden checks after passing
public checks. Repeated trials of one task stay in the same validation group.

| Evaluation | Stopped reviews | Successes | Lost review successes | Normalized cost, microUSD |
| --- | ---: | ---: | ---: | ---: |
| Always review | 0 | 32/32 | 0 | 558,071 |
| Fit and score on all training rows | 3 | 32/32 | 0 | 520,063 |
| Leave one task out | 7 | 27/32 | 5 | 404,725 |
| Leave one repository out | 21 | 27/32 | 5 | 240,767 |

## Method

`scripts/fusion-review-routing.mjs` extracts five features available before
review: source bytes, changed bytes, changed bytes per thousand source bytes,
editable file count, and draft attempt count. Changed bytes measure the region
between the shared byte prefix and suffix, including unchanged bytes between
separate edits. The router never reads test outcomes to extract features.

For each training set, the fitter compares always-review, stop-after-public-pass,
and one-feature threshold policies. It minimizes normalized cost while retaining
every successful reviewed outcome on that training set. Failed public checks
always continue to review. Stopping still pays for every draft attempt.

Each validation fold fits the complete policy on the other groups. It then
applies that policy to the omitted group. The full-data fit chooses
`sourceBytes <= 1840`; that training result alone is insufficient evidence.
The development gate requires no lost review successes, at least one stopped
review, and at least 20% normalized cost savings in grouped validation.


## Measured semantic decisions

The same 32 examples also test a tiny semantic judge that sees the task, current
source, original source and public diagnostics. Test bodies and prior reviewer
answers are withheld. A stop requires exact source quotes. Invalid or truncated
answers continue to review.

| Policy | Stopped reviews | Successes | Lost review successes | Normalized cost, microUSD |
| --- | ---: | ---: | ---: | ---: |
| Always review | 0 | 32/32 | 0 | 558,071 |
| Initial judge, 768 output-token limit | 9 | 32/32 | 0 | 515,609 |
| One 1,536-token retry for each truncated answer | 15 | 29/32 | 3 | 357,860 |

Both policies fail the same development gate. The initial judge saves only 7.6%.
Retrying seven truncated responses increases nominal savings to 35.9%, but
incorrectly skips three reviews that would have fixed failing drafts. Those
three cases are repetitions of one task. Exact quotations establish source
grounding; they do not establish that the implementation is correct.

`scoreReviewDecisions(rows, decisions)` replays externally collected decisions.
It requires exactly one decision per trial, forces invalid decisions and failed
public checks to review, and charges the supplied judge cost on every route.
`judgeNormalizedMicros` must include all initial and retry calls for that trial,
including unsuccessful attempts. Draft and review costs come from the paired
baseline rows. The scorer rejects losses before recognizing a cost gain and
always reports `productionQualified: false`.

The second policy is a development amendment after observing truncation,
not an independent confirmation. Decisions were frozen before each scoring
step. The public decision fixture retains only opaque trial IDs, decisions,
validity flags and total normalized judge costs. It is not a production policy
or evidence for changing the default review behavior.

## Limits and replay

These are exposed development tasks and previously observed outcomes, with
multiple policies and experiments in their history. The two newer tasks also
use different prompt visibility. Grouped validation prevents repetition leakage
within this replay; it does not establish prospective or production performance.
The repository grouping is a robustness check using the same fixed algorithm.
Neither grouping passes. No latency claim or new inference cost is implied.

The JSON fixture contains only numeric features, outcomes, normalized costs,
and opaque task/repository labels. It omits source, prompts, completions and
provider identifiers. Run the synthetic tests and frozen replay with:

```sh
node --test test/fusion-review-routing.test.mjs
```
