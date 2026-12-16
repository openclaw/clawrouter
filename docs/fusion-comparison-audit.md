# Offline Fusion comparison audit

`auditGatewayComparison` reconciles completed paired gateway runs before a
caller publishes metrics. It never invokes a model, writes a ledger, clears a
reservation, retries a request or changes routing. It returns a small summary
without source files, model replies, usage payloads or provider error text.

```js
import {
  auditGatewayComparison,
  comparisonArtifactDigest,
} from './scripts/fusion-comparison-audit.mjs';

const summary = auditGatewayComparison({
  protocol: {
    sha256: frozenProtocolDigest,
    pairs: 2,
    expectedTests: 119,
    priorCostMicros: previousSpend,
    campaignBudgetMicros: budget,
  },
  rows,
  ledger,
  calls,
  verifications,
  price: call => ({
    costMicros: priceObservedUsage(call),
    normalizedMicros: priceWithoutCacheDiscounts(call),
  }),
});
```

The synchronous `price` callback owns the pinned tariff and provider-specific
usage interpretation. Both returned prices must be nonnegative safe integer
microUSD amounts. An invalid or asynchronous callback fails with a fixed error;
its exception text is not included. Cache-neutral price may be lower than actual
price when the actual request paid a cache-write premium.

## Required evidence

The protocol declares a SHA-256 identity, 2–64 pairs, a positive expected full
test count, previous spend and campaign limit. Each pair has exactly one
`candidate` and one `control` row. The caller must freeze these values before
execution; the helper cannot establish when they were chosen.

Each row supplies `pair` (one-based), `arm`, `publicPassed`, `elapsedMs` and
`attemptIds`. A publicly passing row also supplies its selected `files` as
`{path, content}` entries. A public failure supplies no files and remains a
failure; it is never replaced by a better subset of rows. Optional existing
`calls`, `costMicros`, `normalizedMicros`, `passed` and `artifactSha256` claims
are checked against the derived values.

The ledger supplies `pin`, `blocked`, `spentOrReservedMicros` and `attempts`.
Every attempt requires its model, reservation, settled cost, HTTP status and
`gateway.{attemptId, requestSha256, attempted}` from the
[worker adapter](fusion-gateway-workers.md#attempt-identity). Every reserved
attempt belongs to exactly one row. An attempted call requires exactly one
matching call record; a known undispatched attempt has zero settled cost,
null HTTP status and no call record. Unknown or over-reservation costs fail.
Older entries lacking occurrence IDs are not silently assigned new identities.

Each call supplies `attemptId`, `pair`, `arm`, `model`, `requestSha256`,
`httpStatus` and whatever usage fields the price callback needs. Bind these
fields while executing the request, using the adapter's `attemptId`; do not
reconstruct them by zipping completion-order responses with reservation-order
ledger entries. Repeated request hashes are allowed. Reused occurrence IDs,
wrong row attribution and missing or extra calls are rejected.

A `verifications` entry is required for each publicly passing row. It supplies
`pair`, `arm`, `protocolSha256`, `artifactSha256`, `complete: true`, `valid: true`,
`passed` and `assertions`. Assertions must equal the expected full-test count;
optional skipped, cancelled and todo counts must be zero. A complete full-test
failure is retained as a failure. Incomplete verification is an error, not a
failed score that can be averaged away.

Compute the verification digest from the exact files given to the trusted
verifier, before running it. The auditor independently digests the selected row
files and requires equality. Matching counts alone cannot attach a different
artifact's passing receipt. `comparisonArtifactDigest` accepts 1–8 unique
relative file paths and at most 2 MiB of UTF-8 content. It sorts paths, hashes
each file's UTF-8 bytes, then hashes the JSON array of `{path, sha256}` entries.
File order is immaterial; names and bytes are not.

## Output and limits

The summary includes derived row metrics, candidate/control totals, total new
cost, cumulative spend, remaining budget, faster-pair count and
`smokeGatePassed`. The fixed smoke gate requires every full suite to pass,
lower aggregate candidate actual and cache-neutral cost, and a faster candidate
in every pair. Equality does not count as an improvement. All cost sums use
safe integers; timing sums must remain finite. At most 4,096 attempts/calls are
accepted. Inputs are not mutated.

This checks consistency of supplied evidence, not its authenticity. The caller
still owns source and tariff pins, isolation, verifier trust, timing validity,
complete collection, counterbalanced ordering and the distinction between
public and held-out feedback. A protocol hash or matching artifact digest does
not prove any of those by itself. The helper does not calculate confidence or
establish generalization. Use the separate
[paired performance helper](fusion-paired-comparison.md) when the preregistered
policy calls for repeated ratio/median tests rather than this strict smoke gate.

Historical reports may remain useful without satisfying this stronger contract.
In particular, request-hash multisets alone do not establish occurrence-level
pair attribution. Do not relabel those reports as audited by this helper.
