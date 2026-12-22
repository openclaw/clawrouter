import { snapshotHistory, quarterDayTokens, reclaimPressureProjection, detailDeadline, expireUsageDetail, ensureUsageTiers, maintainUsageTiers, nextTierMaintenance } from "./usage-tiers.ts";
import { usageTierActive, usageTierEmergency } from "./usage-tier-policy.ts";
import { usageTransportFailure, type UsageEventScope } from "./usage-ledger-client.ts";
import { withUsageRetention, maintainUsageVisibility } from "./usage-report-visibility.ts";
import { reportRetentionMs } from "./usage-report-range.ts";
import { searchJsonBytes } from "./minimax-search-operation.ts";
import { musicCoverControlHeader, musicCoverControlVersion, musicCoverUnavailable, readCoverControlRequest, type MiniMaxMusicCoverControl } from "./minimax-music-cover-control.ts";
import type { MiniMaxSearchOperation } from "./minimax-search-operation.ts";
import { ensureUsageReportSchema, insertUsageReportEvent, withUsageReportPair, queryUsageReport, queryUsageEvents, migrateUsageReport, usageReportProjectionLive, usageReportProjectionReclaimDue, reclaimUsageReportProjection, armUsageReportProjectionRepair, usageReportProjectionRepairDue, repairUsageReportProjection } from "./usage-report-store.ts";
import { UsageVisibilityError, type UsageReportMigrationOptions, type UsageReportQuery, type UsageEventPosition } from "./usage-report-protocol.ts";
import { nextDailyReset, nextWeeklyReset } from "./policy-limits.ts";
import type { GrantUsageSnapshot, GrantUsageRow, GrantUsageTotals } from "../shared/contracts";
import type { BudgetChargeRequest, BudgetReserveRequest, BudgetSettleRequest, Env, QueueMessage, UsageEvent } from "./types";
import { budgetLedgerAddress, dailyBudgetLedgerAddress, weeklyBudgetLedgerAddress, providerBudgetLedgerAddress } from "./budget-scope.ts";
import { mergePrincipalUsage, usageCutoffs, usageDayMs, usageShardName, type PrincipalUsage, type UsageSnapshot, type UsageTotals } from "./usage-sharding.ts";
import { errorResponse, json, normalizeEmail, readJson } from "./utils.ts";
import { dispatchCompleteUsageShard } from "./usage-report-store.ts";
import { backfillUsageRollups, ensureUsageRollups, rollupOwnerCondition, rollupPrincipalKeys, rollupSummaryColumns, usageSummaryColumns, usageRollupAlarmMs, usageRollupProgress } from "./usage-rollups.ts";
import { cellPauseReason, ensureUsageReportCells, maintainUsageReportCells, usageReportCellsDue } from "./usage-report-cells.ts";

export interface UsageIngestReceipt {
  eventId: string;
  outcome: "stored" | "duplicate" | "expired_by_retention";
}

const reservationLeaseMs = 15 * 60 * 1_000;
const chargeRetentionMs = 45 * 86_400_000;
const usageRetentionMs = reportRetentionMs;
const usageWindowDays = usageRetentionMs / usageDayMs;
const usageRetentionBatchSize = 2_000;
const usageForegroundRetentionBatchSize = 4;
const usageAttributionBatchSize = 250;
const usageReportRetryMs = 60_000;

export class BudgetLedgerObject implements DurableObject {
  private sql: SqlStorage;
  private state: DurableObjectState;

  constructor(state: DurableObjectState) {
    this.state = state;
    this.sql = state.storage.sql;
    this.ensureSchema();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const cover = request.headers.get(musicCoverControlHeader) === musicCoverControlVersion;
    if (cover) {
      try {
        if (request.method === "GET" && url.pathname === "/status") {
          if (url.href.length > 4096 || [...url.searchParams.keys()].some(key => !["policy_id", "window_key", "scope_key", "limit_micros"].includes(key))) musicCoverUnavailable();
          searchJsonBytes(Object.fromEntries(url.searchParams));
        } else {
          if (request.method !== "POST" || !["/reserve", "/dispatch", "/settle", "/charge"].includes(url.pathname)) musicCoverUnavailable();
          const body = await readCoverControlRequest(request) as BudgetReserveRequest & BudgetChargeRequest & BudgetSettleRequest;
          const id = body.reservationId ?? body.chargeId;
          if (typeof id !== "string" || !id.length || id.length > 512) musicCoverUnavailable();
          const old = first<{ bytes: number }>(this.sql.exec("SELECT COALESCE(length(CAST(policy_id AS BLOB)),0) + COALESCE(length(CAST(window_key AS BLOB)),0) + COALESCE(length(CAST(budget_scope_key AS BLOB)),0) AS bytes FROM budget_reservations WHERE reservation_id = ?", id));
          if (old && (!Number.isSafeInteger(old.bytes) || old.bytes > 4096)) musicCoverUnavailable();
          this.maintain();
          return url.pathname === "/reserve" ? this.reserve(body, true) : url.pathname === "/dispatch" ? this.dispatch(body)
            : url.pathname === "/settle" ? this.settle(body) : this.charge(body);
        }
      } catch { return errorResponse("minimax_music_cover_unavailable", "Cover ledger request is unavailable", 503); }
    }
    this.maintain();
    if (request.method === "GET" && url.pathname === "/status") {
      const policyId = url.searchParams.get("policy_id"), windowKey = url.searchParams.get("window_key"), limit = numberParam(url, "limit_micros");
      if (!policyId || !windowKey || limit == null) return errorResponse("invalid_budget_request", "policy_id, window_key, and limit_micros are required", 400);
      const spent = this.effectiveSpent(windowKey, url.searchParams.get("scope_key"));
      const result = { policyId, windowKey, limitMicros: limit, spentMicros: spent, remainingMicros: Math.max(0, limit - spent) };
      if (cover) searchJsonBytes(result);
      return json(result);
    }
    if (request.method === "POST" && url.pathname === "/charge") return this.charge(await request.json<BudgetChargeRequest>());
    if (request.method === "POST" && url.pathname === "/reserve") return this.reserve(await request.json<BudgetReserveRequest>());
    if (request.method === "POST" && url.pathname === "/dispatch") return this.dispatch(await request.json<{ reservationId: string }>());
    if (request.method === "POST" && url.pathname === "/settle") return this.settle(await request.json<BudgetSettleRequest>());
    return errorResponse("route_not_found", "route not found", 404);
  }

  async alarm(): Promise<void> {
    this.maintain();
    await this.scheduleAlarm();
  }

  private async charge(request: BudgetChargeRequest): Promise<Response> {
    if (![request.chargeId, request.policyId, request.windowKey, request.scopeKey, request.capability].every(value => typeof value === "string" && value.length > 0)
      || !Number.isSafeInteger(request.amountMicros) || request.amountMicros < 0) return errorResponse("invalid_budget_charge", "charge fields and non-negative safe integer amount are required", 400);
    const existing = first<{ window_key: string; policy_id: string; reserved_micros: number; budget_scope_key: string | null; settled: number; dispatch_started: number }>(this.sql.exec("SELECT window_key, policy_id, reserved_micros, budget_scope_key, settled, dispatch_started FROM budget_reservations WHERE reservation_id = ?", request.chargeId));
    if (existing && (existing.window_key !== request.windowKey || existing.policy_id !== request.policyId || existing.budget_scope_key !== request.scopeKey || existing.reserved_micros !== request.amountMicros || existing.settled !== 1 || existing.dispatch_started !== 1)) return errorResponse("budget_charge_conflict", "charge conflicts with its retained receipt", 409);
    if (!existing) this.sql.exec("INSERT INTO budget_reservations (reservation_id, window_key, policy_id, reserved_micros, created_at_ms, settled, dispatch_started, budget_scope_key) VALUES (?, ?, ?, ?, ?, 1, 1, ?)", request.chargeId, request.windowKey, request.policyId, request.amountMicros, Date.now(), request.scopeKey);
    await this.scheduleAlarm();
    return json({ charged: true, chargeId: request.chargeId });
  }

  private reserve(request: BudgetReserveRequest, cover = false): Response {
    const reply = (value: unknown) => { if (cover) searchJsonBytes(value); return json(value); };
    const existing = first<{ window_key: string; policy_id: string; reserved_micros: number; budget_scope_key: string | null; dispatch_started: number; settled: number; created_at_ms: number }>(this.sql.exec("SELECT window_key, policy_id, reserved_micros, budget_scope_key, dispatch_started, settled, created_at_ms FROM budget_reservations WHERE reservation_id = ?", request.reservationId));
    if (existing) {
      const spent = this.effectiveSpent(existing.window_key, existing.budget_scope_key);
      const dispatched = request.dispatched === true && existing.dispatch_started === 1 && existing.settled === 0 && existing.created_at_ms + reservationLeaseMs > Date.now();
      return reply({ allowed: true, policyId: existing.policy_id, windowKey: existing.window_key, chargedMicros: existing.reserved_micros, spentMicros: spent, remainingMicros: Math.max(0, request.limitMicros - spent), ...(dispatched ? { dispatched: true } : {}) });
    }
    const spent = this.effectiveSpent(request.windowKey, request.scopeKey);
    const remaining = Math.max(0, request.limitMicros - spent);
    if (request.costMicros > remaining) return reply({ allowed: false, policyId: request.policyId, windowKey: request.windowKey, chargedMicros: 0, spentMicros: spent, remainingMicros: remaining });
    this.sql.exec("INSERT INTO budget_reservations (reservation_id, window_key, policy_id, reserved_micros, created_at_ms, settled, dispatch_started, budget_scope_key) VALUES (?, ?, ?, ?, ?, 0, ?, ?)", request.reservationId, request.windowKey, request.policyId, request.costMicros, Date.now(), request.dispatched === true ? 1 : 0, request.scopeKey ?? null);
    void this.scheduleAlarm();
    const next = spent + request.costMicros;
    return reply({ allowed: true, policyId: request.policyId, windowKey: request.windowKey, chargedMicros: request.costMicros, spentMicros: next, remainingMicros: Math.max(0, request.limitMicros - next), ...(request.dispatched === true ? { dispatched: true } : {}) });
  }

  private dispatch(request: { reservationId: string }): Response {
    const reservation = first<{ created_at_ms: number; settled: number }>(this.sql.exec("SELECT created_at_ms, settled FROM budget_reservations WHERE reservation_id = ?", request.reservationId));
    if (!reservation || reservation.settled !== 0 || reservation.created_at_ms + reservationLeaseMs <= Date.now()) return errorResponse("budget_reservation_expired", "budget reservation is no longer available for dispatch", 409);
    // Egress is allowed only after both ledger owners record this transition.
    // A crash after this point cannot prove that upstream work was free.
    this.sql.exec("UPDATE budget_reservations SET dispatch_started = 1 WHERE reservation_id = ?", request.reservationId);
    return json({ dispatched: true });
  }

  private settle(request: BudgetSettleRequest): Response {
    const reservation = first<{ window_key: string; reserved_micros: number; settled: number; dispatch_started: number; budget_scope_key: string | null }>(this.sql.exec("SELECT window_key, reserved_micros, settled, dispatch_started, budget_scope_key FROM budget_reservations WHERE reservation_id = ?", request.reservationId));
    if (!reservation) return errorResponse("budget_reservation_missing", "budget settlement has no retained reservation receipt", 404);
    if (!Number.isSafeInteger(request.actualCostMicros) || request.actualCostMicros < 0) return errorResponse("invalid_budget_settlement", "actual cost must be a non-negative safe integer", 400);
    if ((reservation.settled === 1 && reservation.reserved_micros !== request.actualCostMicros) || (!reservation.dispatch_started && request.actualCostMicros !== 0)) return errorResponse("budget_settlement_conflict", "budget settlement conflicts with its retained receipt", 409);
    const current = this.effectiveSpent(reservation.window_key, reservation.budget_scope_key);
    const next = Math.max(0, current - reservation.reserved_micros) + request.actualCostMicros;
    this.sql.exec("UPDATE budget_reservations SET reserved_micros = ?, settled = 1 WHERE reservation_id = ?", request.actualCostMicros, request.reservationId);
    return json({ settled: true, chargedMicros: request.actualCostMicros, spentMicros: next });
  }

  private effectiveSpent(windowKey: string, scopeKey: string | null = null): number {
    const window = first<{ spent_micros: number }>(this.sql.exec("SELECT spent_micros FROM budget_windows WHERE window_key = ?", windowKey))?.spent_micros ?? 0;
    // Untyped receipts remain shared legacy debt; their original scope is unknown.
    // Older callers omit scope and must still count every charge in the window.
    const reservations = first<{ spent_micros: number }>(this.sql.exec("SELECT COALESCE(SUM(reserved_micros), 0) AS spent_micros FROM budget_reservations WHERE window_key = ? AND (? IS NULL OR budget_scope_key IS NULL OR budget_scope_key = ?)", windowKey, scopeKey, scopeKey))?.spent_micros ?? 0;
    return Math.max(0, window) + Math.max(0, reservations);
  }

  private maintain(): void {
    const now = Date.now();
    // Expiry ends admission, not charge ownership. Undispatched work is known
    // zero; dispatched work keeps its bound in state 2 until one authoritative
    // settlement moves it to final state 1. Both receipts have bounded retention.
    this.sql.exec("UPDATE budget_reservations SET reserved_micros = 0, settled = 1 WHERE settled = 0 AND dispatch_started = 0 AND created_at_ms <= ?", now - reservationLeaseMs);
    this.sql.exec("UPDATE budget_reservations SET settled = 2 WHERE settled = 0 AND dispatch_started = 1 AND created_at_ms <= ?", now - reservationLeaseMs);
    this.sql.exec("DELETE FROM budget_reservations WHERE settled != 0 AND created_at_ms < ?", now - chargeRetentionMs);
  }

  private async scheduleAlarm(): Promise<void> {
    if (await this.state.storage.getAlarm()) return;
    const pending = first(this.sql.exec("SELECT reservation_id FROM budget_reservations WHERE settled = 0 LIMIT 1"));
    const any = pending ?? first(this.sql.exec("SELECT reservation_id FROM budget_reservations LIMIT 1"));
    if (any) await this.state.storage.setAlarm(Date.now() + (pending ? reservationLeaseMs : 86_400_000));
  }

  private ensureSchema(): void {
    this.sql.exec("CREATE TABLE IF NOT EXISTS budget_windows (window_key TEXT PRIMARY KEY, policy_id TEXT NOT NULL, spent_micros INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS budget_reservations (reservation_id TEXT PRIMARY KEY, window_key TEXT NOT NULL, policy_id TEXT NOT NULL, reserved_micros INTEGER NOT NULL, created_at_ms INTEGER NOT NULL, settled INTEGER NOT NULL, dispatch_started INTEGER NOT NULL DEFAULT 1, budget_scope_key TEXT)");
    let columns = new Set(rows<{ name: string }>(this.sql.exec("PRAGMA table_info(budget_reservations)")).map((row) => row.name));
    if (!columns.has("created_at_ms")) {
      for (const reservation of rows<{ window_key: string; policy_id: string; reserved_micros: number }>(this.sql.exec("SELECT window_key, policy_id, reserved_micros FROM budget_reservations"))) {
        const spent = first<{ spent_micros: number }>(this.sql.exec("SELECT spent_micros FROM budget_windows WHERE window_key = ?", reservation.window_key))?.spent_micros ?? 0;
        this.sql.exec("INSERT INTO budget_windows (window_key, policy_id, spent_micros) VALUES (?, ?, ?) ON CONFLICT(window_key) DO UPDATE SET spent_micros = excluded.spent_micros", reservation.window_key, reservation.policy_id, Math.max(0, spent - reservation.reserved_micros));
      }
      this.sql.exec("ALTER TABLE budget_reservations ADD COLUMN created_at_ms INTEGER NOT NULL DEFAULT 0");
      this.sql.exec("UPDATE budget_reservations SET created_at_ms = ? WHERE created_at_ms = 0", Date.now());
      columns = new Set(rows<{ name: string }>(this.sql.exec("PRAGMA table_info(budget_reservations)")).map((row) => row.name));
    }
    if (!columns.has("settled")) this.sql.exec("ALTER TABLE budget_reservations ADD COLUMN settled INTEGER NOT NULL DEFAULT 0");
    // Existing and older-version reservations lack dispatch evidence. Preserve
    // their bound rather than refunding potentially completed provider work.
    if (!columns.has("dispatch_started")) this.sql.exec("ALTER TABLE budget_reservations ADD COLUMN dispatch_started INTEGER NOT NULL DEFAULT 1");
    if (!columns.has("budget_scope_key")) this.sql.exec("ALTER TABLE budget_reservations ADD COLUMN budget_scope_key TEXT");
    this.sql.exec("CREATE INDEX IF NOT EXISTS budget_reservations_created_at ON budget_reservations (created_at_ms)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS budget_reservations_pending ON budget_reservations (settled, created_at_ms)");
  }
}

export class UsageLedgerObject implements DurableObject {
  private completedMaintenance?: { at: number; deadline: number };
  private sql: SqlStorage;
  private state: DurableObjectState;
  constructor(state: DurableObjectState) { this.state = state; this.sql = state.storage.sql; this.ensureSchema(); }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/ingest") {
      const event = request.headers.get(musicCoverControlHeader) === musicCoverControlVersion
        ? await readCoverControlRequest(request) as UsageEvent : await request.json<UsageEvent>();
      if (typeof event?.id !== "string" || !event.id.length || !Number.isSafeInteger(event.occurred_at_ms) || event.occurred_at_ms < 0) return errorResponse("invalid_usage_event", "id must be a nonempty string and occurred_at_ms must be a nonnegative safe integer", 400);
      const now = Date.now(), cutoff = this.retentionCutoff(now);
      this.relieveUsagePressure();
      const retentionPending = this.cleanup(cutoff, usageForegroundRetentionBatchSize, event.id);
      const receipt = this.ingest(event, cutoff);
      // Drain the report arrival log at the rate it fills. Best effort: the canonical write has
      // committed, so a maintenance failure must not withhold its receipt.
      try { this.state.storage.transactionSync(() => maintainUsageVisibility(this.sql, now)); }
      catch { console.log(JSON.stringify({ event: "usage_visibility_maintenance_failed" })); }
      await this.scheduleUsageAlarm(now, true, retentionPending, receipt.outcome === "stored" ? event.occurred_at_ms : null);
      return json(receipt);
    }
    // Internal DO transport only; never forwarded from a public mutation route.
    if (request.method === "POST" && url.pathname === "/complete-usage") {
      try {
        const input = await readJson<unknown>(request, undefined, 1024 * 1024);
        const result = this.state.storage.transactionSync(() => dispatchCompleteUsageShard(this.sql, input));
        // A report read wakes an idle or newly upgraded shard so its cells catch up.
        this.wakeUsageAlarm(Date.now());
        return json(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        const category = usageTransportFailure(error) === "storage_full" ? "storage_full"
          : /SQLITE|SQL error/i.test(message) ? "sql" : "other";
        console.log(JSON.stringify({ event: "usage_report_read_failed", category, databaseSize: this.sql.databaseSize }));
        return json({ kind: "unavailable", reason: "source", category });
      }
    }
    if (request.method === "POST" && (url.pathname === "/personal-report" || url.pathname === "/personal-events")) {
      const body = await request.json<{ query: UsageReportQuery; limit: number; before?: UsageEventPosition; includeEqualId?: boolean }>();
      const { range } = body.query;
      range.retentionStart = Math.max(range.retentionStart, this.retentionCutoff(Date.now()));
      range.from = Math.max(range.from, Math.min(range.to, range.retentionStart));
      try {
        return json(url.pathname === "/personal-report" ? queryUsageReport(this.sql, body.query) : queryUsageEvents(this.sql, body.query, body.limit, body.before, body.includeEqualId));
      } catch (error) {
        if (error instanceof UsageVisibilityError && error.reason === "capacity") return errorResponse("usage_range_too_large", "choose a shorter usage range", 422);
        throw error;
      }
    }
    // Private object binding only. No public Worker route dispatches this operation.
    // Empty options are deliberately a read-only dry run; historical apply is explicit.
    if (request.method === "POST" && url.pathname === "/reporting-migration") {
      const options = await request.json<UsageReportMigrationOptions>();
      return json(migrateUsageReport(this.sql, fn => this.state.storage.transactionSync(fn), options));
    }
    if (request.method === "GET" && url.pathname === "/grant-usage") {
      const days = Number(url.searchParams.get("days"));
      const policyId = url.searchParams.get("policy_id");
      if (!policyId || !Number.isInteger(days) || days < 1 || days > 31) return errorResponse("invalid_usage_range", "policy_id and days from 1 to 31 are required", 400);
      const now = Date.now(), cutoff = this.retentionCutoff(now);
      if (this.cleanup(cutoff)) this.wakeUsageAlarm(now);
      return this.grantUsage(policyId, days, now, cutoff);
    }
    if (request.method === "POST" && url.pathname === "/daily-usage") {
      const { policyId, scope, now } = await request.json<{ policyId: string; scope: UsageEventScope; now: number }>();
      if (!policyId || !Number.isSafeInteger(now) || !(scope?.kind === "admin" || (scope?.kind === "principal" && normalizeEmail(scope.id)))) {
        return errorResponse("invalid_usage_scope", "invalid daily read", 400);
      }
      const { daily: from } = usageCutoffs(now);
      if (this.retentionCutoff(Date.now()) > from || !usageRollupProgress(this.sql).complete) {
        this.wakeUsageAlarm(Date.now());
        return errorResponse("usage_unavailable", "daily totals unavailable", 503);
      }
      const owner = rollupOwnerCondition(this.sql, scope);
      return json(rows(this.sql.exec(`SELECT day_start_ms AS dayStartMs, SUM(request_count) AS calls,
        SUM(success_count) AS successes, SUM(total_tokens) AS reportedTokens
        FROM (SELECT day_start_ms, request_count, success_count, total_tokens
        FROM usage_rollups ${owner ? "INDEXED BY usage_rollups_owner" : "NOT INDEXED"}
        WHERE policy_id = ? AND day_start_ms >= ? AND day_start_ms < ? ${owner ? "AND " + owner.where : ""}
        UNION ALL SELECT day_start_ms, request_count, success_count, ${quarterDayTokens}
        FROM usage_quarter_days WHERE policy_id = ? AND day_start_ms >= ? AND day_start_ms < ? ${scope.kind === "principal" ? "AND principal_key = ?" : ""})
        GROUP BY day_start_ms ORDER BY day_start_ms`, policyId, from, from + 30 * usageDayMs, ...(owner?.params ?? []),
        policyId, from, from + 30 * usageDayMs, ...(scope.kind === "principal" ? [normalizeEmail(scope.id)!] : []))));
    }
    if (request.method === "POST" && url.pathname === "/credential-activity") {
      const { policyId, principal, credentialIds, now } = await request.json<{ policyId: string; principal: string; credentialIds: string[]; now: number }>();
      const owner = normalizeEmail(principal);
      const cutoff = this.retentionCutoff(now), { daily: from } = usageCutoffs(now, 7);
      if (!owner || cutoff > from || !usageRollupProgress(this.sql).complete) {
        await this.scheduleUsageAlarm();
        return errorResponse("activity_unavailable", "credential activity unavailable", 503);
      }
      // Match the rollup trigger's projected owner, including raw rollback aliases.
      const owners = JSON.stringify(rollupPrincipalKeys(this.sql, owner));
      const ids = JSON.stringify(credentialIds), until = from + 7 * usageDayMs;
      const activity = rows(this.sql.exec(`WITH historical AS MATERIALIZED (
        SELECT k.value AS key_id, (SELECT last_ms FROM usage_quarters INDEXED BY usage_quarter_activity
          WHERE policy_id = ? AND principal_key = ? AND ledger_key = k.value AND principal_nontext = 0 AND slot_ms >= ?
          ORDER BY slot_ms DESC, last_ms DESC LIMIT 1) AS lastActiveAt,
          COALESCE(SUM(d.request_count), 0) AS calls, COALESCE(SUM(d.total_tokens_high * 67108864 + d.total_tokens_low), 0) AS tokens
        FROM json_each(?) k LEFT JOIN usage_quarter_days d INDEXED BY usage_quarter_days_key ON d.policy_id = ? AND d.principal_key = ? AND d.ledger_key = k.value
          AND d.principal_nontext = 0 AND d.day_start_ms >= ? AND d.day_start_ms < ? GROUP BY k.value
      ), recent AS (SELECT k.value AS credentialId,
        COALESCE(SUM(r.request_count), 0) AS calls, COALESCE(SUM(r.total_tokens), 0) AS tokens,
        -- Cap the index walk before filtering former owners. A miss means unknown, not unused.
        (SELECT CASE WHEN COUNT(*) > 64 AND MAX(CASE WHEN position <= 64 THEN owned_at END) IS NULL THEN -1
          ELSE MAX(CASE WHEN position <= 64 THEN owned_at END) END FROM (
          SELECT ROW_NUMBER() OVER () AS position, CASE WHEN json_quote(event_owner) IN (SELECT value FROM json_each(?)) THEN occurred_at_ms END AS owned_at FROM (
          SELECT occurred_at_ms, COALESCE(principal_key, principal_id) AS event_owner
          FROM usage_events INDEXED BY usage_events_policy_credential
          WHERE policy_id = ? AND credential_id = k.value AND occurred_at_ms >= ?
          ORDER BY occurred_at_ms DESC LIMIT 65
        ))) AS lastActiveAt
        FROM json_each(?) AS k LEFT JOIN usage_rollups AS r INDEXED BY usage_rollups_owner
          ON r.principal_key IN (SELECT value FROM json_each(?)) AND r.policy_id = ? AND r.credential_key = json_quote(k.value)
          AND r.principal_nontext = 0 AND r.day_start_ms >= ? AND r.day_start_ms < ?
        GROUP BY k.value)
        SELECT credentialId, recent.calls + COALESCE(h.calls, 0) AS calls, recent.tokens + COALESCE(h.tokens, 0) AS tokens,
          CASE WHEN recent.lastActiveAt = -1 THEN NULL WHEN recent.lastActiveAt IS NULL OR h.lastActiveAt > recent.lastActiveAt THEN h.lastActiveAt ELSE recent.lastActiveAt END AS lastActiveAt
        FROM recent LEFT JOIN historical h ON h.key_id = recent.credentialId ORDER BY credentialId`,
        policyId, owner, cutoff, ids, policyId, owner, from, until, owners, policyId, cutoff, ids, owners, policyId, from, until));
      return json({ from, activity });
    }
    if (request.method === "GET" && url.pathname === "/snapshot") {
      const kind = url.searchParams.get("events"), id = url.searchParams.get("event_owner");
      if (kind !== "admin" && !(kind === "principal" && id !== null) && !(kind === "credential" && id)) return errorResponse("invalid_usage_scope", "an explicit usage event scope is required", 400);
      const pending = this.backfillAttribution();
      const now = Date.now(), cutoff = this.retentionCutoff(now), retentionPending = this.cleanup(cutoff);
      const snapshot = this.snapshot(url.searchParams.getAll("policy_id"), kind === "admin" ? { kind } : { kind, id: id! }, Math.min(100, Number(url.searchParams.get("limit")) || 100), pending, now, cutoff, retentionPending);
      await this.scheduleUsageAlarm(now, false, retentionPending);
      return json(snapshot);
    }
    return errorResponse("route_not_found", "route not found", 404);
  }

  async alarm(info?: AlarmInvocationInfo): Promise<void> {
    this.completedMaintenance = undefined;
    this.relieveUsagePressure();
    const constrained = info?.isRetry || cellPauseReason(this.sql) !== undefined;
    const retentionPending = this.cleanup(this.retentionCutoff(Date.now()), constrained ? 128 : usageRetentionBatchSize);
    if (constrained && retentionPending) {
      await this.state.storage.setAlarm(Date.now() + usageRollupAlarmMs);
      return;
    }
    this.state.storage.transactionSync(() => maintainUsageVisibility(this.sql));
    const attributionPending = this.backfillAttribution();
    const before = usageRollupProgress(this.sql).last_rowid;
    backfillUsageRollups(this.sql, fn => this.state.storage.transactionSync(fn));
    const progress = usageRollupProgress(this.sql);
    if (!progress.complete || attributionPending) {
      if (Math.floor(progress.last_rowid / 100_000) !== Math.floor(before / 100_000)) console.log(JSON.stringify({ event: "usage_rollup_maintenance", databaseSize: this.sql.databaseSize, ...progress }));
      await this.state.storage.setAlarm(Date.now() + usageRollupAlarmMs);
      return;
    }
    // Report cells fold only after attribution, so its backfill UPDATEs never reset them.
    // Derived cells never stop the existing maintenance cadence.
    const now = Date.now();
    // Reclaim an unread projection first: it can hold a third of the shard.
    this.state.storage.transactionSync(() => maintainUsageTiers(this.sql, now));
    const tierDue = nextTierMaintenance(this.sql);
    let reclaim: ReturnType<typeof reclaimUsageReportProjection> = "idle";
    try { reclaim = this.state.storage.transactionSync(() => reclaimUsageReportProjection(this.sql)); }
    catch { console.log(JSON.stringify({ event: "usage_report_projection_reclaim_failed" })); }
    if (reclaim === "done") console.log(JSON.stringify({ event: "usage_report_projection_reclaimed", databaseSize: this.sql.databaseSize }));
    let repair: ReturnType<typeof repairUsageReportProjection> = "idle";
    try { repair = this.state.storage.transactionSync(() => repairUsageReportProjection(this.sql)); }
    catch { console.log(JSON.stringify({ event: "usage_report_projection_repair_failed" })); }
    if (repair === "done") console.log(JSON.stringify({ event: "usage_report_projection_repaired" }));
    let cells: number | null = null;
    try { cells = this.state.storage.transactionSync(() => maintainUsageReportCells(this.sql, now)); }
    catch {
      cells = now + usageReportRetryMs;
      console.log(JSON.stringify({ event: "usage_report_cells_failed" }));
    }
    if (retentionPending || reclaim === "more" || repair === "more" || cells !== null && cells <= now) { await this.state.storage.setAlarm(now + usageRollupAlarmMs); return; }
    const hasEvents = first(this.sql.exec("SELECT 1 FROM usage_events LIMIT 1")) !== undefined;
    console.log(JSON.stringify({ event: "usage_rollup_maintenance", hasEvents, databaseSize: this.sql.databaseSize, ...progress }));
    if (hasEvents || Number.isFinite(tierDue)) {
      await this.state.storage.setAlarm(Math.max(now + usageRollupAlarmMs, Math.min(now + usageDayMs, cells ?? Infinity, tierDue)));
      this.completedMaintenance = { at: now, deadline: tierDue };
    }
  }

  private relieveUsagePressure(): void {
    if (usageTierEmergency(this.sql) && usageReportProjectionLive(this.sql)) {
      this.state.storage.transactionSync(() => reclaimPressureProjection(this.sql));
    }
  }

  private wakeUsageAlarm(now: number): void {
    const wake = this.scheduleUsageAlarm(now, true).catch(() => undefined);
    this.state.waitUntil?.(wake);
  }

  private async scheduleUsageAlarm(now = Date.now(), cells = false, retentionPending?: boolean, insertedAt?: number | null): Promise<void> {
    const alarm = await this.state.storage.getAlarm();
    const soon = now + usageRollupAlarmMs;
    if (alarm !== null && alarm <= soon) return;
    const urgent = (retentionPending ?? this.retentionDue(this.retentionCutoff(now))) || !usageRollupProgress(this.sql).complete
      || !first<{ complete: number }>(this.sql.exec("SELECT complete FROM usage_attribution_migration WHERE id = 1"))!.complete
      || cells && (usageReportProjectionReclaimDue(this.sql) || usageReportProjectionRepairDue(this.sql));
    if (urgent) return this.state.storage.setAlarm(soon);
    const due = !cells ? null : usageReportCellsDue(this.sql, Number(first<{ max: number }>(this.sql.exec("SELECT COALESCE(MAX(rowid), 0) AS max FROM usage_events"))!.max));
    const tier = nextTierMaintenance(this.sql);
    const incoming = insertedAt == null ? Infinity : detailDeadline(this.sql, insertedAt);
    const justScheduled = alarm === null && this.completedMaintenance !== undefined && now <= this.completedMaintenance.at
      && this.completedMaintenance.deadline === tier && tier > this.completedMaintenance.at && insertedAt !== null;
    const next = Math.max(soon, Math.min(now + usageDayMs, due ?? Infinity, incoming, justScheduled ? Infinity : tier));
    if (alarm === null || alarm > next) await this.state.storage.setAlarm(next);
  }

  private ingest(event: UsageEvent, cutoff: number): UsageIngestReceipt {
    // A retained ID owns its first payload and time, even if a replay carries an
    // expired timestamp. Cleanup and admission use the same retention boundary.
    if (first(this.sql.exec("SELECT id FROM usage_events WHERE id = ?", event.id))) return { eventId: event.id, outcome: "duplicate" };
    const receipt = first<{ occurred_at_ms: number }>(this.sql.exec("SELECT occurred_at_ms FROM usage_receipts WHERE id = ?", event.id));
    if (receipt && receipt.occurred_at_ms >= cutoff) return { eventId: event.id, outcome: "duplicate" };
    if (event.occurred_at_ms < cutoff) return { eventId: event.id, outcome: "expired_by_retention" };
    event.policy_id ||= event.key_id;
    this.state.storage.transactionSync(() => withUsageReportPair(this.sql, () => {
      if (receipt) this.sql.exec("DELETE FROM usage_receipts WHERE id = ? AND occurred_at_ms < ?", event.id, cutoff);
      // Decided before the canonical insert advances the coverage generation. An unread projection is not extended.
      const projected = usageReportProjectionLive(this.sql);
      const inserted = first<{ id: string }>(this.sql.exec(
        "INSERT INTO usage_events (id, occurred_at_ms, tenant_id, policy_id, provider, status, status_code, input_tokens, output_tokens, total_tokens, actual_cost_micros, event_json, grant_key, grant_lane, principal_id, principal_key, credential_id, cost_basis, principal_nontext) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
        event.id, event.occurred_at_ms, event.tenant_id, event.policy_id, event.provider, event.status, event.status_code,
        event.input_tokens, event.output_tokens, event.total_tokens, event.actual_cost_micros, JSON.stringify(event), event.grant_key ?? null, event.grant_lane ?? null,
        ...usageAttribution(event),
      ));
      if (inserted?.id !== event.id) throw new Error("usage ledger did not confirm insertion");
      if (projected && !insertUsageReportEvent(this.sql, event)) throw new Error("usage ledger did not confirm reporting projection");
    }));
    return { eventId: event.id, outcome: "stored" };
  }

  private grantUsage(policyId: string, days: number, until: number, cutoff: number): Response {
    const since = until - days * usageDayMs, retainedSince = Math.max(since, cutoff);
    const grouped = new Map<string, GrantUsageRow>();
    const collect = (partial: Iterable<GrantUsageRow>) => {
      for (const row of partial) {
        const id = JSON.stringify([row.day, row.provider, row.grantKey, row.grantLane, row.model]);
        const group = grouped.get(id);
        if (group) {
          for (const key of grantUsageMetrics) group[key] += row[key];
        } else {
          if (grouped.size === 8192) return errorResponse("usage_range_too_large", "choose a shorter range; grant usage exceeds 8192 groups", 422);
          grouped.set(id, row);
        }
      }
    };
    const historical = this.sql.exec(`SELECT strftime('%Y-%m-%d', slot_ms / 1000, 'unixepoch') AS day,
      provider, NULLIF(grant_key, x'') AS grantKey, NULLIF(grant_lane, x'') AS grantLane, NULLIF(model, x'') AS model,
      SUM(request_count) AS requests, SUM(input_tokens) AS inputTokens, SUM(output_tokens) AS outputTokens,
      SUM(cachedInputTokens + grant_read_delta) AS cacheReadTokens, SUM(cacheWriteInputTokens + grant_write_delta) AS cacheWriteTokens,
      SUM(actual_cost_micros) AS costMicros
      FROM usage_quarters INDEXED BY usage_quarter_grants WHERE policy_id = ?
        AND CAST(slot_ms / ${usageDayMs} AS INTEGER) BETWEEN ? AND ? AND slot_ms >= ? AND slot_ms <= ?
      GROUP BY CAST(slot_ms / ${usageDayMs} AS INTEGER), provider, grant_key, grant_lane, model LIMIT 8193`,
      policyId, Math.floor(retainedSince / usageDayMs), Math.floor(until / usageDayMs), retainedSince, until);
    const overflow = collect(historical as unknown as Iterable<GrantUsageRow>);
    if (overflow) return overflow;
    // Bound SQLite's grouping sorter by input rows, not output groups. Rowid
    // seeks visit the retained table once, including gaps and out-of-range rows.
    const batchSize = 4096;
    let after: number | null = null;
    while (true) {
      const lower: string = after === null ? "" : "rowid > ? AND ";
      const bindings: number[] = after === null ? [] : [after];
      const page = first<{ last: number | null; count: number }>(this.sql.exec(`SELECT MAX(rowid) AS last, COUNT(*) AS count FROM (
        SELECT rowid FROM usage_events NOT INDEXED WHERE ${lower}policy_id = ? AND occurred_at_ms >= ? AND occurred_at_ms <= ? ORDER BY rowid LIMIT ?
      )`, ...bindings, policyId, retainedSince, until, batchSize));
      if (page?.last == null) break;
      const partial = this.sql.exec(`SELECT
        strftime('%Y-%m-%d', occurred_at_ms / 1000, 'unixepoch') AS day,
        provider, grant_key AS grantKey, grant_lane AS grantLane,
        json_extract(event_json, '$.model') AS model,
        COUNT(*) AS requests, COALESCE(SUM(input_tokens), 0) AS inputTokens,
        COALESCE(SUM(output_tokens), 0) AS outputTokens,
        COALESCE(SUM(json_extract(event_json, '$.cached_input_tokens')), 0) AS cacheReadTokens,
        COALESCE(SUM(json_extract(event_json, '$.cache_write_input_tokens')), 0) AS cacheWriteTokens,
        COALESCE(SUM(actual_cost_micros), 0) AS costMicros
        FROM usage_events NOT INDEXED WHERE ${lower}rowid <= ? AND policy_id = ? AND occurred_at_ms >= ? AND occurred_at_ms <= ?
        GROUP BY day, provider, grant_key, grant_lane, model`, ...bindings, page.last, policyId, retainedSince, until) as unknown as Iterable<GrantUsageRow>;
      const error = collect(partial);
      if (error) return error;
      after = page.last;
      if (page.count < batchSize) break;
    }
    const daily = [...grouped.values()].sort((left, right) => {
      for (const key of ["day", "provider", "grantKey", "grantLane", "model"] as const) {
        const order = compareSqlText(left[key], right[key]);
        if (order) return order;
      }
      return 0;
    });
    const grants = new Map<string, GrantUsageSnapshot["grants"][number]>();
    const lanes = new Map<string, GrantUsageSnapshot["lanes"][number]>();
    for (const row of daily) {
      const grantId = JSON.stringify([row.provider, row.grantKey, row.grantLane]);
      const laneId = JSON.stringify([row.provider, row.grantLane]);
      const grant = grants.get(grantId) ?? { provider: row.provider, grantKey: row.grantKey, grantLane: row.grantLane, ...emptyGrantUsage() };
      const lane = lanes.get(laneId) ?? { provider: row.provider, grantLane: row.grantLane, ...emptyGrantUsage() };
      for (const key of grantUsageMetrics) { grant[key] += row[key]; lane[key] += row[key]; }
      grants.set(grantId, grant); lanes.set(laneId, lane);
    }
    return json({ days, since, until, retentionDays: usageWindowDays, grants: [...grants.values()], lanes: [...lanes.values()], daily } satisfies GrantUsageSnapshot);
  }

  // Builds one shard's usage snapshot. Shared totals cover every event in the
  // requested policies; recent events and personal totals are limited to the
  // caller's own rows; the admin scope instead gets a per-principal breakdown.
  private snapshot(policyIds: string[], scope: UsageEventScope, limit: number, pending: string | null, now: number, cutoff: number, retentionPending: boolean): UsageSnapshot {
    const { daily } = usageCutoffs(now, usageWindowDays);
    const uniquePolicyIds = [...new Set(policyIds.filter(Boolean))];
    const policies = { where: uniquePolicyIds.length ? `policy_id IN (${uniquePolicyIds.map(() => "?").join(", ")})` : "1", params: uniquePolicyIds };
    const range = restrict(policies, { where: "occurred_at_ms >= ?", params: [cutoff] });
    const owner = this.ownerCondition(range, scope, pending);
    // Ownership is filtered in SQL before LIMIT so other principals' rows never displace the caller's.
    const quarters = restrict(policies, { where: "slot_ms >= ?", params: [cutoff] });
    const compacted = !!first(this.sql.exec(`SELECT 1 FROM usage_quarters WHERE ${quarters.where} LIMIT 1`, ...quarters.params));
    const detailClock = cutoff + usageRetentionMs;
    const history = compacted ? snapshotHistory(cutoff) : '';
    const detail = compacted || usageTierActive(this.sql, detailClock) ? restrict(range, { where: "occurred_at_ms >= ?", params: [detailClock - usageDayMs] }) : range;
    const eventRange = owner ? restrict(detail, owner) : detail;
    const events = rows<{ event_json: string }>(this.sql.exec(`SELECT event_json FROM usage_events WHERE ${eventRange.where} ORDER BY occurred_at_ms DESC LIMIT ?`, ...eventRange.params, limit)).map((row) => JSON.parse(row.event_json));
    const rolled = !!usageRollupProgress(this.sql).complete;
    const source = rolled ? policies : range;
    const personal = rolled ? rollupOwnerCondition(this.sql, scope) : owner;
    const columns = rolled ? rollupSummaryColumns : usageSummaryColumns(pending);
    const table = (own = false) => {
      if (!rolled) return "usage_events";
      const rollups = `usage_rollups ${own ? "INDEXED BY usage_rollups_owner" : "NOT INDEXED"}`;
      if (!retentionPending) return rollups;
      const fullDays = Math.ceil(cutoff / usageDayMs) * usageDayMs;
      return `(SELECT policy_id, day_start_ms, provider, principal_key, credential_key, principal_nontext,
          request_count, success_count, error_count, total_tokens, actual_cost_micros, unpriced_request_count, input_tokens, output_tokens
        FROM ${rollups} WHERE day_start_ms >= ${fullDays}
        UNION ALL SELECT policy_id, ${fullDays - usageDayMs}, provider, json_quote(COALESCE(principal_key, principal_id)),
          json_quote(credential_id), principal_nontext, ${usageSummaryColumns(null)}
        FROM usage_events INDEXED BY usage_events_occurred_at WHERE occurred_at_ms >= ${cutoff} AND occurred_at_ms < ${fullDays}
        GROUP BY 1, 2, 3, 4, 5, 6)`;
    };
    const totals = (filter: SqlRange, own = false): UsageTotals => {
      const historical = !own || scope.kind === "admin" ? quarters : restrict(quarters, scope.kind === "credential"
        ? { where: "principal_key = x'' AND legacy_principal = x'' AND principal_nontext = 0 AND ledger_key = ?", params: [scope.id] }
        : { where: "principal_key = NULLIF(?, '')", params: [normalizeEmail(scope.id) ?? ""] });
      const day = rolled ? "day_start_ms" : "CAST(occurred_at_ms / 86400000 AS INTEGER) * 86400000";
      const result = rows(this.sql.exec(`WITH compact AS MATERIALIZED (
          SELECT ${day} AS day_start_ms, provider, ${columns} FROM ${table(own)}
          WHERE ${filter.where} GROUP BY policy_id, day_start_ms, provider
          ${compacted ? `UNION ALL SELECT slot_ms - slot_ms % ${usageDayMs} AS day_start_ms, provider, ${rollupSummaryColumns}
          FROM ${history} WHERE ${historical.where} GROUP BY policy_id, day_start_ms, provider` : ""}
        ) SELECT * FROM (
          SELECT 0 AS kind, NULL AS provider, NULL AS day_start_ms, ${rollupSummaryColumns} FROM compact
          UNION ALL SELECT 1, provider, NULL, ${rollupSummaryColumns} FROM compact GROUP BY provider
          UNION ALL SELECT 2, NULL, day_start_ms, ${rollupSummaryColumns} FROM compact WHERE day_start_ms >= ? GROUP BY day_start_ms
        ) ORDER BY kind, CASE WHEN kind = 1 THEN request_count END DESC, provider DESC, day_start_ms`, ...filter.params, ...(compacted ? historical.params : []), daily) as unknown as Iterable<RollupTotalRow>);
      return { summary: camelSummary(result.find(row => row.kind === 0) ?? emptySummary()),
        providers: result.filter(row => row.kind === 1).map(camelProvider), daily: result.filter(row => row.kind === 2).map(camelDaily) };
    };
    const snapshot: UsageSnapshot = { ledger: "durable_object", ...totals(source), events };
    if (personal) snapshot.personal = totals(restrict(source, personal), true);
    else {
      const current = this.principalTotals(source, columns, rolled, pending, table());
      snapshot.principals = compacted ? mergePrincipalUsage([...current, ...this.principalTotals(quarters, rollupSummaryColumns, true, null,
        `(SELECT policy_id, slot_ms, json_quote(COALESCE(NULLIF(principal_key, x''), NULLIF(legacy_principal, x''))) AS principal_key, json_quote(NULLIF(ledger_key, x'')) AS credential_key,
          request_count, success_count, error_count, total_tokens, actual_cost_micros, unpriced_request_count, input_tokens, output_tokens FROM ${history})`)]) : current;
    }
    return snapshot;
  }

  // Group by historical owner, falling back to credentials only for unattributed rows.
  private principalTotals(range: SqlRange, columns: string, rolled: boolean, pending: string | null, table: string): PrincipalUsage[] {
    const principal = rolled ? "json_extract(principal_key, '$')" : pending
      ? `CASE WHEN ${pending} THEN CASE WHEN json_type(event_json, '$.principal_id') = 'text' THEN json_extract(event_json, '$.principal_id') END ELSE principal_id END` : "principal_id";
    const credential = rolled ? "json_extract(credential_key, '$')" : pending
      ? `CASE WHEN ${pending} THEN json_extract(event_json, '$.credential_id') ELSE credential_id END` : "credential_id";
    const grouped = rows<PrincipalRow>(this.sql.exec(`SELECT ${principal} AS principal_id,
      CASE WHEN (${principal}) IS NULL THEN ${credential} END AS credential_id,
      ${columns} FROM ${table} WHERE ${range.where} GROUP BY 1, 2`, ...range.params) as unknown as Iterable<PrincipalRow>);
    return mergePrincipalUsage(grouped.map(({ principal_id, credential_id, ...summary }) => ({
      principalId: principal_id === null ? null : normalizeEmail(principal_id) ?? principal_id,
      credentialId: principal_id === null && typeof credential_id === "string" ? credential_id : null,
      summary: camelSummary(summary),
    })));
  }

  // Returns the SQL condition limiting rows to the caller's own events, or null for admin scope.
  private ownerCondition(range: SqlRange, scope: UsageEventScope, pending: string | null): SqlRange | null {
    if (scope.kind === "admin") return null;
    if (scope.kind === "credential") return pending
      ? { where: `((NOT (${pending}) AND principal_id IS NULL AND principal_nontext = 0 AND credential_id = ?) OR (${pending} AND json_extract(event_json, '$.principal_id') IS NULL AND json_extract(event_json, '$.credential_id') = ?))`, params: [scope.id, scope.id] }
      : { where: "principal_id IS NULL AND principal_nontext = 0 AND credential_id = ?", params: [scope.id] };
    const principal = normalizeEmail(scope.id);
    if (!principal) return { where: "0", params: [] };
    if (!pending) return { where: "principal_key = ?", params: [principal] };
    // SQLite lower/trim do not implement JS Unicode identity normalization.
    // Match retained raw IDs with the authority's normalizer, then filter in SQL
    // before LIMIT. Never derive historical ownership from today's credentials.
    const candidates = rows<{ principal_id: string }>(this.sql.exec(`SELECT DISTINCT json_extract(event_json, '$.principal_id') AS principal_id FROM usage_events WHERE ${range.where} AND ${pending} AND json_type(event_json, '$.principal_id') = 'text'`, ...range.params));
    const aliases = candidates.map((row) => row.principal_id).filter((id) => normalizeEmail(id) === principal);
    return { where: `((NOT (${pending}) AND principal_key = ?) OR (${pending} AND json_type(event_json, '$.principal_id') = 'text' AND json_extract(event_json, '$.principal_id') IN (SELECT value FROM json_each(?))))`, params: [principal, JSON.stringify(aliases)] };
  }

  // The fixed upper bound excludes new, already-projected ingests. Advance rows and
  // watermark atomically; pending rows retain JSON query semantics until visited.
  private backfillAttribution(): string | null {
    const migration = first<{ last_rowid: number; upper_rowid: number; complete: number }>(this.sql.exec("SELECT last_rowid, upper_rowid, complete FROM usage_attribution_migration WHERE id = 1"))!;
    if (migration.complete) return null;
    const batch = rows<{ rowid: number; event_json: string }>(this.sql.exec("SELECT rowid, event_json FROM usage_events WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ?", migration.last_rowid, migration.upper_rowid, usageAttributionBatchSize));
    const last = batch.at(-1)?.rowid ?? migration.upper_rowid;
    const complete = batch.length < usageAttributionBatchSize || last === migration.upper_rowid;
    this.state.storage.transactionSync(() => {
      for (const row of batch) this.sql.exec("UPDATE usage_events SET principal_id = ?, principal_key = ?, credential_id = ?, cost_basis = ?, principal_nontext = ? WHERE rowid = ?", ...usageAttribution(JSON.parse(row.event_json)), row.rowid);
      this.sql.exec("UPDATE usage_attribution_migration SET last_rowid = ?, complete = ? WHERE id = 1", last, complete ? 1 : 0);
    });
    return complete ? null : `(rowid > ${last} AND rowid <= ${migration.upper_rowid})`;
  }

  private retentionCutoff(now: number): number {
    const floor = first<{ retention_cutoff: number; observed_clock: number }>(this.sql.exec("SELECT retention_cutoff, observed_clock FROM usage_report_visibility WHERE id = 1"))!;
    return Math.max(Math.max(now, floor.observed_clock) - usageRetentionMs, floor.retention_cutoff);
  }

  private retentionDue(cutoff: number): boolean {
    return !!first(this.sql.exec("SELECT 1 FROM usage_events INDEXED BY usage_events_occurred_at WHERE occurred_at_ms < ? LIMIT 1", cutoff))
      || !!first(this.sql.exec("SELECT 1 FROM usage_report_events INDEXED BY usage_report_retention WHERE occurred_at_ms < ? LIMIT 1", cutoff));
  }

  private cleanup(cutoff: number, batch = usageForegroundRetentionBatchSize, eventId?: string): boolean {
    let more = false;
    this.state.storage.transactionSync(() => withUsageReportPair(this.sql, () => withUsageRetention(this.sql, cutoff, expired => {
      if (eventId !== undefined) {
        if (expired) expireUsageDetail(this.sql, cutoff, batch, eventId);
        else this.sql.exec("DELETE FROM usage_events WHERE id = ? AND occurred_at_ms < ?", eventId, cutoff);
        this.sql.exec("DELETE FROM usage_report_events WHERE id = ? AND occurred_at_ms < ?", eventId, cutoff);
      }
      more = (expired && expireUsageDetail(this.sql, cutoff, batch) === batch) || rows(this.sql.exec(`DELETE FROM usage_report_events WHERE rowid IN (
        SELECT rowid FROM usage_report_events INDEXED BY usage_report_retention WHERE occurred_at_ms < ? ORDER BY occurred_at_ms LIMIT ?
      ) RETURNING 1`, cutoff, batch)).length === batch;
    })));
    return more && this.retentionDue(cutoff);
  }
  private ensureSchema(): void {
    this.sql.exec("CREATE TABLE IF NOT EXISTS usage_events (id TEXT PRIMARY KEY, occurred_at_ms INTEGER NOT NULL, tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, provider TEXT NOT NULL, status TEXT NOT NULL, status_code INTEGER, input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER, actual_cost_micros INTEGER NOT NULL, event_json TEXT NOT NULL)");
    this.state.storage.transactionSync(() => {
      const columns = new Set(rows<{ name: string }>(this.sql.exec("PRAGMA table_info(usage_events)")).map(row => row.name));
      if (!columns.has("grant_key")) this.sql.exec("ALTER TABLE usage_events ADD COLUMN grant_key TEXT");
      if (!columns.has("grant_lane")) this.sql.exec("ALTER TABLE usage_events ADD COLUMN grant_lane TEXT");
      for (const column of ["principal_id", "principal_key", "credential_id", "cost_basis"]) {
        if (!columns.has(column)) this.sql.exec(`ALTER TABLE usage_events ADD COLUMN ${column} TEXT`);
      }
      if (!columns.has("principal_nontext")) this.sql.exec("ALTER TABLE usage_events ADD COLUMN principal_nontext INTEGER NOT NULL DEFAULT 0");
      this.sql.exec("CREATE TABLE IF NOT EXISTS usage_attribution_migration (id INTEGER PRIMARY KEY CHECK (id = 1), last_rowid INTEGER NOT NULL, upper_rowid INTEGER NOT NULL, complete INTEGER NOT NULL)");
      if (!first(this.sql.exec("SELECT id FROM usage_attribution_migration WHERE id = 1"))) {
        this.sql.exec("INSERT INTO usage_attribution_migration (id, last_rowid, upper_rowid, complete) SELECT 1, 0, COALESCE(MAX(rowid), 0), CASE WHEN MAX(rowid) IS NULL THEN 1 ELSE 0 END FROM usage_events");
      }
    });
    this.state.storage.transactionSync(() => ensureUsageReportSchema(this.sql));
    this.state.storage.transactionSync(() => ensureUsageRollups(this.sql));
    this.state.storage.transactionSync(() => { if (ensureUsageReportCells(this.sql)) armUsageReportProjectionRepair(this.sql); });
    this.sql.exec("CREATE INDEX IF NOT EXISTS usage_events_occurred_at ON usage_events (occurred_at_ms DESC)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS usage_events_policy ON usage_events (policy_id, occurred_at_ms DESC)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS usage_events_policy_principal ON usage_events (policy_id, principal_key, occurred_at_ms DESC)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS usage_events_policy_credential ON usage_events (policy_id, credential_id, occurred_at_ms DESC)");
    this.state.storage.transactionSync(() => ensureUsageTiers(this.sql, Date.now()));
  }
}

// SQLite BINARY sorts nulls first and valid UTF-8 text by code point, not locale.
function compareSqlText(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left === null) return -1;
  if (right === null) return 1;
  let i = 0, j = 0;
  while (i < left.length && j < right.length) {
    const a = left.codePointAt(i)!, b = right.codePointAt(j)!;
    if (a !== b) return a - b;
    i += a > 0xffff ? 2 : 1; j += b > 0xffff ? 2 : 1;
  }
  return left.length - right.length;
}

const grantUsageMetrics = ["requests", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "costMicros"] as const;
function emptyGrantUsage(): GrantUsageTotals { return { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costMicros: 0 }; }

function deferUsage(message: Message<QueueMessage>) {
  const delay = 30 * 2 ** Math.min((message.attempts ?? 1) - 1, 4);
  message.retry({ delaySeconds: delay + Math.floor(Math.random() * delay / 2) });
}

export async function queue(batch: MessageBatch<QueueMessage>, env: Env): Promise<void> {
  const paused = new Set<string>();
  for (const message of batch.messages) {
    let shard: string | undefined;
    try {
      if ("type" in message.body) {
        shard = usageShardName(message.body.tenant_id, message.body.policy_id);
        if (message.attempts === 1 && paused.has(shard)) {
          deferUsage(message);
          continue;
        }
        await ingestUsage(env, message.body);
        paused.delete(shard);
      } else {
        const job = message.body;
        const objectName = "ledger" in job ? job.ledger.objectName : `${job.tenant_id}:${job.policy_id}${job.principal_id ? `:${job.principal_id}` : ""}`;
        if (job.kind === "budget_charge") await chargeLedger(env, objectName, job.request);
        else await settleLedger(env, objectName, job.request);
      }
      message.ack();
    } catch (error) {
      if (shard && ["reset", "overloaded", "storage_timeout", "storage_full", "io"].includes(usageTransportFailure(error))) {
        paused.add(shard);
        deferUsage(message);
      } else message.retry();
    }
  }
}

export class BudgetSettlementError extends Error {
  readonly disposition: "missing" | "conflict" | "unavailable";
  constructor(disposition: BudgetSettlementError["disposition"]) { super("budget ledger did not acknowledge settlement"); this.disposition = disposition; }
}

export function chargeLedger(env: Env, objectName: string, request: BudgetChargeRequest, search?: MiniMaxSearchOperation, cover?: MiniMaxMusicCoverControl): Promise<void> {
  return chargeLedgerNamespace(env.BUDGET_LEDGER, objectName, request, search, cover);
}

export async function chargeLedgerNamespace(namespace: Env["BUDGET_LEDGER"], objectName: string, request: BudgetChargeRequest, search?: MiniMaxSearchOperation, cover?: MiniMaxMusicCoverControl): Promise<void> {
  if (cover) {
    const receipt = await musicCoverLedgerControl<{ charged?: boolean; chargeId?: string }>(namespace, objectName, "/charge", request, cover, true);
    if (receipt.charged !== true || receipt.chargeId !== request.chargeId) throw new Error("budget charge was not acknowledged");
    return;
  }
  if (search) {
    const receipt = await search.controlJson<{ charged?: boolean; chargeId?: string }>(request,
      (body, signal) => namespace.get(namespace.idFromName(objectName)).fetch("https://clawrouter.internal/charge", { method: "POST", body, signal }), true);
    if (receipt.charged !== true || receipt.chargeId !== request.chargeId) throw new Error("budget charge was not acknowledged");
    return;
  }
  const response = await namespace.get(namespace.idFromName(objectName)).fetch("https://clawrouter.internal/charge", { method: "POST", body: JSON.stringify(request) });
  const receipt = response.ok ? await response.json<{ charged?: boolean; chargeId?: string }>().catch(() => null) : null;
  if (receipt?.charged !== true || receipt.chargeId !== request.chargeId) throw new Error("budget charge was not acknowledged");
}

export function settleLedger(env: Env, objectName: string, request: BudgetSettleRequest, signal?: AbortSignal, search?: MiniMaxSearchOperation, cover?: MiniMaxMusicCoverControl): Promise<void> {
  return settleLedgerNamespace(env.BUDGET_LEDGER, objectName, request, signal, search, cover);
}

export async function settleLedgerNamespace(namespace: Env["BUDGET_LEDGER"], objectName: string, request: BudgetSettleRequest, signal?: AbortSignal, search?: MiniMaxSearchOperation, cover?: MiniMaxMusicCoverControl): Promise<void> {
  if (cover) {
    const receipt = await musicCoverLedgerControl<{ settled?: boolean }>(namespace, objectName, "/settle", request, cover, true);
    if (receipt.settled !== true) throw new BudgetSettlementError("unavailable");
    return;
  }
  const stub = namespace.get(namespace.idFromName(objectName));
  if (search) {
    const receipt = await search.controlJson<{ settled?: boolean }>(request,
      (body, active) => stub.fetch("https://clawrouter.internal/settle", { method: "POST", body, signal: active }), true);
    if (receipt.settled !== true) throw new BudgetSettlementError("unavailable");
    return;
  }
  const response = await stub.fetch("https://clawrouter.internal/settle", { method: "POST", body: JSON.stringify(request), signal });
  if (!response.ok) throw new BudgetSettlementError(response.status === 404 ? "missing" : response.status === 409 ? "conflict" : "unavailable");
  if ((await response.json<{ settled: boolean }>().catch(() => null))?.settled !== true) throw new BudgetSettlementError("unavailable");
}

export function ingestUsage(env: Env, event: UsageEvent, signal?: AbortSignal, search?: MiniMaxSearchOperation, cover?: MiniMaxMusicCoverControl): Promise<UsageIngestReceipt> {
  return ingestUsageNamespace(env.USAGE_LEDGER, event, signal, search, cover);
}

export async function ingestUsageNamespace(namespace: Env["USAGE_LEDGER"], event: UsageEvent, signal?: AbortSignal, search?: MiniMaxSearchOperation, cover?: MiniMaxMusicCoverControl): Promise<UsageIngestReceipt> {
  const receipt: unknown = cover
    ? await cover.controlJson(event, (body, active) => namespace.get(namespace.idFromName(usageShardName(event.tenant_id, event.policy_id))).fetch("https://clawrouter.internal/ingest", { method: "POST", body, signal: active, redirect: "manual", headers: { "content-type": "application/json", [musicCoverControlHeader]: musicCoverControlVersion } }), true)
    : search
    ? await search.controlJson<unknown>(event, (body, active) => namespace.get(namespace.idFromName(usageShardName(event.tenant_id, event.policy_id))).fetch("https://clawrouter.internal/ingest", { method: "POST", body, signal: active }), true)
    : await (async () => {
      const response = await namespace.get(namespace.idFromName(usageShardName(event.tenant_id, event.policy_id))).fetch("https://clawrouter.internal/ingest", { method: "POST", body: JSON.stringify(event), signal });
      if (!response.ok) throw new Error(`usage ledger write returned ${response.status}`);
      return response.json<unknown>().catch(() => null);
    })();
  // A 2xx from an older producer does not confirm this event's disposition.
  // Queue retry and direct-fallback failure keep their existing owners.
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)
    || !("eventId" in receipt) || typeof receipt.eventId !== "string" || receipt.eventId !== event.id
    || !("outcome" in receipt) || (receipt.outcome !== "stored" && receipt.outcome !== "duplicate" && receipt.outcome !== "expired_by_retention")) {
    throw new Error("usage ledger did not acknowledge ingestion");
  }
  return { eventId: receipt.eventId, outcome: receipt.outcome };
}

export async function budgetStatus(env: Env, policyId: string, policy: { tenantId?: string | null; monthlyBudgetMicros?: number | null; dailyBudgetMicros?: number | null; weeklyBudgetMicros?: number | null; budgetScope?: "policy" | "principal"; budgetOverride?: import("./types").BudgetOverride }, principal?: string | null, override = policy.budgetOverride, observeUncapped = false) {
  const at = Date.now();
  const [monthly, daily, weekly] = await Promise.all([
    budgetWindowStatus(env, policyId, policy, principal, "monthly", at, observeUncapped),
    budgetWindowStatus(env, policyId, { ...policy, monthlyBudgetMicros: policy.dailyBudgetMicros }, principal, "daily", at, observeUncapped),
    budgetWindowStatus(env, policyId, { ...policy, monthlyBudgetMicros: policy.weeklyBudgetMicros }, principal, "weekly", at, observeUncapped),
  ]);
  const date = new Date(at);
  return { ...monthly, ...(override ? { override: Object.hasOwn(override, "monthlyBudgetMicros") } : {}), resetsAt: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString(), daily: { ...daily, ...(override ? { override: Object.hasOwn(override, "dailyBudgetMicros") } : {}), resetsAt: nextDailyReset(at) }, weekly: { ...weekly, ...(override ? { override: Object.hasOwn(override, "weeklyBudgetMicros") } : {}), resetsAt: nextWeeklyReset(at) } };
}

async function budgetWindowStatus(env: Env, policyId: string, policy: { tenantId?: string | null; monthlyBudgetMicros?: number | null; budgetScope?: "policy" | "principal"; budgetOverride?: import("./types").BudgetOverride }, principal?: string | null, window: "monthly" | "daily" | "weekly" = "monthly", at = Date.now(), observeUncapped = false) {
  const limit = policy.monthlyBudgetMicros;
  if (limit == null && !policy.budgetOverride && !observeUncapped) return { configured: false, ledger: "unmetered", windowKey: null, limitMicros: null, spentMicros: null, remainingMicros: null };
  if (policy.budgetScope === "principal" && !principal) return { configured: true, ledger: "per_principal", windowKey: null, limitMicros: limit, spentMicros: null, remainingMicros: null };
  const address = (window === "weekly" ? weeklyBudgetLedgerAddress : window === "daily" ? dailyBudgetLedgerAddress : budgetLedgerAddress)(policyId, policy, principal, at);
  if (limit === 0 && !policy.budgetOverride && !observeUncapped) return { configured: true, ledger: "blocked", windowKey: address.windowKey, limitMicros: 0, spentMicros: 0, remainingMicros: 0 };
  try {
    const stub = env.BUDGET_LEDGER.get(env.BUDGET_LEDGER.idFromName(address.objectName));
    const url = new URL("https://clawrouter.internal/status");
    url.searchParams.set("policy_id", address.policyId); url.searchParams.set("window_key", address.windowKey); url.searchParams.set("limit_micros", String(limit ?? Number.MAX_SAFE_INTEGER));
    url.searchParams.set("scope_key", address.scopeKey);
    const response = await stub.fetch(url);
    if (!response.ok) throw new Error(`budget status returned ${response.status}`);
    const status = await response.json<{ spentMicros: number; remainingMicros: number }>();
    return { configured: limit != null, ledger: limit == null ? "unmetered" : "durable_object", windowKey: address.windowKey, limitMicros: limit ?? null, spentMicros: status.spentMicros, remainingMicros: limit == null ? null : status.remainingMicros };
  } catch {
    return { configured: limit != null, ledger: "unavailable", windowKey: address.windowKey, limitMicros: limit, spentMicros: null, remainingMicros: null };
  }
}

export async function providerBudgetStatus(env: Env, providerId: string, limitMicros: number) {
  const address = providerBudgetLedgerAddress(providerId);
  try {
    const stub = env.BUDGET_LEDGER.get(env.BUDGET_LEDGER.idFromName(address.objectName));
    const url = new URL("https://clawrouter.internal/status");
    url.searchParams.set("policy_id", address.policyId);
    url.searchParams.set("window_key", address.windowKey);
    url.searchParams.set("scope_key", address.scopeKey);
    url.searchParams.set("limit_micros", String(limitMicros));
    const response = await stub.fetch(url);
    if (!response.ok) throw new Error(`provider budget status returned ${response.status}`);
    return response.json<{ spentMicros: number; remainingMicros: number }>();
  } catch {
    return { spentMicros: null, remainingMicros: null };
  }
}

function numberParam(url: URL, name: string): number | null { const value = Number(url.searchParams.get(name)); return Number.isSafeInteger(value) && value >= 0 ? value : null; }
function rows<T>(cursor: Iterable<T>): T[] { return [...cursor]; }
interface SqlRange { where: string; params: Array<string | number> }
function restrict(range: SqlRange, condition: SqlRange): SqlRange { return { where: `${range.where} AND ${condition.where}`, params: [...range.params, ...condition.params] }; }
function first<T>(cursor: Iterable<T>): T | undefined { return rows(cursor)[0]; }

interface SummaryRow { request_count: number; success_count: number; error_count: number; input_tokens: number; output_tokens: number; total_tokens: number; actual_cost_micros: number; unpriced_request_count: number }
interface ProviderRow { provider: string; request_count: number; success_count: number; error_count: number; total_tokens: number; actual_cost_micros: number; unpriced_request_count: number }
interface PrincipalRow extends SummaryRow { principal_id: string | null; credential_id: string | null }

function usageAttribution(event: UsageEvent): [string | null, string | null, string | null, string | null, number] {
  const principal = typeof event.principal_id === "string" ? event.principal_id : null;
  // Non-text historical principals count under credentials in admin grouping,
  // but must not become credential-owned events when their projection is NULL.
  return [principal, principal === null ? null : normalizeEmail(principal), typeof event.credential_id === "string" ? event.credential_id : null, typeof event.cost_basis === "string" ? event.cost_basis : null, event.principal_id != null && principal === null ? 1 : 0];
}
interface DailyRow { day_start_ms: number; request_count: number; success_count: number; error_count: number; total_tokens: number; actual_cost_micros: number; unpriced_request_count: number }
type RollupTotalRow = (SummaryRow & { kind: 0 }) | (ProviderRow & { kind: 1 }) | (DailyRow & { kind: 2 });
function emptySummary(): SummaryRow { return { request_count: 0, success_count: 0, error_count: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, actual_cost_micros: 0, unpriced_request_count: 0 }; }
function camelSummary(row: SummaryRow) { return { requestCount: row.request_count, successCount: row.success_count, errorCount: row.error_count, inputTokens: row.input_tokens, outputTokens: row.output_tokens, totalTokens: row.total_tokens, actualCostMicros: row.actual_cost_micros, unpricedRequestCount: row.unpriced_request_count }; }
function camelProvider(row: ProviderRow) { return { provider: row.provider, requestCount: row.request_count, successCount: row.success_count, errorCount: row.error_count, totalTokens: row.total_tokens, actualCostMicros: row.actual_cost_micros, unpricedRequestCount: row.unpriced_request_count }; }
function camelDaily(row: DailyRow) { return { dayStartMs: row.day_start_ms, requestCount: row.request_count, successCount: row.success_count, errorCount: row.error_count, totalTokens: row.total_tokens, actualCostMicros: row.actual_cost_micros, unpricedRequestCount: row.unpriced_request_count }; }

// Inactive cover caller only. Slot acquisition precedes serialization and fetch.
export function musicCoverLedgerControl<T>(namespace: Env["BUDGET_LEDGER"], objectName: string, path: "/reserve" | "/dispatch" | "/settle" | "/charge", body: unknown,
  owner: MiniMaxMusicCoverControl, mandatory = false): Promise<T> {
  return owner.controlJson<T>(body, (text, signal) => namespace.get(namespace.idFromName(objectName))
    .fetch(`https://clawrouter.internal${path}`, { method: "POST", body: text, signal, redirect: "manual",
      headers: { "content-type": "application/json", [musicCoverControlHeader]: musicCoverControlVersion } }), mandatory);
}
