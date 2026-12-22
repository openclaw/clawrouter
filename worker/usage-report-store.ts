import type { UsageGroupIdentity, CompleteUsageEvent } from "../shared/usage-report.ts";
import { completeUsageLimits, reportCellSlotMs, completeUsageBuckets, validateCompleteUsageQuery, usageJsonBytes, capacity, invalidSource, exact, boundedText, type UsageShardInput, type UsageShardResult, type UsageCandidateSize, type UsageGroupPage, type CompleteAggregateRow, type UsageReportQuery, type UsageReportMigrationEffect, type UsageReportMigrationOptions, type UsageAggregateRow, type UsageReportHistory, type UsageReportShard, type UsageEventPosition } from "./usage-report-protocol.ts";
import { checkAggregate, fitsShard as fits, usageCostClasses, usageCostLanes } from "./usage-report-protocol.ts";
import { ensureUsageVisibility, captureUsageVisibility, validateUsageVisibility, maintainUsageVisibility } from "./usage-report-visibility.ts";
import { UsageVisibilityError, type UsageVisibilityCut } from "./usage-report-protocol.ts";
import type { PersonalUsageEvent, UsageReportRange } from "../shared/usage-report.ts";
import type { UsageEvent } from "./types.ts";
import { normalizeEmail } from "./utils.ts";
import { usageTierActive } from "./usage-tier-policy.ts";
import { reportDayMs, reportRetentionMs } from "./usage-report-range.ts";
import { reportingCost, recordedAccountingAmount, usageCounter as counter } from "./usage-report-cost.ts";
import { utilityFormats, twinCte, twinOwnedColumns, reportCounters } from "./usage-report-twin.ts";
import { cellDim, cellPauseReason, usableCells } from "./usage-report-cells.ts";
export { reportingCost } from "./usage-report-cost.ts";

export interface ReportSql { exec(query: string, ...bindings: Array<string | number | null>): Iterable<Record<string, unknown>>; readonly databaseSize?: number }
const text = (v: unknown): string | null => typeof v === "string" ? v : null;
const subsetCounter = (v: unknown, inclusive: number | null): number | null => {
  const value = counter(v);
  return value !== null && inclusive !== null && value <= inclusive ? value : null;
};

export function projectUsageEvent(event: UsageEvent): PersonalUsageEvent {
  const cost = reportingCost(event);
  const inputTokens = counter(event.input_tokens), outputTokens = counter(event.output_tokens);
  let cachedInputTokens = subsetCounter(event.cached_input_tokens, inputTokens);
  let cacheWriteInputTokens = subsetCounter(event.cache_write_input_tokens, inputTokens);
  // Cache read/write allocations are disjoint subsets of inclusive input. If
  // they conflict, neither allocation is established. Raw ledger evidence stays intact.
  if (cachedInputTokens !== null && cacheWriteInputTokens !== null && cachedInputTokens > inputTokens! - cacheWriteInputTokens) { cachedInputTokens = null; cacheWriteInputTokens = null; }
  const reasoningOutputTokens = subsetCounter(event.reasoning_output_tokens, outputTokens);
  // This literal is the detail allowlist. Never spread raw UsageEvent here.
  return { id: event.id, occurredAt: event.occurred_at_ms, provider: event.provider, model: text(event.model), keyId: text(event.credential_id),
    capability: text(event.capability) ?? "unknown", callKind: utilityFormats.has(event.request_format ?? "") || event.request_format === "anthropic.messages" && event.capability === "llm.count_tokens" ? "utility" : "generation",
    status: event.status, statusCode: counter(event.status_code), durationMs: counter(event.duration_ms),
    inputTokens, outputTokens, cachedInputTokens, cacheWriteInputTokens, reasoningOutputTokens,
    lane: cost.lane, costClass: cost.costClass, reportingCostMicros: cost.amount, estimateReason: cost.costClass === "estimated" ? text(event.reporting_estimate_reason) : null, recordedChargeMicros: recordedAccountingAmount(event),
    costBasis: text(event.cost_basis), pricingRef: text(event.pricing_ref), requestedTier: text(event.requested_service_tier), servedTier: text(event.served_service_tier),
    compoundRequestId: text(event.compound_request_id), compoundStage: text(event.compound_request_stage) };
}

export function ensureUsageReportSchema(sql: ReportSql): void {
  ensureUsageVisibility(sql);
  sql.exec(
    "CREATE TABLE IF NOT EXISTS usage_report_events (id TEXT PRIMARY KEY, occurred_at_ms INTEGER NOT NULL, tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, principal_key TEXT, provider TEXT NOT NULL, model TEXT, key_id TEXT, status TEXT NOT NULL, call_kind TEXT NOT NULL, input_tokens INTEGER, output_tokens INTEGER, cached_input_tokens INTEGER, cache_write_input_tokens INTEGER, reasoning_output_tokens INTEGER, lane TEXT NOT NULL, cost_class TEXT NOT NULL, reporting_cost_micros INTEGER, detail_json TEXT NOT NULL)");
  const columns = new Set([...sql.exec("PRAGMA table_info(usage_report_events)")].map(row => row.name));
  if (!columns.has("recorded_charge_micros")) sql.exec("ALTER TABLE usage_report_events ADD COLUMN recorded_charge_micros INTEGER");
  if (!columns.has("report_format_version")) sql.exec("ALTER TABLE usage_report_events ADD COLUMN report_format_version INTEGER DEFAULT 0");
  sql.exec("CREATE INDEX IF NOT EXISTS usage_report_old_format ON usage_report_events (report_format_version) WHERE report_format_version IS NULL OR report_format_version != 2");
  sql.exec("CREATE INDEX IF NOT EXISTS usage_report_owner_range ON usage_report_events (tenant_id, policy_id, principal_key, occurred_at_ms DESC, id DESC)");
  // The owner index cannot time-bound an all-principal scan. Canonical legacy
  // indexes also sort equal-time IDs; these private paths have measured plans.
  sql.exec("CREATE INDEX IF NOT EXISTS usage_report_scope_range ON usage_report_events (tenant_id, policy_id, occurred_at_ms DESC, id DESC)");
  sql.exec("CREATE INDEX IF NOT EXISTS usage_events_report_scope ON usage_events (policy_id, occurred_at_ms DESC, id DESC)");
  sql.exec("CREATE INDEX IF NOT EXISTS usage_events_report_owner ON usage_events (policy_id, principal_key, occurred_at_ms DESC, id DESC)");
  sql.exec("CREATE INDEX IF NOT EXISTS usage_report_retention ON usage_report_events (occurred_at_ms)");
  // A release change re-projects estimate-bearing fixed-tariff rows an earlier release classified as plain fixed.
  sql.exec("CREATE TABLE IF NOT EXISTS usage_report_projection_repair (id INTEGER PRIMARY KEY CHECK (id = 1), last_rowid INTEGER NOT NULL, upper_rowid INTEGER NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS usage_report_migration (id INTEGER PRIMARY KEY CHECK (id = 1), last_rowid INTEGER NOT NULL, upper_rowid INTEGER NOT NULL, complete INTEGER NOT NULL)");
  // No historical projection here or in alarms/reads. Empty shards have no history to recover;
  // preexisting ledger history uses bounded read-through until explicit operator apply.
  if (![...sql.exec("SELECT id FROM usage_report_migration WHERE id = 1")].length) sql.exec("INSERT INTO usage_report_migration SELECT 1, 0, COALESCE(MAX(rowid), 0), CASE WHEN COALESCE(MAX(rowid), 0) = 0 THEN 1 ELSE 0 END FROM usage_events");
  // Persistent across old-writer rollback. A saved complete marker predating these
  // triggers proves nothing: only a truly empty canonical AND projection starts trusted.
  // Never derive coverage from MAX(rowid)/counts: retention permits rowid reuse.
  sql.exec("CREATE TABLE IF NOT EXISTS usage_report_coverage (id INTEGER PRIMARY KEY CHECK (id = 1), generation INTEGER NOT NULL CHECK (generation BETWEEN 0 AND 9007199254740991), verified_generation INTEGER NOT NULL, round_generation INTEGER NOT NULL)");
  sql.exec("INSERT OR IGNORE INTO usage_report_coverage SELECT 1, 0, CASE WHEN NOT EXISTS (SELECT 1 FROM usage_events LIMIT 1) AND NOT EXISTS (SELECT 1 FROM usage_report_events LIMIT 1) THEN 0 ELSE -1 END, -1");
  sql.exec("CREATE TRIGGER IF NOT EXISTS usage_report_canonical_insert AFTER INSERT ON usage_events BEGIN UPDATE usage_report_coverage SET generation = generation + 1 WHERE id = 1; END");
  sql.exec("CREATE TRIGGER IF NOT EXISTS usage_report_canonical_delete AFTER DELETE ON usage_events BEGIN DELETE FROM usage_report_events WHERE id = OLD.id; UPDATE usage_report_coverage SET generation = generation + 1 WHERE id = 1; END");
  sql.exec("CREATE TRIGGER IF NOT EXISTS usage_report_canonical_update AFTER UPDATE ON usage_events BEGIN DELETE FROM usage_report_events WHERE id = OLD.id; UPDATE usage_report_coverage SET generation = generation + 1 WHERE id = 1; END");
}
/** Must run INSIDE the caller's synchronous transaction, around paired canonical /
 * projection writes only. Advance acknowledgements only if already current; a
 * new successful ingest/retention pass must never erase an older writer's gap.
 * No persistent bypass flag: crashes roll back both writes and acknowledgements. */
export function withUsageReportPair(sql: ReportSql, write: () => void): void {
  const generation = Number([...sql.exec("SELECT generation FROM usage_report_coverage WHERE id = 1")][0].generation);
  write();
  sql.exec("UPDATE usage_report_coverage SET verified_generation = CASE WHEN verified_generation = ? THEN generation ELSE verified_generation END, round_generation = CASE WHEN round_generation = ? THEN generation ELSE round_generation END WHERE id = 1", generation, generation);
}
export function insertUsageReportEvent(sql: ReportSql, event: UsageEvent): boolean {
  return insertProjectedUsageReportEvent(sql, event, projectUsageEvent(event));
}
// Format 3 marks a fixed-tariff row this classifier reports as an upstream estimate. Releases that
// only know format 2 stop trusting the projection and read the canonical ledger with their own classifier.
const projectedFormat = (event: UsageEvent, detail: PersonalUsageEvent) => event.cost_basis === "policy_fixed" && detail.costClass === "estimated" ? 3 : 2;
// The partial index holds every row not in format 2; each probe is one index range seek, never a scan of format-3 rows.
function unknownProjectionFormat(sql: ReportSql): boolean {
  return ["report_format_version IS NULL", "report_format_version < 2", "report_format_version > 3"].some(range => [...sql.exec(
    "SELECT 1 FROM usage_report_events INDEXED BY usage_report_old_format WHERE (report_format_version IS NULL OR report_format_version != 2) AND " + range + " LIMIT 1")].length > 0);
}
function insertProjectedUsageReportEvent(sql: ReportSql, event: UsageEvent, detail: PersonalUsageEvent): boolean {
  const inserted = [...sql.exec("INSERT OR IGNORE INTO usage_report_events (id, occurred_at_ms, tenant_id, policy_id, principal_key, provider, model, key_id, status, call_kind, input_tokens, output_tokens, cached_input_tokens, cache_write_input_tokens, reasoning_output_tokens, lane, cost_class, reporting_cost_micros, detail_json, recorded_charge_micros, report_format_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    detail.id, detail.occurredAt, event.tenant_id, event.policy_id || event.key_id, typeof event.principal_id === "string" ? normalizeEmail(event.principal_id) : null, detail.provider, detail.model, detail.keyId, detail.status, detail.callKind,
    detail.inputTokens, detail.outputTokens, detail.cachedInputTokens, detail.cacheWriteInputTokens, detail.reasoningOutputTokens, detail.lane, detail.costClass, detail.reportingCostMicros, JSON.stringify(detail), detail.recordedChargeMicros, projectedFormat(event, detail))];
  return inserted[0]?.id === event.id;
}
/** Projection progress is not retained-history coverage. No read mutates either watermark. */
export function usageReportProjectionComplete(sql: ReportSql): boolean { return [...sql.exec("SELECT migration.complete FROM usage_report_migration AS migration JOIN usage_report_coverage AS coverage ON coverage.id = migration.id WHERE migration.id = 1 AND coverage.verified_generation = coverage.generation")][0]?.complete === 1; }
/** Reads trust the projection only once its coverage is verified, and a migration round re-projects every row it pins
 * (a new round starts from rowid 0). A projection neither verified nor in a current round is never read: writers skip
 * it and the alarm reclaims it, so history that predates it does not keep a second, unread copy of the ledger. */
export function usageReportProjectionLive(sql: ReportSql): boolean {
  return [...sql.exec("SELECT 1 FROM usage_report_coverage WHERE id = 1 AND (verified_generation = generation OR round_generation = generation)")].length > 0;
}
/** Scheduling check (no writes): an unread projection still holds rows. */
export function usageReportProjectionReclaimDue(sql: ReportSql): boolean {
  return !usageReportProjectionLive(sql) && [...sql.exec("SELECT 1 FROM usage_report_events LIMIT 1")].length > 0;
}
/** One bounded alarm step; caller owns the transaction. Deletes up to 2,000 rows of an unread projection.
 * Returns 'idle' (nothing to reclaim), 'more' (rows remain) or 'done' (this step removed the last rows). */
export function reclaimUsageReportProjection(sql: ReportSql): 'idle' | 'more' | 'done' {
  if (!usageReportProjectionReclaimDue(sql)) return 'idle';
  sql.exec("DELETE FROM usage_report_events WHERE rowid IN (SELECT rowid FROM usage_report_events ORDER BY rowid LIMIT 2000)");
  return [...sql.exec("SELECT 1 FROM usage_report_events LIMIT 1")].length ? 'more' : 'done';
}
/** Caller owns the transaction. Runs after another release served this shard: its classifier may have projected a
 * fixed-tariff event that carries an upstream estimate as plain fixed. Pins the canonical rows written so far;
 * later rows are projected by this release. Reads use the retained ledger until the repair completes. Cuts opened
 * under the other classifier restart, so no continuation mixes its costs with this one's. */
export function armUsageReportProjectionRepair(sql: ReportSql): void {
  sql.exec("INSERT OR REPLACE INTO usage_report_projection_repair SELECT 1, 0, COALESCE(MAX(rowid), 0) FROM usage_events");
  sql.exec("UPDATE usage_report_visibility SET epoch = lower(hex(randomblob(16))) WHERE id = 1");
}
export function usageReportProjectionRepairDue(sql: ReportSql): boolean {
  return [...sql.exec("SELECT 1 FROM usage_report_projection_repair WHERE id = 1 AND last_rowid < upper_rowid")].length > 0;
}
/** One bounded alarm step; caller owns the transaction. Re-projects, from canonical events, existing projection rows
 * in the next 2,000 pinned ledger rows whose classification changed. Canonical events and debits are never written.
 * An unread projection is reclaimed instead, so its repair just ends. */
export function repairUsageReportProjection(sql: ReportSql): 'idle' | 'more' | 'done' {
  if (!usageReportProjectionRepairDue(sql)) return 'idle';
  const state = [...sql.exec("SELECT last_rowid, upper_rowid FROM usage_report_projection_repair WHERE id = 1")][0];
  const last = Number(state.last_rowid), upper = Number(state.upper_rowid);
  const page = usageReportProjectionLive(sql) ? [...sql.exec("SELECT MAX(rowid) AS last, COUNT(*) AS n FROM (SELECT rowid FROM usage_events WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT 2000)", last, upper)][0] : undefined;
  const upto = !page || Number(page.n) < 2000 ? upper : Number(page.last);
  if (page) for (const row of [...sql.exec("SELECT ledger.event_json FROM usage_events AS ledger JOIN usage_report_events AS report ON report.id = ledger.id WHERE ledger.rowid > ? AND ledger.rowid <= ? AND report.cost_class = 'fixed' AND json_extract(ledger.event_json, '$.cost_basis') = 'policy_fixed' AND json_extract(ledger.event_json, '$.reporting_estimated_cost_micros') IS NOT NULL", last, upto)]) {
    const event = JSON.parse(String(row.event_json)) as UsageEvent, detail = projectUsageEvent(event);
    if (detail.costClass === "fixed") continue;
    sql.exec("DELETE FROM usage_report_events WHERE id = ?", event.id);
    if (!insertProjectedUsageReportEvent(sql, event, detail)) throw new Error("reporting repair did not confirm projection");
  }
  sql.exec("UPDATE usage_report_projection_repair SET last_rowid = ? WHERE id = 1", upto);
  return upto < upper ? 'more' : 'done';
}
function reportHistory(sql: ReportSql, cut?: UsageVisibilityCut) {
  const qualified = usageReportProjectionComplete(sql) && !unknownProjectionFormat(sql) && !usageReportProjectionRepairDue(sql);
  if (cut?.source === "projection" && !qualified) throw new UsageVisibilityError("restart", "source");
  const projectionComplete = cut ? cut.source === "projection" : qualified;
  const historyComplete = projectionComplete || [...sql.exec("SELECT complete FROM usage_attribution_migration WHERE id = 1")][0]?.complete === 1;
  return { projectionComplete, historyComplete, historySource: projectionComplete ? "projection" as const : "retained_ledger" as const };
}
/** Caller keeps capture/query/validation inside the shard's synchronous transaction. */
export function openUsageReportCut(sql: ReportSql, from: number, now = Date.now()): UsageVisibilityCut {
  return captureUsageVisibility(sql, reportHistory(sql).historySource, from, now);
}
function visibilityWhere(cut: UsageVisibilityCut | undefined, table: string) {
  return cut ? " AND NOT EXISTS (SELECT 1 FROM usage_report_arrivals AS arrival WHERE arrival.id = " + table + ".id AND arrival.seq > " + cut.seq + ")" : "";
}
/** Internal/offline only. Default dry-run does not initialize or update any schema/state.
 * A round pins both an upper rowid and a coverage generation. Unpaired changes
 * restart at zero with a fresh bound (including reused rowids below the cursor).
 * Paired current-writer inserts do not widen or restart an interrupted round.
 * Apply reads/writes in one transaction; it never mutates canonical history. */
export function migrateUsageReport(sql: ReportSql, transaction: (fn: () => void) => void, options: UsageReportMigrationOptions = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options) || options.apply !== undefined && typeof options.apply !== "boolean") throw new Error("apply must be an explicit boolean");
  if (options.now !== undefined && (!Number.isSafeInteger(options.now) || options.now < 0)) throw new Error("invalid migration time");
  if (options.apply && options.afterRowid !== undefined) throw new Error("apply resumes its persisted watermark");
  const batchSize = options.batchSize ?? 500, cutoff = (options.now ?? Date.now()) - reportRetentionMs;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 2000) throw new Error("batchSize must be 1..2000");
  const run = () => {
    if (options.apply) ensureUsageReportSchema(sql);
    const tables = new Set([...sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('usage_report_migration', 'usage_report_coverage', 'usage_report_events')")].map(row => row.name));
    const saved = tables.has("usage_report_migration") ? [...sql.exec("SELECT last_rowid, upper_rowid, complete FROM usage_report_migration WHERE id = 1")][0] : undefined;
    const coverage = tables.has("usage_report_coverage") ? [...sql.exec("SELECT generation, verified_generation, round_generation FROM usage_report_coverage WHERE id = 1")][0] : undefined;
    // Dry-run also accepts the pre-format schema without altering it. A saved
    // completion/coverage pair cannot certify obsolete projected metadata.
    const hasFormat = tables.has("usage_report_events") && [...sql.exec("PRAGMA table_info(usage_report_events)")].some(row => row.name === "report_format_version");
    const obsoleteFormat = tables.has("usage_report_events") && (hasFormat ? unknownProjectionFormat(sql) : [...sql.exec("SELECT 1 FROM usage_report_events LIMIT 1")].length > 0);
    const previouslyComplete = saved?.complete === 1 && coverage !== undefined && coverage.verified_generation === coverage.generation && !obsoleteFormat;
    // Old writers may have acknowledged a prefix (or paired rows beyond the
    // pinned upper bound) in the old format. Reopen those, not obsolete rows
    // still ahead inside a current round: resetting those would never finish.
    const obsoleteOutsideRound = obsoleteFormat && saved !== undefined && [...sql.exec(
      "SELECT 1 FROM usage_report_events AS report" + (hasFormat ? " INDEXED BY usage_report_old_format" : "") + " JOIN usage_events AS ledger ON ledger.id = report.id WHERE " +
      (hasFormat ? "(report.report_format_version IS NULL OR report.report_format_version != 2) AND (report.report_format_version IS NULL OR report.report_format_version < 2 OR report.report_format_version > 3) AND " : "") + "(ledger.rowid <= ? OR ledger.rowid > ?) LIMIT 1", Number(saved.last_rowid), Number(saved.upper_rowid))].length > 0;
    const freshRound = !previouslyComplete && (!coverage || coverage.round_generation !== coverage.generation || saved?.complete === 1 && obsoleteFormat || obsoleteOutsideRound);
    const upper = Number(freshRound || !saved ? [...sql.exec("SELECT COALESCE(MAX(rowid), 0) AS upper_rowid FROM usage_events")][0].upper_rowid : saved.upper_rowid);
    const last = Number(options.afterRowid ?? (freshRound ? 0 : saved?.last_rowid ?? 0));
    if (!Number.isSafeInteger(last) || last < 0 || last > upper || !Number.isSafeInteger(upper)) throw new Error("invalid migration watermark");
    const batch = previouslyComplete && options.afterRowid === undefined ? [] : [...sql.exec("SELECT rowid, id, occurred_at_ms, event_json FROM usage_events WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ?", last, upper, batchSize)];
    const next = Number(batch.at(-1)?.rowid ?? upper), scanned = batch.length < batchSize || next === upper;
    const projected = batch.filter(row => Number(row.occurred_at_ms) >= cutoff).map(row => { const event = JSON.parse(String(row.event_json)) as UsageEvent; return { event, detail: projectUsageEvent(event) }; });
    // Explicit migration only: prune pre-trigger orphan/expired metadata, at most
    // one batch of deletes. Never perform this anti-join on a reporting read.
    const obsolete = !previouslyComplete && scanned && tables.has("usage_report_events") ? [...sql.exec("SELECT report.id FROM usage_report_events AS report LEFT JOIN usage_events AS ledger ON ledger.id = report.id WHERE ledger.id IS NULL OR report.occurred_at_ms < ? ORDER BY report.id LIMIT ?", cutoff, batchSize)] : [];
    const complete = scanned && obsolete.length < batchSize;
    const effects = new Map<string, UsageReportMigrationEffect>();
    for (const { detail } of projected) {
      const key = detail.lane + ":" + detail.costClass;
      const effect = effects.get(key) ?? { lane: detail.lane, costClass: detail.costClass, calls: 0, proposedReportingMicros: detail.reportingCostMicros === null ? null : 0, recordedChargeMicros: 0 };
      effect.calls++; effect.recordedChargeMicros += detail.recordedChargeMicros ?? 0;
      if (effect.proposedReportingMicros !== null) effect.proposedReportingMicros += detail.reportingCostMicros ?? 0;
      if (!Number.isSafeInteger(effect.recordedChargeMicros) || effect.proposedReportingMicros !== null && !Number.isSafeInteger(effect.proposedReportingMicros)) throw new Error("migration effect exceeds exact numeric bounds");
      effects.set(key, effect);
    }
    if (options.apply) {
      // Refresh, not INSERT OR IGNORE over unverified pre-trigger metadata. Also
      // remove projections for expired canonical rows without parsing their JSON.
      for (const row of obsolete) sql.exec("DELETE FROM usage_report_events WHERE id = ?", String(row.id));
      for (const row of batch) sql.exec("DELETE FROM usage_report_events WHERE id = ?", String(row.id));
      for (const { event, detail } of projected) if (!insertProjectedUsageReportEvent(sql, event, detail)) throw new Error("reporting migration did not confirm projection");
      sql.exec("UPDATE usage_report_migration SET last_rowid = ?, upper_rowid = ?, complete = ? WHERE id = 1", next, upper, complete ? 1 : 0);
      sql.exec("UPDATE usage_report_coverage SET round_generation = generation, verified_generation = CASE WHEN ? = 1 THEN generation ELSE verified_generation END WHERE id = 1", complete ? 1 : 0);
    }
    return { dryRun: !options.apply, examined: batch.length, projected: projected.length, lastRowid: next, upperRowid: upper, complete, previouslyComplete, effects: [...effects.values()].sort((a, b) => a.lane < b.lane ? -1 : a.lane > b.lane ? 1 : a.costClass < b.costClass ? -1 : a.costClass > b.costClass ? 1 : 0) };
  };
  if (!options.apply) return run();
  let result: ReturnType<typeof run> | undefined;
  transaction(() => { result = run(); });
  return result!;
}

// Use the same per-row contributions as complete reports and folded cells.
// Nonnegative TOTAL is exact through MAX_SAFE_INTEGER; reject larger results.
const metricSql = reportCounters.map(([name]) => `TOTAL("${name}") AS "${name}"`).join(", ");
const counterColumns = (alias: string) => reportCounters.map(([name]) => alias + '"' + name + '"').join(', ');
const reportDimensions = ['principal_key', 'key_id', 'model', 'provider', 'lane', 'cost_class'];
const cellDimensions = reportDimensions.map(d => cellDim(d, 'c.')).join(', ');
function weightedRows(table: string, bucket: string) {
  return 'SELECT ' + reportDimensions.join(', ') + ', ' + bucket + ' AS bucket, ' + reportCounters.map(([name, expression]) => expression + ' AS "' + name + '"').join(', ') + ' FROM ' + table;
}
function dayBucket(buckets: UsageReportRange["buckets"], time = "occurred_at_ms") {
  if (!buckets.length) return "-1";
  return "CASE " + buckets.map((b, i) => `WHEN ${time} >= ${b.start} AND ${time} < ${b.end} THEN ${i}`).join(" ") + " ELSE -1 END";
}
const filterColumns = { model: "model", provider: "provider", key: "key_id", status: "status", costClass: "cost_class", lane: "lane" };
function reportFilters(query: UsageReportQuery, cells = false) {
  const terms: string[] = [], bindings: string[] = [];
  for (const [key, column] of Object.entries(filterColumns)) {
    const value = query.filters[key as keyof typeof filterColumns];
    // Nullable dimensions are stored as x'' in cells. Keep equality indexable.
    if (value === null) terms.push((cells ? cellDim(column, "c.") : column) + " IS NULL");
    else if (value !== undefined) {
      terms.push((cells ? "c." : "") + column + " = ?");
      bindings.push(value);
    }
  }
  return { terms, where: terms.join(" AND ") || "1", bindings };
}
export function reportWhere(query: UsageReportQuery) {
  const { from, to } = query.range;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from > to || to - from > reportRetentionMs) throw new Error("reporting SQL requires a bounded retained range of at most 30 days");
  const filters = reportFilters(query);
  return {
    where: ["tenant_id = ?", "policy_id = ?", ...(query.principal === undefined ? [] : ["principal_key = ?"]), "occurred_at_ms >= ?", "occurred_at_ms < ?", ...filters.terms].join(" AND "),
    bindings: [query.tenantId, query.policyId, ...(query.principal === undefined ? [] : [query.principal]), from, to, ...filters.bindings] as Array<string | number | null>,
  };
}

// The aggregate never fetches detail_json. Bound the width of the typed row
// it actually visits, including the scope/fence columns. Reserve 8 bytes per
// value for record overhead plus 8 for each numeric value (including NULL).
const aggregateText = ['model','provider','key_id','status','call_kind','lane','cost_class'];
const projectedText = ['id','tenant_id','policy_id','principal_key',...aggregateText];
const projectedNumbers = ['occurred_at_ms','input_tokens','output_tokens','cached_input_tokens','cache_write_input_tokens','reasoning_output_tokens','reporting_cost_micros','recorded_charge_micros'];
const byteLengths = (names: string[]) => names.map(name=>'COALESCE(length(CAST('+name+' AS BLOB)),0)').join(' + ');
const projectedAggregateBytes = 8 * (projectedText.length + 2 * projectedNumbers.length) + ' + ' + byteLengths(projectedText);
const scalarColumns = [...aggregateText,...projectedNumbers].join(', ');
// Keep the legacy owner/time index for personal reads. Complete reports use
// the tuple index shared with their measured event seeks.
function sourceNames(q: UsageReportQuery, source: UsageVisibilityCut["source"], legacy = false) {
  const scoped = q.principal !== undefined;
  if (source === "projection") return { table: "usage_report_events", detail: "detail_json", index: scoped ? "usage_report_owner_range" : "usage_report_scope_range" };
  const index = legacy ? (scoped ? "usage_events_policy_principal" : "usage_events_policy")
    : (scoped ? "usage_events_report_owner" : "usage_events_report_scope");
  return { table: "usage_events", detail: "event_json", index };
}
/** One canonical owner range, never a UNION with sparse projection rows.
 * Retained filters run on normalized scalars, after the indexed scope/fence. */
function sourceCte(query: UsageReportQuery, source: UsageVisibilityCut["source"], cut?: UsageVisibilityCut, legacy = false) {
  const n = sourceNames(query, source, legacy);
  const projected = source === "projection";
  const range = reportWhere(projected ? query : { ...query, filters: {} });
  const from = ` FROM ${n.table} INDEXED BY ${n.index} WHERE ${range.where}` + visibilityWhere(cut, n.table);
  const select = (legacy ? "" : "id, ") + "principal_key, " + scalarColumns;
  if (projected) return { cte: `filtered AS ${legacy ? "" : "NOT "}MATERIALIZED (SELECT ${select}${from})`, bindings: range.bindings };
  const filters = reportFilters(query);
  const twin = twinCte("SELECT " + twinOwnedColumns() + from);
  return { cte: twin + `, filtered AS MATERIALIZED (SELECT ${select} FROM source WHERE ${filters.where})`, bindings: [...range.bindings, ...filters.bindings] };
}
function quarterRange(q: UsageReportQuery, from = q.range.from, to = q.range.to) {
  const scope = q.principal === undefined ? [] : [q.principal];
  return {
    from: 'usage_quarters AS c WHERE c.tenant_id = ? AND c.policy_id = ?' + (scope.length ? ' AND c.principal_key = ?' : '') + ' AND c.slot_ms >= ? AND c.slot_ms < ?',
    bindings: [q.tenantId, q.policyId, ...scope, from, to],
  };
}
function quarterHistory(sql: ReportSql, q: UsageReportQuery, now: number, mode: 'day' | 'minute' | 'events', deferResolution = false) {
  if (q.range.from >= q.range.to) return { rows: 0, limited: false };
  const tables = new Set([...sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('usage_quarters', 'usage_tier_transition')")].map(r => r.name));
  if (!tables.has('usage_quarters')) return { rows: 0, limited: false };
  const active = q.range.from < now - reportDayMs && tables.has('usage_tier_transition') && usageTierActive(sql, now);
  if (mode === 'events' && active) return { rows: 0, limited: true };
  const detailStart = q.range.from < now - reportDayMs ? Math.floor(q.range.from / reportCellSlotMs) * reportCellSlotMs : q.range.from;
  const from = mode === 'day' ? q.range.from : detailStart;
  const range = quarterRange(q, from), limit = mode === 'events' ? 1 : completeUsageLimits.cellRows + 1;
  if (mode === 'minute') {
    const filters = reportFilters(q, true);
    const [probe] = [...sql.exec(`SELECT COUNT(*) AS n, MAX(matches) AS hit FROM
      (SELECT (c.last_ms >= ? AND c.first_ms < ? AND ${filters.where}) AS matches FROM ${range.from} LIMIT ${limit})`,
      q.range.from, q.range.to, ...filters.bindings, ...range.bindings)];
    exact(probe.n);
    if (probe.n > completeUsageLimits.cellRows) capacity();
    if (probe.hit === 1) {
      if (deferResolution) return { rows: 0, limited: active, probeRows: probe.n, resolutionPending: true };
      throw new UsageVisibilityError('unavailable', 'resolution');
    }
    return { rows: 0, limited: active, probeRows: probe.n };
  }
  const rows = [...sql.exec('SELECT COUNT(*) AS n FROM (SELECT 1 FROM ' + range.from + ' LIMIT ' + limit + ')', ...range.bindings)][0].n;
  exact(rows);
  if (rows > completeUsageLimits.cellRows) capacity();
  if (!active && !rows && detailStart < from) {
    const prefix = quarterRange(q, detailStart, from);
    const probeRows = [...sql.exec('SELECT 1 FROM ' + prefix.from + ' LIMIT 1', ...prefix.bindings)].length;
    return { rows, limited: probeRows > 0, probeRows };
  }
  return { rows, limited: active || rows > 0 };
}
function limitsEventDetail(sql: ReportSql, query: UsageReportQuery, capturedAt: number) {
  return query.range.from < capturedAt - reportDayMs && quarterHistory(sql, query, capturedAt, 'events').limited;
}
function quarterUnion(q: UsageReportQuery, buckets: UsageReportRange['buckets'], bindings: Array<string | number | null>) {
  const range = quarterRange(q), filters = reportFilters(q, true);
  bindings.push(...range.bindings, ...filters.bindings);
  return ' UNION ALL SELECT ' + cellDimensions + ', ' + dayBucket(buckets, 'c.slot_ms') + ', ' + counterColumns('c.') + ' FROM ' + range.from + ' AND ' + filters.where;
}
/** One indexed scalar range materialization; all three dimensions share it.
 * Lexical group selection is deterministic across shards; totals/buckets always include omitted groups. */
export function queryUsageReport(sql: ReportSql, query: UsageReportQuery, cut?: UsageVisibilityCut): UsageReportShard {
  if (cut) validateUsageVisibility(sql, cut, query.range.from);
  const history = reportHistory(sql, cut), column = { model: "model", provider: "provider", key: "key_id" }[query.groupBy];
  const source = sourceCte(query, history.historySource, cut, true);
  const now = cut?.createdAt ?? Math.max(Date.now(), query.range.retentionStart + reportRetentionMs);
  const tiers = quarterHistory(sql, query, now, 'day');
  const historical = tiers.rows ? quarterUnion(query, query.range.buckets, source.bindings) : '';
  const result = [...sql.exec(
    "WITH " + source.cte + ", weighted AS MATERIALIZED (" + weightedRows('filtered', dayBucket(query.range.buckets)) + historical + ")" +
    ", selected AS (SELECT DISTINCT " + column + " AS value FROM weighted ORDER BY value COLLATE BINARY LIMIT 101), " +
    "dimensions AS (SELECT 'total' AS dimension UNION ALL SELECT 'bucket' UNION ALL SELECT 'group'), " +
    "expanded AS (SELECT weighted.*, dimension, CASE dimension WHEN 'group' THEN " + column + " WHEN 'bucket' THEN bucket ELSE NULL END AS dimension_value " +
    "FROM weighted CROSS JOIN dimensions WHERE dimension != 'group' OR (" + column + " IS NULL AND EXISTS (SELECT 1 FROM selected WHERE value IS NULL)) OR " + column + " IN (SELECT value FROM selected)) " +
    "SELECT dimension, dimension_value AS value, lane, cost_class AS costClass, " + metricSql + " " +
    "FROM expanded GROUP BY dimension, dimension_value, lane, cost_class ORDER BY dimension, dimension_value COLLATE BINARY, lane, cost_class",
    ...source.bindings)] as unknown as UsageAggregateRow[];
  for (const row of result) checkAggregate(row);
  const groups = new Set(result.filter(row => row.dimension === "group").map(row => row.value));
  return { rows: result, groupsTruncated: groups.size > 100, ...history, ...(tiers.limited ? { detailLimited: true, detailFrom: now - reportDayMs } : {}) };
}
export function queryUsageEvents(sql: ReportSql, query: UsageReportQuery, limit: number, before?: UsageEventPosition, includeEqualId = false, cut?: UsageVisibilityCut): { events: PersonalUsageEvent[]; detailLimited?: true } & UsageReportHistory {
  if (cut) validateUsageVisibility(sql, cut, query.range.from);
  const history = reportHistory(sql, cut);
  const now = cut?.createdAt ?? Math.max(Date.now(), query.range.retentionStart + reportRetentionMs), detailFrom = now - reportDayMs;
  const detailLimited = limitsEventDetail(sql, query, now);
  if (detailLimited) {
    reportWhere(query);
    history.historyComplete = false;
    query = { ...query, range: { ...query.range, from: Math.min(detailFrom, query.range.to) } };
  }
  const keyset = before ? " AND (occurred_at_ms < ? OR (occurred_at_ms = ? AND id " + (includeEqualId ? "<=" : "<") + " ? COLLATE BINARY))" : "";
  const positions = before ? [before.at, before.at, before.id] : [];
  const order = " ORDER BY occurred_at_ms DESC, id COLLATE BINARY DESC LIMIT ?";
  const n = sourceNames(query, history.historySource, true);
  const filters = reportFilters(query);
  const classify = !history.projectionComplete && filters.terms.length > 0;
  const range = reportWhere(classify ? { ...query, filters: {} } : query);
  const from = ` FROM ${n.table} INDEXED BY ${n.index} WHERE ${range.where}` + visibilityWhere(cut, n.table) + keyset;
  const bindings = [...range.bindings, ...positions];
  // Only filtered canonical reads need scalar classification before LIMIT.
  const rows = classify
    ? sql.exec("WITH " + twinCte("SELECT " + twinOwnedColumns() + from) + ", page AS MATERIALIZED (SELECT id, occurred_at_ms FROM source WHERE " + filters.where + order +
      ") SELECT ledger.event_json FROM page JOIN usage_events AS ledger ON ledger.id = page.id ORDER BY page.occurred_at_ms DESC, page.id COLLATE BINARY DESC",
      ...bindings, ...filters.bindings, limit + 1)
    : sql.exec("SELECT " + n.detail + from + order, ...bindings, limit + 1);
  const events = [...rows].map(row => decodeDetail(row[n.detail], history.projectionComplete));
  return { events, ...history, ...(detailLimited ? { detailLimited: true, detailFrom } : {}) };
}
function decodeDetail(value: unknown, projected: boolean): PersonalUsageEvent {
  const raw = JSON.parse(String(value));
  return projected ? raw : projectUsageEvent(raw);
}

function shardQuery(x: UsageShardInput): UsageReportQuery {
  const { user, key, ...filters } = x.query.filters;
  return { tenantId: x.tenantId, policyId: x.policyId, principal: user, groupBy: 'model',
    filters: { ...filters, ...(key ? { key: key.kind === 'session' ? null : key.id } : {}) },
    range: { from: x.query.from, to: x.query.to, timezone: x.query.timezone, retentionStart: x.query.from, clampedStart: false, buckets: [] } };
}
/** Lengths, not JSON extraction or unbounded COUNT. Conservative candidate work
 * includes later arrivals and rows subsequently rejected by equality filters. */
function candidateSize(sql: ReportSql, q: UsageReportQuery, cut: UsageVisibilityCut): UsageCandidateSize {
  const n = sourceNames(q,cut.source), r = reportWhere({ ...q, filters: {} });
  const size = gross(sql, [`SELECT length(CAST(${n.detail} AS BLOB)) AS bytes FROM ${n.table} INDEXED BY ${n.index} WHERE ${r.where}`], r.bindings);
  if (!fits(size)) capacity();
  return size;
}
const identityOrder = '(owner IS NOT NULL), owner COLLATE BINARY, (value IS NOT NULL), value COLLATE BINARY';
function sameIdentity(a: UsageGroupIdentity, b: UsageGroupIdentity): boolean { return a.owner === b.owner && a.value === b.value; }
const cap = completeUsageLimits.candidateRows + 1;
/** Rows/bytes a scan visits, capped at the limit + 1, including rows later rejected by filters or the cut. */
function gross(sql: ReportSql, selects: string[], bindings: Array<string | number | null>, limit = cap, split = false, byteLimit?: number): UsageCandidateSize {
  if (!selects.length) return { rows: 0, bytes: 0 };
  const input = selects.join(' UNION ALL ') + ' LIMIT ' + limit;
  if (byteLimit !== undefined) {
    const seen = {rows: 0, bytes: 0};
    for (const row of sql.exec(input, ...bindings)) {
      exact(row.bytes); seen.rows++; seen.bytes += Number(row.bytes);
      if (seen.bytes > byteLimit) break;
    }
    return seen;
  }
  const edges = split ? ', COUNT(*) FILTER (WHERE edge) AS edgeRows, COALESCE(SUM(bytes) FILTER (WHERE edge),0) AS edgeBytes' : '';
  const row = [...sql.exec('SELECT COUNT(*) AS rows, COALESCE(SUM(bytes), 0) AS bytes' + edges + ' FROM (' + input + ')', ...bindings)][0];
  exact(row.rows); exact(row.bytes);
  if (!split) return { rows: row.rows, bytes: row.bytes };
  exact(row.edgeRows); exact(row.edgeBytes);
  return { rows: row.rows, bytes: row.bytes, afterFold: { rows: row.edgeRows, bytes: row.edgeBytes } };
}
/** Per local bucket: whole quarter-hour slots come from cells, the remainder (range edges,
 * any unaligned midnight) is read raw. Half-open throughout; no offset alignment assumed. */
function cellLayout(x: UsageShardInput, q: UsageReportQuery) {
  const buckets = completeUsageBuckets({ ...x.query, from: q.range.from, to: q.range.to }), blocks: number[][] = [], edges: number[][] = [];
  buckets.forEach((b, i) => {
    const lo = Math.ceil(b.start / reportCellSlotMs) * reportCellSlotMs, hi = Math.floor(b.end / reportCellSlotMs) * reportCellSlotMs;
    if (lo < hi) { blocks.push([lo, hi, i]); if (b.start < lo) edges.push([b.start, lo]); if (hi < b.end) edges.push([hi, b.end]); } else edges.push([b.start, b.end]);
  });
  return { buckets, blocks, edges };
}
function cellParts(q: UsageReportQuery, layout: ReturnType<typeof cellLayout>, folded: number) {
  const owner = q.principal !== undefined, base = 'tenant_id = ? AND policy_id = ?' + (owner ? ' AND principal_key = ?' : '');
  const scope: Array<string | number | null> = [q.tenantId, q.policyId, ...(owner ? [q.principal!] : [])];
  return { scope, blocks: 'blocks(lo, hi, bucket) AS (VALUES ' + layout.blocks.map(b => '(' + b.map(Number).join(', ') + ')').join(', ') + ')',
    // Unfolded tail by rowid (the fold lag), and edges by time; both are visited in full.
    raw: [{ from: 'usage_events NOT INDEXED WHERE rowid > ?', where: ' AND ' + base + ' AND EXISTS (SELECT 1 FROM blocks WHERE occurred_at_ms >= lo AND occurred_at_ms < hi)', bindings: [folded], scoped: true },
      ...layout.edges.map(([a, b]) => ({ from: 'usage_events INDEXED BY ' + (owner ? 'usage_events_report_owner' : 'usage_events_report_scope') + ' WHERE ' + base + ' AND occurred_at_ms >= ? AND occurred_at_ms < ?', where: '', bindings: [...scope, a, b], scoped: false }))],
    cells: 'blocks AS b CROSS JOIN usage_report_cells AS c' + (owner ? ' INDEXED BY usage_report_cells_owner' : '') + ' ON c.tenant_id = ? AND c.policy_id = ?' + (owner ? ' AND c.principal_key = ?' : '') + ' AND c.slot_ms >= b.lo AND c.slot_ms < b.hi' };
}
/** Gross physical work of one negotiated report plan, measured in the caller's transaction. */
function measurePlan(sql: ReportSql, x: UsageShardInput, q: UsageReportQuery, cut: UsageVisibilityCut, plan: 'cells' | 'raw', rawLimit = cap, pending?: ReturnType<typeof cellLayout>, byteLimit?: number): UsageCandidateSize {
  if (plan === 'raw') {
    const n = sourceNames(q, cut.source), r = reportWhere({ ...q, filters: {} });
    const bytes = cut.source === 'projection' ? projectedAggregateBytes : 'octet_length(event_json)';
    // Split in the existing bounded scan. For projected reads the scalar width is not
    // the canonical edge width, so do not use it to promise a smaller cells plan.
    const split = !!pending && cut.source === 'retained_ledger';
    const edge = split ? ', (' + (pending.edges.map(([a,b]) => `(occurred_at_ms >= ${a} AND occurred_at_ms < ${b})`).join(' OR ') || '0') + ') AS edge' : '';
    return { ...gross(sql, ['SELECT ' + bytes + ' AS bytes' + edge + ' FROM ' + n.table + ' INDEXED BY ' + n.index + ' WHERE ' + r.where], r.bindings, rawLimit, split, byteLimit), plan };
  }
  const cells = x.query.grain === 'day' ? usableCells(sql) : null;
  if (!cells) throw new UsageVisibilityError('unavailable', 'migration');
  const layout = cellLayout(x, q), parts = cellParts(q, layout, cells.folded), cellRows = countCells(sql, layout, parts), tail = tailCharge(q, layout, parts);
  const raw = gross(sql, parts.raw.map(p => 'SELECT '+(p.scoped ? tail.bytes : 'octet_length(event_json)')+' AS bytes' + (pending ? `, ${p.scoped ? 0 : 1} AS edge` : '') + ' FROM '+p.from),
    parts.raw.flatMap(p => p.scoped ? [...tail.bindings,...p.bindings] : p.bindings), cap, !!pending, byteLimit);
  return { ...raw, cellRows, plan };
}
function countCells(sql: ReportSql, layout: ReturnType<typeof cellLayout>, parts: ReturnType<typeof cellParts>, limit = completeUsageLimits.cellRows + 1): number {
  const n = layout.blocks.length ? Number([...sql.exec('WITH ' + parts.blocks + ' SELECT COUNT(*) AS n FROM (SELECT 1 FROM ' + parts.cells + ' LIMIT ' + limit + ')', ...parts.scope)][0].n) : 0;
  exact(n); return n;
}
/** Bytes charged per unfolded-tail row. The rowid tail visits all owners, but SQLite evaluates the scope/time
 * predicates *before* passing owned rows to the JSON normalizer. Charge every visit and the scalar predicate inputs
 * even for a rejected row. The enclosing time span conservatively includes any gaps between whole slots. */
function tailCharge(q: UsageReportQuery, layout: ReturnType<typeof cellLayout>, parts: ReturnType<typeof cellParts>) {
  const tailScope = 'tenant_id = ? AND policy_id = ?' + (q.principal === undefined ? '' : ' AND principal_key = ?') + ' AND occurred_at_ms >= ? AND occurred_at_ms < ?';
  return { bytes: '32 + '+byteLengths(['tenant_id','policy_id','principal_key'])+' + CASE WHEN '+tailScope+' THEN octet_length(event_json) ELSE 0 END',
    bindings: [...parts.scope, layout.blocks[0]?.[0] ?? q.range.to, layout.blocks.at(-1)?.[1] ?? q.range.to] };
}
function cellsUnlessRawCheaper(sql: ReportSql, x: UsageShardInput, q: UsageReportQuery, folded: number, raw: UsageCandidateSize, charge: (w: UsageCandidateSize) => UsageCandidateSize): UsageCandidateSize {
  const layout = cellLayout(x, q), parts = cellParts(q, layout, folded), tail = tailCharge(q, layout, parts), edges = parts.raw.filter(p => !p.scoped);
  const seen = gross(sql, edges.map(p => 'SELECT octet_length(event_json) AS bytes FROM ' + p.from), edges.flatMap(p => p.bindings));
  const afterFold = { rows: seen.rows, bytes: seen.bytes };
  const cheaper = () => !fits(seen) || seen.rows > raw.rows && seen.bytes >= raw.bytes;
  for (const row of sql.exec('SELECT ' + tail.bytes + ' AS bytes FROM usage_events NOT INDEXED WHERE rowid > ? ORDER BY rowid LIMIT ?', ...tail.bindings, folded, cap - seen.rows)) {
    exact(row.bytes); seen.rows++; seen.bytes += Number(row.bytes);
    if (cheaper()) break;
  }
  charge(seen);
  if (cheaper()) return { ...raw, afterFold };
  const cellRows = countCells(sql, layout, parts);
  charge({ rows: 0, bytes: 0, cellRows });
  return { rows: seen.rows, bytes: seen.bytes, cellRows, plan: 'cells', afterFold };
}
/** Capture/preflight choice: cells when usable and within limits; otherwise today's raw path. A large raw part (the
 * unfolded tail while cells catch up) is visited whatever the owner or range, so the raw plan runs instead when it
 * reads fewer raw rows and no more bytes (and so also visits less).
 * The result carries every row and cell its measurements visited, so the service charges rejected probes too. */
function measureReport(sql: ReportSql, x: UsageShardInput, q: UsageReportQuery, cut: UsageVisibilityCut, quarters: number): UsageCandidateSize {
  const cellLimit = completeUsageLimits.cellRows - quarters;
  const fitsPlan = (size: UsageCandidateSize) => fits(size) && (size.cellRows ?? 0) <= cellLimit;
  const probe = { rows: 0, bytes: 0 }, charge = (w: UsageCandidateSize) => { probe.rows += w.rows + (w.cellRows ?? 0); probe.bytes += w.bytes; return w; };
  const layout = cellLayout(x, q), eligible = x.query.grain === 'day' && layout.blocks.length > 0;
  let cells = eligible ? usableCells(sql) : null;
  const paused = cellPauseReason(sql);
  const byteLimit = paused ? completeUsageLimits.inputBytes : undefined;
  const pending = eligible && (!cells || cells.folding) && !paused ? layout : undefined;
  const done = ({afterFold,...w}: UsageCandidateSize): UsageCandidateSize => ({ ...w, probe,
    ...(pending && afterFold ? {afterFold} : {}), ...(paused && !fits(w) ? {paused} : {}) });
  function measureEdges() {
    const edges = cellParts(q, layout, 0).raw.slice(1);
    return charge(gross(sql, edges.map(p => 'SELECT octet_length(event_json) AS bytes FROM ' + p.from), edges.flatMap(p => p.bindings)));
  }
  if (cut.source === 'projection') {
    // Projection widths cannot price canonical partial slots. Reuse a complete
    // cell probe or measure only those indexed edges while folding is pending.
    const projected = (raw: UsageCandidateSize, folded?: UsageCandidateSize) => {
      if (!pending || !raw.rows || (folded?.cellRows ?? 0) > cellLimit) return done(raw);
      const afterFold = folded && folded.rows < cap && folded.afterFold ? folded.afterFold : measureEdges();
      if (!fits(raw) && fits(afterFold)) throw new UsageVisibilityError('unavailable', 'migration');
      return done({ ...raw, afterFold });
    };
    // Select the aggregation plan independently of the pinned detail source.
    // Do not probe an unrelated unfolded tail for a small personal range.
    // An indexed prefix gives a lower bound for the alternative: if even
    // that prefix costs more than the complete cells plan, stop probing. It
    // never supplies totals or authorizes execution of a truncated raw plan.
    const limit = cells && cells.tailUpperBound < 8192 ? 8192 : cap;
    let raw = charge(measurePlan(sql, x, q, cut, 'raw', limit, undefined, byteLimit));
    const prefix = limit < cap && raw.rows === limit;
    if (!cells || (!prefix && fits(raw) && raw.rows <= 512 && raw.bytes <= 1024 * 1024)) return projected(raw);
    // Rowid gaps can make the span much larger than the actual tail. Prove
    // the tail really visits at least as many rows before dismissing cells.
    if (!prefix && fits(raw) && cells.tailUpperBound >= raw.rows) {
      const tail = charge(gross(sql, ['SELECT 8 AS bytes FROM usage_events NOT INDEXED WHERE rowid > ?'], [cells.folded], raw.rows));
      if (tail.rows === raw.rows) return projected(raw);
    }
    const folded = charge(measurePlan(sql, x, q, cut, 'cells', cap, pending, byteLimit));
    const cheaper = () => folded.rows + (folded.cellRows ?? 0) <= raw.rows && folded.bytes <= raw.bytes;
    if (fitsPlan(folded) && cheaper()) return done(folded);
    if (prefix) raw = charge(measurePlan(sql, x, q, cut, 'raw', cap, undefined, byteLimit));
    return fitsPlan(folded) && (!fits(raw) || cheaper()) ? done(folded) : projected(raw, folded);
  }
  const lag = completeUsageLimits.candidateRows / 10, share = completeUsageLimits.classifiedBytes / completeUsageLimits.shards;
  if (cells && q.principal !== undefined && cells.tailUpperBound > 0) {
    const cellRows = countCells(sql, layout, cellParts(q, layout, cells.folded), 1);
    charge({ rows: 0, bytes: 0, cellRows });
    if (!cellRows) cells = null;
  }
  // While a tail wider than the fold lag catches up, the scoped raw range is measured first, while it stays within that
  // lag and one shard's share of the classified-byte budget: rowid gaps can make the span wide while the real tail is
  // small, and a discarded probe must not exhaust the budget. A raw plan within both is set against the cells plan
  // without rescanning, which stops once raw provably reads fewer rows and no more bytes; otherwise the steps below decide.
  const prefix = cells && cells.tailUpperBound > lag ? charge(measurePlan(sql, x, q, cut, 'raw', lag + 1, undefined, share)) : null;
  let raw = prefix && prefix.rows <= lag && prefix.bytes <= share ? prefix : null;
  const viaCells = !cells ? null : raw ? cellsUnlessRawCheaper(sql, x, q, cells.folded, raw, charge) : charge(measurePlan(sql, x, q, cut, 'cells', cap, pending, byteLimit));
  if (viaCells?.plan === 'raw') return done(viaCells);
  if (viaCells && !cells?.tailUpperBound && (viaCells.cellRows ?? 0) <= cellLimit) return done(viaCells);
  const cellsFit = viaCells && fitsPlan(viaCells) ? viaCells : null;
  // A steady-state tail (the fold lag) is small: no raw probe.
  if (cellsFit && cellsFit.rows <= completeUsageLimits.totalRows / completeUsageLimits.shards && cellsFit.bytes <= completeUsageLimits.inputBytes / completeUsageLimits.shards) return done(cellsFit);
  // Raw wins only on strictly fewer rows and no more bytes. Reaching
  // the cells row count proves it cannot win; never execute that prefix.
  raw ??= charge(measurePlan(sql, x, q, cut, 'raw', cellsFit ? cellsFit.rows : cap, pending, byteLimit));
  if (fits(raw) && (!cellsFit || raw.rows < cellsFit.rows && raw.bytes <= cellsFit.bytes)) return done({ ...raw, afterFold: raw.afterFold ?? viaCells?.afterFold });
  if (cellsFit) return done(cellsFit);
  if (paused) return done(raw);
  if (viaCells && (viaCells.cellRows ?? 0) > cellLimit) return done(viaCells);
  // Retryable only while folding can still shrink the work: cells not yet built or rows left to
  // fold, and the partial-slot edges that always stay raw fit on their own. A storage pause or
  // oversized edges are limits the caller must narrow around.
  if (pending) {
    // A capped prefix may omit edges. Only remeasure when neither scan reached exhaustion.
    const measured = raw.rows < cap ? raw.afterFold : viaCells && viaCells.rows < cap ? viaCells.afterFold : undefined;
    const edgeWork = measured ?? measureEdges();
    if (fits(edgeWork)) throw new UsageVisibilityError('unavailable', 'migration');
  }
  return done(viaCells ?? raw);
}
function measureAggregate(sql: ReportSql, x: UsageShardInput, q: UsageReportQuery, cut: UsageVisibilityCut, plan?: 'report' | 'raw' | 'cells') {
  const { rows: quarters, limited, probeRows = 0, resolutionPending } = quarterHistory(sql, q, cut.createdAt, x.query.grain, x.action === 'capture' && plan === 'report');
  if (resolutionPending) {
    const work: UsageCandidateSize = { rows: 0, bytes: 0, plan: 'raw', probe: { rows: probeRows, bytes: 0 }, resolutionPending: true };
    return { work, quarters: 0 };
  }
  const work = plan === 'report' ? measureReport(sql, x, q, cut, quarters) : plan ? measurePlan(sql, x, q, cut, plan) : candidateSize(sql, q, cut);
  if (limited) work.detailLimited = true;
  if (quarters) work.cellRows = (work.cellRows ?? 0) + quarters;
  if (work.probe) work.probe.rows += quarters + probeRows;
  else if (x.action === 'groups' && probeRows) work.probe = { rows: probeRows, bytes: 0 };
  return { work, quarters };
}
function groupPage(sql: ReportSql, x: UsageShardInput, q: UsageReportQuery, work: UsageCandidateSize, quarters: number): UsageGroupPage {
  const group = x.query.groupBy, folded = work.plan === 'cells' ? usableCells(sql)?.folded : undefined;
  if (work.plan === 'cells' && folded === undefined) throw new UsageVisibilityError('unavailable', 'migration');
  const owner = group === 'key' ? 'principal_key' : 'NULL', value = { model:'model',provider:'provider',key:'key_id',user:'principal_key' }[group];
  const after = x.after, keyset = after ? " WHERE ((owner IS NOT NULL), COALESCE(owner,'') COLLATE BINARY, (value IS NOT NULL), COALESCE(value,'') COLLATE BINARY) > (?, ?, ?, ?)" : '';
  const positions = after ? [Number(after.owner !== null),after.owner ?? '',Number(after.value !== null),after.value ?? ''] : [];
  const buckets = completeUsageBuckets(x.query);
  const bucket = x.query.grain === 'minute' ? 'CAST(occurred_at_ms / 60000 AS INTEGER) - ' + Math.floor(q.range.from / 60000)
    : dayBucket(buckets);
  let weighted: string, bindings: Array<string | number | null>;
  if (folded !== undefined) {
    // Every term is a nonnegative sum of rows visible at the cut: folded cells, unfolded tail, edges.
    const parts = cellParts(q, cellLayout(x, q), folded), filters = reportFilters(q), cellFilter = reportFilters(q, true);
    weighted = parts.blocks + ', ' + twinCte(parts.raw.map(p => 'SELECT ' + twinOwnedColumns() + ' FROM ' + p.from + p.where + visibilityWhere(x.cut, 'usage_events')).join(' UNION ALL ')) +
      ', weighted AS (' + weightedRows('source WHERE ' + filters.where, bucket) + ' UNION ALL SELECT ' + cellDimensions + ', b.bucket, ' + counterColumns('c.') + ' FROM ' + parts.cells + ' WHERE ' + cellFilter.where;
    bindings = [...parts.raw.flatMap(p => p.scoped ? [...p.bindings, ...parts.scope] : p.bindings), ...filters.bindings, ...parts.scope, ...cellFilter.bindings];
  } else {
    const source = sourceCte(q, x.cut!.source, x.cut);
    weighted = source.cte + ', weighted AS (' + weightedRows('filtered', bucket); bindings = source.bindings;
  }
  if (quarters) weighted += quarterUnion(q, buckets, bindings);
  weighted += ')';
  const cursor = sql.exec('WITH ' + weighted + ', compact AS MATERIALIZED (SELECT ' + owner + ' AS owner, ' + value + ' AS value, lane, cost_class, bucket, ' + metricSql + ' FROM weighted GROUP BY 1, 2, 3, 4, 5), '
    + 'selected AS MATERIALIZED (SELECT DISTINCT owner,value FROM compact' + keyset + ' ORDER BY ' + identityOrder + ' LIMIT 257), '
    + "expanded AS (SELECT 'group' AS dimension, c.owner AS owner, c.value AS value, c.lane AS lane, c.cost_class AS cost_class, " + counterColumns('c.') + ' FROM compact c JOIN selected s ON c.owner IS s.owner AND c.value IS s.value'
    + (after ? '' : " UNION ALL SELECT 'total', NULL, NULL, lane, cost_class, " + counterColumns('') + " FROM compact UNION ALL SELECT 'bucket', NULL, bucket, lane, cost_class, " + counterColumns('') + ' FROM compact') + ') '
    + 'SELECT dimension, owner, value, lane, cost_class AS costClass, ' + metricSql + ' FROM expanded GROUP BY dimension, owner, value, lane, cost_class ORDER BY dimension, ' + identityOrder + ', lane, cost_class', ...bindings, ...positions) as unknown as Iterable<CompleteAggregateRow>;
  // TOTAL of nonnegative integers is exact while the result is <= MAX_SAFE_INTEGER; exact() rejects the rest.
  const rows: CompleteAggregateRow[] = []; let bytes = 128;
  for (const row of cursor) {
    checkAggregate(row);
    bytes += usageJsonBytes(row) + 1; if (bytes > completeUsageLimits.pageBytes) capacity(); rows.push(row);
  }
  const identities: UsageGroupIdentity[] = [];
  for (const row of rows) if (row.dimension === 'group') {
    const identity = { owner: row.owner, value: row.value as string | null };
    if (!identities.length || !sameIdentity(identities.at(-1)!,identity)) identities.push(identity);
  }
  const more = identities.length > completeUsageLimits.groupPage, last = more ? identities[255] : null;
  return { rows: more ? rows.filter(r => r.dimension !== 'group' || !sameIdentity({owner:r.owner,value:r.value as string | null},identities[256])) : rows, next:last, work };
}
const detailKeys = ['id','occurredAt','provider','model','keyId','capability','callKind','status','statusCode','durationMs','inputTokens','outputTokens','cachedInputTokens','cacheWriteInputTokens','reasoningOutputTokens','lane','costClass','reportingCostMicros','estimateReason','recordedChargeMicros','costBasis','pricingRef','requestedTier','servedTier','compoundRequestId','compoundStage'] as const;
// Walk the owner/time index in order. Count candidates *before* visibility
// and exact filters, and check lengths before asking SQLite to classify JSON.
// A full matching lookahead or exhaustion proves the answer; a budget limit
// never masquerades as end-of-history.
function seekEventPage(sql: ReportSql, x: UsageShardInput, q: UsageReportQuery, allowance: UsageCandidateSize) {
  const cut=x.cut!, n=sourceNames(q,cut.source), filters=reportFilters(q), filtered=filters.terms.length > 0;
  const needed=x.limit!+1, page: Record<string, unknown>[]=[];
  const work: UsageCandidateSize={plan:'events',rows:0,bytes:0};
  let before=x.before, inclusive=x.includeEqualId;
  while(page.length<needed){
    // Use just one upper bound so SQLite seeks the entire tuple even when
    // many events share a timestamp. Both cut bounds still apply.
    const anchored=before && before.at<q.range.to ? before : undefined;
    const seek=anchored?'(occurred_at_ms,id) '+(inclusive?'<=':'<')+' (?,?)':'occurred_at_ms < ?';
    const projected=cut.source==='projection';
    const scope=(projected?'tenant_id = ? AND ':'')+'policy_id = ?'+(q.principal===undefined?'':' AND principal_key = ?');
    const bounds=[...(projected?[q.tenantId]:[]),q.policyId,...(q.principal===undefined?[]:[q.principal]),q.range.from,...(anchored?[anchored.at,anchored.id]:[q.range.to])];
    const count=Math.min(filtered?512:needed-page.length, allowance.rows-work.rows+1);
    const batch=[...sql.exec('SELECT id,occurred_at_ms,principal_key,provider,status,length(CAST('+n.detail+' AS BLOB)) AS bytes, (tenant_id = ?'+visibilityWhere(cut,n.table)+') AS visible FROM '+n.table+' INDEXED BY '+n.index+' WHERE '+scope+' AND occurred_at_ms >= ? AND '+seek+' ORDER BY occurred_at_ms DESC,id DESC LIMIT ?', q.tenantId,...bounds,count)];
    work.rows+=batch.length;
    for(const row of batch){exact(row.bytes);work.bytes+=row.bytes;}
    if(work.rows>allowance.rows||work.bytes>allowance.bytes)capacity();
    let visible=batch.filter(r=>r.visible===1);
    if(filtered && visible.length){
      const byId=' FROM '+n.table+' WHERE id IN (SELECT value FROM json_each(?))';
      const match=cut.source==='projection'?'SELECT id'+byId+' AND '+filters.where
        :'WITH '+twinCte('SELECT '+twinOwnedColumns()+byId)+' SELECT id FROM source WHERE '+filters.where;
      const ids=new Set([...sql.exec(match,JSON.stringify(visible.map(r=>r.id)),...filters.bindings)].map(r=>r.id));
      visible=visible.filter(r=>ids.has(r.id));
    }
    page.push(...visible.slice(0,needed-page.length));
    if(batch.length<count)break;
    const last=batch.at(-1)!;before={at:Number(last.occurred_at_ms),id:String(last.id)};inclusive=false;
  }
  return {page,work};
}
function materializeEvents(sql: ReportSql,x: UsageShardInput,q: UsageReportQuery,work: UsageCandidateSize,page: Record<string, unknown>[]) {
  const n=sourceNames(q,x.cut!.source);
  let bytes = 0;
  for (const row of page) { exact(row.bytes); bytes += row.bytes; if (bytes > completeUsageLimits.pageBytes) capacity(); }
  const events = page.slice(0,x.limit).map(row => {
    const raw = [...sql.exec('SELECT ' + n.detail + ' AS detail FROM ' + n.table + ' WHERE id = ?',String(row.id))][0];
    const detail = decodeDetail(raw.detail, x.cut!.source === 'projection');
    if (detail.id !== row.id || detail.occurredAt !== row.occurred_at_ms || detail.provider !== row.provider || detail.status !== row.status) invalidSource();
    const numeric = ['statusCode','durationMs','inputTokens','outputTokens','cachedInputTokens','cacheWriteInputTokens','reasoningOutputTokens','reportingCostMicros','recordedChargeMicros'] as const;
    for (const key of numeric) if (detail[key] !== null) exact(detail[key]);
    for (const key of detailKeys) if (key !== 'occurredAt' && !(numeric as readonly string[]).includes(key)) {
      const value = detail[key]; if (value !== null && value !== undefined && typeof value !== 'string') invalidSource();
    }
    if (!['generation','utility'].includes(detail.callKind) || !usageCostLanes.has(detail.lane)
      || !usageCostClasses.has(detail.costClass)
      || (detail.costClass === 'unknown') !== (detail.reportingCostMicros === null)) invalidSource();
    return { ...Object.fromEntries(detailKeys.map(key => [key,detail[key] ?? null])), user: row.principal_key } as CompleteUsageEvent;
  });
  const next = page[x.limit!];
  return { events, hasMore: !!next, ...(next ? { nextAt: Number(next.occurred_at_ms) } : {}), work };
}
/** Called exactly once INSIDE storage.transactionSync by the ledger dispatcher.
 * Expected refusals are values, so bounded maintenance/disabled-drain progress
 * commits even when this read cannot yet capture. Genuine SQL failures roll back. */
export function dispatchCompleteUsageShard(sql: ReportSql, input: unknown, now = Date.now()): UsageShardResult {
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input) || usageJsonBytes(input) > completeUsageLimits.pageBytes) invalidSource();
    const x = input as UsageShardInput;
    if (Object.keys(x).some(k => !['action','tenantId','policyId','query','cut','after','before','includeEqualId','limit','allowance'].includes(k)) || !['capture','preflight','groups','events','validate'].includes(x.action)) invalidSource();
    boundedText(x.tenantId,2048); boundedText(x.policyId,2048); validateCompleteUsageQuery(x.query);
    maintainUsageVisibility(sql,now);
    // Report capture/preflight opt into plan negotiation; anything else keeps the legacy measure.
    const negotiate = x.allowance !== undefined && 'plan' in x.allowance && x.allowance.plan === 'report';
    if (negotiate && !['capture','preflight'].includes(x.action)) invalidSource();
    if (x.action === 'capture') {
      const cut = openUsageReportCut(sql,x.query.from,now);
      const at = {...x,query:{...x.query,from:Math.min(x.query.to,cut.floor)}}, q = shardQuery(at);
      return { kind:'complete',value:{cut,work:measureAggregate(sql,at,q,cut,negotiate ? 'report' : undefined).work} };
    }
    if (!x.cut) invalidSource();
    validateUsageVisibility(sql,x.cut,x.query.from,now); reportHistory(sql,x.cut);
    if (x.action === 'validate') return { kind:'complete',value:{valid:true} };
    if (x.after) { for (const key of ['owner','value'] as const) if (x.after[key] !== null) boundedText(x.after[key],8192); }
    if (x.before) { exact(x.before.at); boundedText(x.before.id,8192); }
    if (x.includeEqualId !== undefined && typeof x.includeEqualId !== 'boolean') invalidSource();
    if ((x.action === 'events' || x.action === 'preflight' && x.limit !== undefined) && (!Number.isInteger(x.limit) || x.limit! < 1 || x.limit! > 100)) invalidSource();
    const q = shardQuery(x);
    const eventRead = x.action === 'events' || x.action === 'preflight' && x.limit !== undefined;
    const detailLimited = eventRead && limitsEventDetail(sql, q, x.cut.createdAt);
    if (detailLimited) q.range.from = Math.min(q.range.to, x.cut.createdAt - reportDayMs);
    const eventMax={rows:completeUsageLimits.candidateRows,bytes:completeUsageLimits.inputBytes};
    if(x.action==='preflight' && x.limit!==undefined){
      const max=x.allowance??eventMax;exact(max.rows);exact(max.bytes);
      const { work } = seekEventPage(sql,x,q,{rows:Math.min(max.rows,eventMax.rows),bytes:Math.min(max.bytes,eventMax.bytes)});
      if (detailLimited) work.detailLimited = true;
      return {kind:'complete',value:work};
    }
    if (x.action === 'preflight') return {kind:'complete',value:measureAggregate(sql,x,q,x.cut,negotiate ? 'report' : undefined).work};
    const allowance = x.allowance as UsageCandidateSize | undefined;
    if (!allowance) invalidSource(); exact(allowance.rows); exact(allowance.bytes);
    if (allowance.plan !== undefined && !(allowance.plan==='events' && x.action==='events') && !(x.action==='groups' && ['cells','raw'].includes(allowance.plan))) invalidSource();
    if (allowance.cellRows !== undefined) exact(allowance.cellRows);
    if (!fits(allowance)) capacity();
    if (x.action === 'events' && !!allowance.detailLimited !== detailLimited) throw new UsageVisibilityError('restart', 'mutation');
    const selected = x.action === 'events' ? seekEventPage(sql,x,q,allowance) : undefined;
    const { work, quarters } = selected ? { work: allowance.plan === 'events' ? selected.work : candidateSize(sql,q,x.cut), quarters: 0 }
      : measureAggregate(sql, x, q, x.cut, allowance.plan === 'events' ? invalidSource() : allowance.plan);
    if (work.rows > allowance.rows || work.bytes > allowance.bytes || (work.cellRows ?? 0) > (allowance.cellRows ?? 0) || !fits(work)) capacity();
    const result = selected ? materializeEvents(sql,x,q,work,selected.page) : groupPage(sql,x,q,work,quarters);
    // Same transaction; requalification also covers empty pages and empty shards.
    validateUsageVisibility(sql,x.cut,x.query.from,now); reportHistory(sql,x.cut);
    if (usageJsonBytes(result) > completeUsageLimits.pageBytes - 128) capacity();
    return {kind:'complete',value:result};
  } catch (error) {
    if (error instanceof UsageVisibilityError) return {kind:error.kind,reason:error.reason};
    throw error;
  }
}
