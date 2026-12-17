# Fusion workflow cost accounting

A complete workflow includes discovery, all model drafts and repairs, and any
fallback. Failed calls count too. Compare the same scope for every arm.
Observed estimates use each receipt's recorded cache reads and writes.
Cache-neutral estimates reprice every receipt with those cache buckets removed,
including discovery. Charge reused discovery to each standalone workflow once;
it is not a new campaign expense on every reuse.

`runGatewaySourceDiscovery` returns `usageReceipts` for its successfully priced
calls, including their model, served tier, supported token counts and estimate.
The same receipts appear in `error.discovery` when a later action, response or
cancellation ends discovery. Save them with the pinned catalog used to price
the run. They exclude prompts, source text, completions and arbitrary provider
fields. Unsupported usage shapes are represented by `usage: null`; do not
interpret that as zero tokens or a complete neutral-cost estimate. Calls with
unknown prices remain in the spend ledger and have no invented usage receipt.

Keeping a shared discovery charge equal across arms does not make it irrelevant
to a ratio. In the branch/README experiment, discovery cost $0.001248 observed
and $0.002212 without caching. Repricing only repairs gave a ratio of about
0.497. Repricing discovery as well gives about 0.509, missing a maximum-ratio
0.5 target. No model output or test verdict changed when correcting this error.

Historical mapping and gist discovery runs did not retain token-usage receipts.
Their observed workflow estimates remain available. Their partial normalized
metric is named `repairNeutralPlusObservedDiscoveryCostMicros`; the corresponding
ratio has the same prefix. Fully cache-neutral workflow values are `null`, not
estimated from missing evidence. The terminal and template runs retain enough
usage evidence to calculate full neutral values; their earlier partial values
are preserved under the explicit partial-metric names. Corrected reports use
schema version 2.

These are published-tariff client estimates, not provider invoices. Unknown
usage retains its reserved amount in the campaign budget. Local verification
compute is unpriced in these reports. Passing a cost target also requires the
specified quality gates; cheap failed candidates are not efficiency wins.
