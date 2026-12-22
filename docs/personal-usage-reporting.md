# Personal usage reporting

## Storage tiers

The policy ledger keeps individual event detail for 24 hours, then folds it
into 15-minute UTC totals. The 30-day reporting window includes these totals
and recent events. Compacted time ranges use the start of the slot, not
second-level interpolation. Align historical queries to quarter hours.
Minute reports that need compacted rows and individual event exports that
would be incomplete return HTTP 400. Use day reports for older activity.
`detailFrom` and `historicalBucketMs` disclose the boundary and resolution
on affected personal responses and complete report coverage. A report cut
that crosses compaction must restart rather than mix two versions of history.

A maintenance transaction computes the totals, removes the same event rows,
and stores their IDs and timestamps as duplicate receipts. A transaction
failure rolls back all three. Receipts expire at the original 30-day boundary.
Raw events expiring before their first fold go directly to daily history.
Once an entire slot leaves the window, maintenance merges it into internal
UTC daily history by tenant, policy, provider and model without user, key or
request IDs. Daily history is not an event archive and does not extend the
public report window. Request content retention is a separate policy.

There is no fixed age limit on daily history. At **8 GB (8,000,000,000 bytes)**
per policy database, maintenance removes the oldest finished UTC day first.
A day must be outside the 30-day window and settled for 15 minutes. Each
transaction removes at most 256 daily groups. A persisted watermark finishes
that day across restarts and prevents a late batch recreating partial history.
The next day is selected only if the database is still at or above 8 GB.
Pruning never shortens recent event detail, the quarter-hour reporting window
or duplicate protection. This is a cleanup threshold, not a hard size guarantee
when the protected data alone exceeds 8 GB.

Ordinary ledgers wait one day after installing the schema before folding,
allowing existing reports to finish. At 9.25 GiB a ledger with complete
attribution and rollups can reclaim the rebuildable reporting projection and
cache, then process up to 256 expired or foldable rows before creating the
tier tables in the same transaction. Invalidation of a verified projection
forces reads back to the retained originals, never a partial projection.
Alarms continue in bounded batches. Normal expiration timers group work by
quarter hour; backlogs wake sooner. The space recovered depends on event
size and the number of distinct groups. Physical expiration is asynchronous.
Individual detail cannot be reconstructed after compaction. The native
cutover from `275e2ff0c` changes the payload fingerprint. Its automatic
recovery bundle (`scripts/build-native-recovery.mjs`) keeps the current
Worker, including `UsageLedgerObject`, while restoring the prior native
payload. The supported recovery and forward builds therefore read the same
accounting tables and recognize the same receipts. An arbitrary manual
rollback to an older Worker is **not** equivalent: that reader omits compacted
rows and its writer cannot acknowledge duplicates blocked by the receipt
trigger.

## Home

`GET /v1/session/usage/daily` counts the signed-in person's calls on policies
they can access now, including sessions and former keys. Admins can switch
between that view and `GET /v1/admin/usage/daily` for current and tracked former
gateway policies. Neither endpoint takes parameters.

One read covers 30 UTC calendar days including today. Home shows the last
seven by default. Calls minus successes includes denials. Reported tokens sum
recorded totals without estimating missing counts. The read time marks the
start of the query, not a synchronized snapshot across ledgers. The current
UTC bucket is still changing. Activity on individual keys has a narrower scope.
Home combines daily rollups for recent events with per-owner daily totals
updated by quarter inserts, transfers and expiry in the same transaction.
It does not scan every historical quarter on each refresh. Rolling snapshots
use those same daily totals for complete UTC days and read quarters only for
the partial day at the start of the window. These dashboard totals are distinct
from the older, non-personal daily archive.

Home refreshes every 30 seconds while visible and on return or reconnect.
No assigned policies, unavailable data and known zero usage are distinct.
A missing ledger response, incomplete rollup migration, insufficient retention,
more than 64 policy locations or a failed access recheck prevents publication
of totals. There is no fallback to scanning individual events.

## Detailed API

The personal reporting API supports `intent=summary` and `intent=browse`.
The console does not request these reports. Key activity and policy budgets
use separate reads. A capacity refusal is not zero usage.

When a complete read is unavailable, `ClawRouter-Usage-Failure` identifies the
stage. `reserve` is the browse/export reservation, `capture` opens and measures
ledger snapshots, `validate` rechecks them and `recheck` verifies access again.
Only fixed categories are returned. For example, `capture-overloaded` means a
ledger call reported overload, `capture-ledger` means the ledger returned an
unclassified source refusal, and `capture-deadline` means the overall time budget
expired during capture. The first failing operation owns the diagnosis even
when another ledger is still finishing. The header never carries error text,
policy names, disaggregated counts or customer identifiers.

The optional key activity read can return HTTP 200 with missing activity.
`activity-deadline` means the existing 750 ms limit expired. Missing activity is
not zero. The key inventory and any successful activity results remain available.
A reset marked retryable can reopen that activity read once on a fresh connection
within the original deadline. Overload and resource failures are not replayed.

`raw-limit-storage` and `raw-limit-growth` mean a retained report exceeded its
raw work allowance while aggregation was paused by the database or cache growth
limit, respectively. These labels include the saved pause while waiting for
space to recover. Under pressure or on an alarm retry, expiry yields after 128
rows per batch rather than 2,000. The retention period and work limits do not change.

## Session APIs

Quota refreshes may use `GET /v1/session/usage?budgets_only=true`. The existing session/policies/budget shape is unchanged, but usage is `emptyUsageSnapshot("not_requested")` and no usage shard is queried. Only one exact lowercase `budgets_only=true` opts in; ordinary requests and other values retain full legacy behavior. This quota view remains session-authenticated and private/no-store.

- `GET /v1/session/usage/report` → `PersonalUsageReport`.
- `GET /v1/session/usage/events` → `PersonalUsageEvents`.

These unmarked requests retain the legacy bare responses and v1 cursor continuation contract. The complete reporting protocol opts in on the same report route with `intent=summary|browse|export`; complete events supply the returned `cut` (plus their opaque cursor when paging). `GET /v1/session/usage/validate` and `DELETE /v1/session/usage/report` are complete-protocol operations. Invalid explicit intents/cuts are rejected, never retried as legacy requests.

See `shared/usage-report.ts` for the response allowlist. Existing usage APIs are unchanged. Neither endpoint accepts an owner, tenant, credential owner, or policy selector. The verified browser session supplies the principal and currently held enabled policies; SQL also requires the exact event tenant and policy. A proxy key alone cannot authenticate these endpoints. Responses are private/no-store. Reporting reads never contact providers or fetch retained content.

## Query and bounds

`from` / `to`: YYYY-MM-DD interpreted in `timezone`, or RFC3339 instants with explicit UTC offset. Half-open [from, to). Default: rolling seven days ending now. Explicit server-side presets are `days=7|30`, mutually exclusive with `from`/`to`; every read resolves against the Worker clock. Events and exports use the exact returned `from`/`to`, without `days`, to keep the inspected range fixed. Maximum: 30 days (30 local dates for a calendar-date range, including DST). Requests cannot end in the future. Start is clipped to the rolling 30-day retention boundary and reported as `clampedStart`. `timezone` defaults to UTC; server-side bounded Intl conversion resolves fractional-hour offsets, 23/25-hour DST days, half-hour transitions, midnight gaps/folds and skipped dates. No client-supplied bucket boundaries are trusted. At most 32 clipped local-day buckets.

`groupBy=model|provider|key` (default model). Exact optional `model`, `provider`, `key`, `status`, `costClass` and `lane` filters. Duplicate or unrecognized query parameters are rejected. A null model/key group remains null, not a fabricated identity. Key reporting uses the retained personal `credential_id`, never the legacy `key_id` policy fallback or an upstream grant handle. Dashboard session calls without a personal credential have `keyId=null`.

Legacy bare report groups: deterministic UTF-8/BINARY lexical first 100 (null first), with `groupsTruncated`; totals and all daily buckets include omitted groups. There is no event payload on the report. SQL materializes one filtered scalar owner/tenant/policy/time range, shared by total, bucket, and selected-group dimensions. With a complete projection, reports do not parse raw ledger JSON or detail JSON; the typed index is `usage_report_owner_range(tenant_id, policy_id, principal_key, occurred_at_ms DESC, id DESC)`. Until explicit historical projection completes, the canonical original ledger supplies the exact retained owner range via the already-shipped `usage_events_policy_principal(policy_id, principal_key, occurred_at_ms DESC)` index and an additional exact tenant predicate. Only scalar JSON fields inside those owner/time bounds are evaluated. There is no full-policy/pool scan, principal enumeration, alias discovery, or inference from present-day credential ownership. Each original row is included once, even with sparse migrated/new projection rows: the incomplete path uses the canonical ledger alone, not a duplicating union. Both paths enforce a maximum 30-day SQL range.

Events: `limit=1..100` (default 25). The opaque cursor anchors the resolved query range and binds the normalized owner, exact query and policy set. Keyset ordering is timestamp descending, event ID UTF-8 descending, then shard identity descending, preserving equal timestamp/ID events across shards. Query scope is always reapplied from session authority; cursors grant no authority. Changing filters or owner/policy membership requires a new first page. Retention continues advancing during pagination. Concurrent/late ingestion is not a snapshot transaction; late-arriving rows older than the last position can appear on later pages; newer rows require restarting. Each shard returns at most limit+1 rows. During retained-ledger read-through, unfiltered pages select only the indexed owner keyset page plus LIMIT lookahead, without classifying the rest of the retained range. For exact filters, classification runs on the same bounded owner scalar source before LIMIT; only the selected IDs fetch at most limit+1 raw ledger payloads. Both paths transform selected rows with the explicit detail allowlist. No raw JSON is returned or materialized for all policy rows. Every policy shard participates, at most eight concurrently. Any shard failure fails the request, never partial-success totals.

## Interpretation: calls, tokens, money

These are **model-call** counts, not client-request success rates. Compound adviser/synthesizer stages count independently. `successfulCalls`, `errorCalls` and `deniedCalls` cover all calls, including utility. Denied is separate from errors. `generationCalls` vs `utilityCalls` is a classification, never a filter that drops costs/tokens. Only known discovery/count/moderation request formats are utility (Anthropic count requires its known messages format plus count capability); unknown/future formats default to generation. No missing token counter is inferred to be zero: detail is null and aggregate `*ReportedCalls` exposes coverage. Summed token values are only reported counters. Reasoning is a subset of inclusive output, not additional tokens. Reporting marks reasoning unavailable if inclusive output is missing/invalid or reasoning exceeds it. Cache reads/writes each require a valid inclusive input total and cannot exceed it; if two individually plausible disjoint allocations sum above input, both allocations are unavailable. This validation also applies to explicitly migrated history, without changing the original event. Do not add cache categories again to input totals.

Reporting classes derive from retained accounting evidence, never current tariffs:

| Basis | Class |
| --- | --- |
| manifest_pricing / realtime_modality_usage / realtime_input_transcription_usage | calculated |
| policy_fixed | fixed |
| policy_fixed with a producer-captured upstream estimate | estimated |
| request_character_estimate / manifest_reservation | estimated |
| manifest_rate_upper_bound / realtime_full_context_bound | upper_bound |
| unpriced_* with a validated positive `reporting_known_cost_micros` component | partial |
| none with recorded zero | no_charge |
| unpriced / fallback / unrecognized or contradictory evidence | unknown |

A positive recorded debit under `unpriced_*` is not proof of a known price: a hard-budget Anthropic served-tier failure can retain the original reservation. Only an explicit producer-captured `reporting_known_cost_micros` establishes a measured token/tool component. The marker must be a safe integer greater than zero and no larger than the actual charged micros; partial reporting uses that component, not the whole debit. Reservation bounds, fixed tariffs, fallback charges and character estimates never establish this marker. Noncanonical `partial` / `partial_usage` labels alone are unknown. Legacy positive unpriced rows without the marker stay unknown; migration does not guess whether they were soft-mode partial charges. An explicitly captured reporting-only estimate may classify otherwise unknown evidence as estimated only when actual charged micros are exactly zero. Its calculation uses the frozen admission price card and carries no budget authority.

A policy `requestCostMicros` tariff still settles the debit (`actual_cost_micros`, `cost_basis=policy_fixed`). When the call reports billable tokens and the routed model has a token card, the producer also records the upstream token cost at that frozen card in `reporting_estimated_cost_micros`. Its reason starts with `upstream`: `upstream_manifest_rate`, `upstream_published_upper_bound_rate` for upper-bound cards, or `upstream;<reason>` when a served tier or cache-write counter is unreported and the existing maximum-rate allocation applies. The row reports as `estimated` with that upstream amount, while `recordedChargeMicros` keeps the tariff, so provider/key/model groups show upstream spend beside the recorded charge. Hosted tool and request fees are not token categories and are excluded. Image/audio/music/speech generation, non-token cards, unpriced Claude modifiers, unresolved Gemini tiers and search/Realtime events record no estimate and stay `fixed`. Fixed-tariff rows written before this producer have no estimate and remain `fixed`; nothing is repriced.

Report cells fold this SQL classifier. A release whose classifier differs drops and refolds the cells it finds from the canonical ledger (upgrade and rollback alike). Reads stay exact on the raw plan meanwhile.

A projection row that this classifier reports as an upstream estimate for a `policy_fixed` event is stored with projection format 3; every other row keeps format 2. Releases that only know format 2 therefore stop trusting a projection that holds such rows and read the canonical ledger with their own classifier. During a gradual rollout or queue drain, a previous release can still project an estimate-bearing fixed-tariff event as plain `fixed`. To recover, a ledger that finds report cells defined by another classifier pins its existing canonical rows in `usage_report_projection_repair` and invalidates all open cuts by changing the visibility epoch, so their continuations restart. Each alarm step then checks 2,000 pinned rows and re-projects, from the canonical event, any projection row still classed `fixed` whose event carries an estimate. Until the repair completes, reports and activity read the retained ledger. The repair never writes canonical events, debits or reservations, and needs no operator step. Explicit historical migration treats format 3 as current. Historical migration does not invent estimates or reprice events. Unknown detail has `reportingCostMicros=null`; the cost summary zero accumulator for unknown is **not** a free-price claim. `recordedChargeMicros` preserves the original debit separately; neither projection nor migration changes `actual_cost_micros`, reservations or enforcement. Never sum unknown/estimated/upper-bound values into an unlabeled invoice total.

Lanes: subscription → subscription; api_key/environment → api; missing/unrecognized → unattributed. Subscription reporting values are not assertions about a provider subscription invoice. Credential handles, raw secrets, prompts/completions, session/agent/project IDs, trace IDs and retained-content references are never copied into detail. Only the explicit shared allowlist is returned.

## Explicit historical migration (no automatic production backfill)

**Rollout status.** Shards created empty after deploy read the typed projection immediately. Existing non-empty shards keep using the indexed canonical read-through until their history is projected, and no supported production path for that projection ships here: the offline tool below does not operate on a live Durable Object. In local synthetic measurements (40,000 owned events), a 30-day read-through report took about 498 ms versus 372 ms for the legacy snapshot (~34% slower) and 148 ms once projected; seven-day reads took about 118 ms. Before rolling out to existing users, a supported projection migration path and its performance qualification need separate authorization.

Deploying creates an empty reporting projection and a fixed historical watermark; new events atomically insert ledger payload plus projection under the same event ID while the projection is verified or a migration round is open (otherwise only the ledger row is written; see **Unread projection** below). Duplicates preserve the first payload. New empty shards initialize `projectionComplete=true` because there is no historical work to recover. Existing baseline history remains immediately visible **before any migration apply**, using the indexed read-only canonical fallback. `projectionComplete` reports only the explicit migration watermark; `historySource` is `retained_ledger` while any consulted shard needs that fallback, otherwise `projection`. `historyComplete` reports actual retained coverage rather than projection progress: the indexed shipped baseline retains complete owner attribution and reports true through cutover. Very old pre-attribution shards with unfinished attribution remain conservatively incomplete; these reads never scan globally to recover aliases or claim unattributed rows using today’s credentials. Hold rollout/cutover for such shards until the pre-existing owner-attribution index is ready: do not treat partial attribution as a successful upgrade, or silently initiate another backfill. Once explicit reporting migration completes, the typed projected source covers the retained history. Migration progress alone must not cause a blank personal-history regression. Reads, alarms, startup and the older attribution backfill never populate historical reporting rows. The older attribution mechanism remains unchanged for compatibility.

The supplied tool is **offline/internal only**, has no network or production credentials and exposes no public mutation endpoint. Use an independently approved local/backup SQLite ledger database; do not directly edit a live workerd database. First inspect a dry-run:

    node scripts/usage-report-migrate.mjs --database <offline-ledger.sqlite> --batch-size 500

Default dry-run opens SQLite read-only, projects at most 500 retained event metadata records in memory, emits only counts/watermarks and per-lane/per-class `effects` (calls, `proposedReportingMicros`, `recordedChargeMicros`), and changes neither schema nor progress. `--after-rowid N` can preview the next dry-run batch. Batches are bounded to 1..2000. Unknown proposed reporting amounts are null, never a free-price claim; raw debit sums stay separate from proposed reporting sums. No payload or identity is printed.

After separate operator approval of the exact database and write operation:

    node scripts/usage-report-migrate.mjs --database <offline-ledger.sqlite> --batch-size 500 --apply

A completed projection from an older report format is not a current-format completion. Dry-run previews a bounded rebuild without changing schema or watermarks; explicit apply reopens the existing migration at the start and resumes bounded batches. Reads keep using retained-ledger fallback until the rebuilt projection qualifies. Canonical history and accounting remain unchanged.

Run another explicit apply batch until `complete=true`. Apply resumes the saved watermark, never accepts a caller override for it, and atomically inserts reporting rows plus progress. A crash/failure rolls both back. It writes only reporting metadata, reporting indexes/triggers and migration/coverage state. It never changes original event JSON, actual cost, budgets or pricing metadata. Only retained metadata is eligible. Recovery/import to a running service is intentionally not automated by this tool; follow that service's approved maintenance/restore procedure. Production migration requires separately authorized private in-runtime tooling using `migrateUsageReportShard(env, { tenantId, policyId }, options)` (private Durable Object binding transport) or the underlying `migrateUsageReport(sql, transaction, options)` helper, not a new public route. The private binding operation also defaults to dry-run; no public Worker path forwards to it.

## Complete reports at volume: report cells

Complete reports (`intent=summary|browse|export`, admin and personal) read pre-aggregated quarter-hour **report cells** instead of classifying every retained row. Cells are derived, optional state in each usage shard (`usage_report_cells`, keyed by slot, user, key, model, provider, status, lane and cost class) holding the same retained-ledger SQL twin counters the raw path computes. Cells fold the canonical ledger, which a verified projection mirrors row for row, so retained-ledger and projection cuts both use them.

- **Folding.** Only the ledger alarm writes cells. It picks a target (the newest rowid) and folds rows up to it, 2,000 per batch, once the target is one cut TTL (15 minutes) old on the shard's persisted clock. Every cut still valid then was created after the target, so folded rows are always visible to it; rows above the folded rowid are read raw. Historical rows fold the same way after an upgrade. Folding waits for attribution backfill.
- **Storage pressure.** At 8 GiB a compact cache can still fold. Net logical growth over 64 MiB under pressure pauses folding until the database falls to 7.75 GiB. The separate 9.25 GiB emergency cutoff pauses until 9 GiB, unless the stricter growth limit applies. Reclamation fences partial cells and drains them in batches. Rebuilding the cache resets its byte count, not the saved restart threshold. See [the storage policy](../worker/usage-report-cells.ts).
- **Changes to folded rows.** Ordinary in-range deletes, updates and inserts that reuse a targeted rowid invalidate the cache. The next alarm rebuilds it. Expiration below the cut floor leaves the cache valid; the alarm prunes expired slots. During normal tier compaction with healthy cells, the alarm temporarily replaces the delete trigger inside the transaction. It subtracts each transferred row’s folded contribution, removes empty cells, and restores the ordinary trigger. Unfolded rows have no cached contribution to subtract. Emergency startup can invalidate the cache and let maintenance rebuild it.
- **Reads.** Day reports combine three disjoint inputs: healthy report cells for whole slots, retained rows for range edges and the unfolded tail, and permanent quarter-hour totals for compacted events. Without usable cells, the reader combines retained rows or their verified projection with the permanent quarters. Compacted events are assigned by slot start. Totals above `MAX_SAFE_INTEGER` are unavailable as before.
- **Work accounting.** Capture/preflight for reports negotiate a plan (`cells` or `raw`) inside the shard allowance; pages execute and echo it. Measurements count rows the scan actually visits; when the cells plan's raw part is large (the unfolded tail while cells catch up), the raw plan is measured too and runs instead when it reads fewer raw rows and no more bytes. On a retained-ledger cut, while the unfolded rowid span exceeds the steady-state lag (25,000 rows), the scoped raw range is measured first, while it stays within that lag and one shard's share of the classified-byte budget (8 MiB); rowid gaps can make the span wide while the real tail is small. A raw plan within both bounds is set against the cells plan's raw part, measured edges first and then the tail in growing rowid chunks without rescanning: the raw plan runs as soon as that part reads more rows and at least as many bytes, otherwise the full comparison above decides. Either way the probe visits no more than measuring both plans once, plus at most one lag of raw rows within 8 MiB. Every page is charged for both its measurement and its aggregation; allowances add bounded headroom for rows ingested, and fold batches landing, during the request. Peers without the extension keep the previous behavior.
- **Visibility.** Ingest drains the cut arrival log at the rate it fills; while it recovers from overflow, fresh reports return 503 `usage_unavailable/migration` ("still preparing"), as do day-grain reports over the raw limits while rows remain to fold (a report read wakes the fold).
- **Unread projection.** The projection is read only once its coverage is verified, and an explicit migration round re-projects every row it pins. On a shard whose history predates the projection (coverage never verified and no round in progress), nothing reads it: ingest stops extending it, and the alarm reclaims it 2,000 rows per step (logging `usage_report_projection_reclaimed` with the database size when done). It held about a third of such a shard's storage and kept cells paused. The canonical ledger, rollups and cells are untouched; an older writer after rollback extends it again and the next alarm reclaims that too; the explicit migration still rebuilds it.

On a fully projected shard, day reports can use healthy cells for aggregation without changing the pinned source for activity or export. The owner-scoped projection is measured first. The measurement charges the byte widths of the projected scalar columns (including all text and a conservative fixed record/numeric allowance), not the detail JSON that only Activity/export read. Small reads can stay on projection; if a shard has a modest unfolded tail, an indexed prefix can prove the entire cells plan cheaper without measuring the rest of the projection. A prefix is never a result or a budget for a raw scan. Rejected probes count. For retained cells, every unfolded row visited is still charged, but out-of-scope rows are charged for the ownership/time predicates, not for JSON the classifier never touches. The row, byte, cumulative visit, page, and duration caps still apply. Fully unfolded, nonprojected history may still require asynchronous folding before it fits. Minute grain is raw (at most 24 hours). Exports above 50,000 events still fail.

Activity pages do not use cells. The service resolves the cut and cursor first and measures a descending owner/time/ID index seek from that position. Each shard stops after a visible matching lookahead or actual exhaustion. With filters, it first measures candidate metadata lengths, then applies the same projected filters or retained SQL normalizer to bounded batches (up to 512 candidates); it charges skipped/late rows too. Filtered preflights share the remaining request budget rather than classifying a full budget on every shard. Execution in a new transaction repeats the seek within the negotiated allowance. Only the selected page fetches detail. A sparse filter can still exceed the budget before proving exhaustion; it returns unavailable, not a partial page or a false end cursor. Older peers keep the full-range preflight until upgraded.

Limits still apply to the aggregate itself. A shard whose 30-day range needs more than 1,000,000 cells (about 350 distinct user/key/model/status/lane/class tuples per quarter hour) returns 422 for that range.

## Local verification and benchmark hooks

    pnpm exec tsc -p worker/tsconfig.json --noEmit
    node --test worker/test/usage-report.test.mjs worker/test/usage-report-runtime.test.mjs worker/test/usage-report-migrate.test.mjs worker/test/usage-report-transition.test.mjs

`worker/test/usage-report-fixture.mjs` exports `usageReportFixture` (in-memory Node SQLite, synthetic-only metadata), query/ingest/migrate/report/events helpers and SQL query capture. `queryUsageReport`, `queryUsageEvents`, `parseUsageReportQuery`, `mergeUsageReports` and `mapUsageShards` are exported for repeatable cardinality/EXPLAIN/timing harnesses. Benchmark both immediate baseline-to-candidate read-through **before any apply** and the fully projected typed path after separately explicit local migration. Include owner cardinality, non-owner cardinality, selected range, dimensions, result count, cold/warm timing and index-plan evidence. Do not benchmark historical JSON migration as report latency. `worker/test/usage-report-transition.test.mjs` proves an indexed owner/time SEARCH, a single canonical owner scan unaffected by 12,000 non-owner rows (including malformed unrelated JSON), bounded selected raw event pages, sparse-projection exact-once behavior, and SQL/JavaScript projection parity across cost classes and invalid/missing token counters.
