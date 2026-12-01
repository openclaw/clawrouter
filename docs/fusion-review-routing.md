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
