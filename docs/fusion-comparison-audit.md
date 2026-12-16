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

## Live qualification method

A follow-up to the [matched-context comparison](fusion-prospective-transfer.md)
keeps the same two repository tasks, worker models, focused control and test
suites while adding the stronger receipt contract. The instrumented transport
records the adapter's attempt ID in each response capture and checks that the
reservation identity was persisted before dispatch. Each row records its exact
attempt IDs and selected-artifact digest. Full grading uses the same artifact
and creates the matching verification record.

The public audit runs only after all model accounting has settled and both
compiler workspaces have closed. The experiment retains failures and verifies
its original summary against the independently derived audit. This qualifies
the receipt path for that experiment; it does not authenticate arbitrary user
supplied reports or establish generalization.

The live run completed six model calls and eighteen native checks. Three
request payloads each occurred twice, but all six attempts had distinct IDs.
All four selected artifacts passed 119 full tests, and their verification
digests matched. The audit accepted the receipt set and reported
`smokeGatePassed: false`: one candidate pair was slower despite lower aggregate
cost and time. Two regression tests preserve that strict per-pair speed rule
and the separate cache-neutral cost requirement.

| Artifact | SHA-256 |
| --- | --- |
| protocol | `a4c19dbccd34c09b6264d3c8185c39a77a99cebf761cfc1d0b2b99f038b9d54c` |
| result | `953a1955dae98e14f1af284aaa9e72a2cfe4689df5bd1a951c35adc39850ad53` |
| audit | `27c489b6bfa098c0248683daecc1843ac99e84f7ccc75ec7d1fdd1c9071053e2` |

The detailed [follow-up measurements](fusion-prospective-transfer.md#receipt-bound-follow-up)
retain this failed performance gate. The run qualifies use of the audit with
those receipts, not production performance or arbitrary external records.

## Offline command

Saved evidence can be audited without writing JavaScript or supplying provider
credentials:

```sh
node scripts/fusion-comparison-audit-cli.mjs \
  --input comparison.json --catalog catalog.json --out summary.json
```

`comparison.json` has exactly these fields:

```json
{
  "version": 1,
  "catalogSha256": "SHA-256 of the exact catalog.json bytes",
  "pricingFormats": {
    "provider/first-model": "openai.chat_completions",
    "anthropic/second-model": "anthropic.messages"
  },
  "protocol": {},
  "rows": [],
  "ledger": {},
  "calls": [],
  "verifications": []
}
```

The empty objects and arrays above stand for the evidence described earlier.
The format map must name exactly the models present in `calls`, with one of the
two shown formats. Each call additionally carries its observed `provider`,
`reportedModel`, `serviceTier` when applicable, and original `usage`. Capture
provider identity from the receipt or its matching persisted attempt; do not
guess it from a model name.

The command uses the existing catalog pricing validators. Original usage and
identity must price successfully before normalization. For chat receipts,
`prompt_tokens` already includes cached input; normalization preserves that
total while zeroing cache read/write buckets. For native Messages receipts,
normalization adds the disjoint uncached, cache-read and cache-write counts into
`input_tokens`, then zeros cache buckets. Both preserve output tokens, the total
context used to select a price tier, and supported billing modifiers. Unknown
usage dimensions or unsupported modifiers remain errors. Native pricing retains
the existing standard-global, text-only contract.

The JSON report contains the core comparison plus input, catalog and pricing-pin
hashes and `costBasis: "gateway_client_estimate"`. It includes no source text,
completions, raw usage or pricing-source URLs. Catalog hashes bind supplied bytes;
they do not prove freshness, account scope or authoritative billing.

| Exit | Meaning |
| --- | --- |
| 0 | Complete audited comparison; smoke gate passed. |
| 1 | Complete audited comparison; smoke gate failed. The report is still written. |
| 2 | Invalid arguments, unreadable/unqualified evidence or publication failure. |

Input is limited to 16 MiB and catalog data to 8 MiB. Both must be regular files,
not symlinks. The output parent must exist. Publication creates a fresh private
file atomically and refuses to overwrite an existing file, symlink or input
alias. Input/validation failures publish no new report; existing outputs remain
untouched. Errors contain fixed codes rather than paths or provider text.
The command reads no credentials, makes no network requests and retries nothing.
Controllers should retain complete failed-gate reports rather than retrying them
as if the measurement had not occurred.

This command re-audits supplied receipts. It does not rerun the original models
or independently reproduce their grading.

An offline replay of the live receipt qualification reproduced the same core
audit, including its rejected speed gate, without repeating inference.
