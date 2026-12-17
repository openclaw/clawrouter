# Cross-provider reserve repair: partial gain, no accepted solution

Public-test filtering improved the saved reserve-drain candidate from 17/20 to
18/20. No candidate cleared the 20-test public gate, so none advanced to the
67-test preservation gate or changed production routing. This is post-hoc
experiment development, not a fresh comparison or a demonstrated general gain.

The [machine-readable results](../../benchmarks/fusion/reserve-cross-provider-report.json)
retain stage costs, rejected responses, candidate hashes, public-test receipts
and artifact hashes. The [original study](reserve-drain-results.md) remains
unchanged. Its source, fixture corrections, reference access and interrupted
comparison also apply here.

## What changed

Adding two shared dependencies to the prompt left the cheap repair at 16/20.
Increasing reasoning effort produced a response with one incorrect line number;
replaying its exact unique anchors reached 17/20. A paid Sol critique followed
by a Luna worker regressed to 10/20. A correct diagnosis did not guarantee a
correct implementation.

DeepSeek's JSON protocol passed a separate one-call smoke. The transport sent
`max_tokens`, and pricing reconciled its prompt-cache aliases. The coding request
reused the existing Sol critique and 17/20 candidate, with no second critic call.
Its response failed the requested original-source anchor protocol: one edit
searched for text introduced by an earlier edit.

A separate zero-call replay applied all eight returned edits sequentially, using
exact, unique line-boundary matches and current-source digests. It scored 7/20.
This replay did not retroactively accept the original response.

A bounded, predeclared public-test filter then tested seven groups in returned
order. It kept a group only when the public pass count strictly increased.
Only the first two dependent edits survived, yielding 18/20. One rejected
authority-selection edit reduced the score to 7/20. The filter used no withheld
preservation results, but it explicitly optimized against the public tests.

A final Luna repair used that 18/20 candidate and the two remaining public
failures. One anchor did not exist in the supplied source, so the complete
response was rejected. A second zero-call edit-group filter retained no further
changes. The final candidate still fails environment-fallback precedence and
reserve-scaled threshold behavior. It is not deployable.

## Incremental costs and gates

These are client-side usage estimates, not invoices. Costs below are incremental
stage costs. They exclude the reused draft and prior corrections; the critique
is counted once in campaign accounting. They are not independent end-to-end
path prices. Review and orchestration costs are excluded.

| Stage | New model calls | Estimated cost | Public result |
| --- | ---: | ---: | --- |
| Shared dependency context | 1 | $0.004110 | 16/20 |
| Medium reasoning | 1 | $0.005902 | Anchor rejected |
| Exact unique-anchor replay | 0 | $0 | 17/20 |
| Sol critique + Luna worker | 2 | $0.086614 | 10/20 |
| DeepSeek JSON smoke | 1 | $0.000019 | Protocol only |
| DeepSeek worker | 1 | $0.012630 | Anchor rejected |
| Sequential exact-anchor replay | 0 | $0 | 7/20 |
| Public edit-group filter | 0 | $0 | 18/20 |
| Luna cross-provider follow-up | 1 | $0.005375 | Anchor rejected |
| Follow-up edit-group filter | 0 | $0 | 18/20 |

Seven additional model calls cost $0.114650. All settled; no new unknown-charge
hold was added. The campaign has $39.373283 remaining from its $400 cap,
including all previously retained holds. No new model download, VM or GPU was
allocated. Native checks reused the cached image and dependencies, checked exact
20-test rosters, and removed each owned container.

## Retained artifacts and limits

The [final 18/20 candidate patch](../../benchmarks/fusion/reserve-public-selected-18.patch)
is a research artifact against the original study's base revision. Its bytes
and candidate hash are recorded in the report. The last edit-group filter
retained this candidate unchanged.

An independent source audit also found premature retry times across multiple
exhausted windows, unscaled selection thresholds, operation-qualification and
private-pool precedence errors, shared exhaustion omitted from pool projection,
and draining without known positive capacity in every applicable window. The
18/20 score therefore understates the remaining correctness work.

The useful finding is that filtering independently testable edit groups can
recover a small improvement from an otherwise harmful multi-file response.
This needs a fresh, frozen comparison before becoming a Fusion policy. A future
comparison must charge for proposal generation, critique and all retries, and
must keep preservation results out of candidate selection. Anchor failures,
public-test overfitting and untested task requirements remain material limits.
