# Cost-matched random controls

`compareRandomControl` in `scripts/fusion-random-control.mjs` computes a
query-independent control from existing paired evaluation records. It makes no
model calls. Supply the normal `evaluateFusion` input, the candidate strategy,
and two to eight fixed control strategies. The default split is `test`; pass
`development` explicitly for development records.

For each control, trials are averaged within each case, then cases receive equal
weight. A fixed mixture uses the same strategy probabilities for every request.
The helper maximizes expected score subject to expected model cost no greater
than the candidate's mean cost. It considers affordable fixed controls and all
two-control mixtures crossing that budget. One linear cost constraint needs at
most two controls at an optimum. Ties prefer lower cost, then lower mean latency.
Failed attempts stay in the evaluation; incomplete pairs are rejected.

For example, a control costing 10 with score 0 and one costing 110 with score 1
have expected cost 60 and score 0.5 under a fair coin flip. A router with those
same averages has not shown a score advantage over query-independent selection.
The coin chooses one fixed control strategy per request; it does not execute
both controls or choose the better answer after grading. A control strategy may
itself contain multiple calls, whose full cost and workflow time must be included.

This is a retrospective envelope: mixture weights are fitted to the supplied
outcomes. It is a diagnostic control, not an evaluated deployment policy.
Freeze weights on development data before measuring them on new tasks. The
reported latency is an expected mean, not a tail-latency guarantee or a constraint
in the optimization. A candidate cheaper than every supplied control returns
`control: null` and null deltas; that is a missing affordable comparison, not a
win. No result qualifies production use or establishes statistical significance.
