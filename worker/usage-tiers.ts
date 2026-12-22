import { withUsageCellTransfer } from "./usage-report-cells.ts";
import { reportDayMs, reportRetentionMs } from "./usage-report-range.ts";
import { reportCellSlotMs } from "./usage-report-protocol.ts";
import { normalizeEmail } from "./utils.ts";
import { jsonCounter, reportCounters, twinCte, twinOwnedColumns } from "./usage-report-twin.ts";
import { withUsageReportPair, type ReportSql } from "./usage-report-store.ts";

const batchSize = 256;
const emergencyBytes = 9.25 * 1024 ** 3;
const dimensions = [
  "tenant_id",
  "policy_id",
  "slot_ms",
  "principal_key",
  "key_id",
  "model",
  "provider",
  "status",
  "lane",
  "cost_class",
  "grant_key",
  "grant_lane",
  "principal_nontext",
  "legacy_principal",
  "ledger_key",
];
const nullable = new Set([
  "principal_key",
  "key_id",
  "model",
  "grant_key",
  "grant_lane",
  "legacy_principal",
  "ledger_key",
]);
const metrics = [
  ...reportCounters.map(([name]) => name),
  "request_count",
  "success_count",
  "error_count",
  "total_tokens",
  "actual_cost_micros",
  "unpriced_request_count",
  "input_tokens",
  "output_tokens",
  "grant_read_delta",
  "grant_write_delta",
];
const counts = metrics
  .map((name) => `"${name}" INTEGER NOT NULL DEFAULT 0 CHECK(typeof("${name}") = 'integer')`)
  .join(", ");
const add = metrics.map((name) => `"${name}" = "${name}" + excluded."${name}"`).join(", ");
const dayKey = "tenant_id, policy_id, day_start_ms, provider, model";

const page =
  "SELECT rowid FROM usage_events INDEXED BY usage_events_occurred_at WHERE occurred_at_ms >= ? AND occurred_at_ms < ? ORDER BY occurred_at_ms, rowid DESC LIMIT ?";
const grouped = (
  selection: string,
) => `WITH ${twinCte("SELECT " + twinOwnedColumns() + " FROM usage_events WHERE rowid IN (" + selection + ")")},
  enriched AS (SELECT source.*, source.occurred_at_ms - source.occurred_at_ms % ${reportCellSlotMs} AS slot_ms,
    e.grant_key, e.grant_lane, e.credential_id AS ledger_key, e.principal_nontext, CASE WHEN source.principal_key IS NULL THEN e.principal_id END AS legacy_principal,
    ${jsonCounter("e.event_json", "cached_input_tokens")} AS grant_read, ${jsonCounter("e.event_json", "cache_write_input_tokens")} AS grant_write,
    e.total_tokens, e.cost_basis, e.actual_cost_micros,
    e.input_tokens AS legacy_input, e.output_tokens AS legacy_output FROM source JOIN usage_events e ON e.id = source.id)
  SELECT ${dimensions.join(", ")}, MAX(occurred_at_ms) AS last_ms,
    ${reportCounters.map(([name, expr]) => `SUM(${expr}) AS "${name}"`).join(", ")},
    COUNT(*) AS request_count, SUM(status = 'success') AS success_count, SUM(status != 'success') AS error_count,
    COALESCE(SUM(total_tokens), 0) AS total_tokens, SUM(actual_cost_micros) AS actual_cost_micros,
    SUM(CASE WHEN cost_basis = 'unpriced_usage' THEN 1 ELSE 0 END) AS unpriced_request_count,
    COALESCE(SUM(legacy_input), 0) AS input_tokens, COALESCE(SUM(legacy_output), 0) AS output_tokens,
    COALESCE(SUM(grant_read), 0) - COALESCE(SUM(cached_input_tokens), 0) AS grant_read_delta,
    COALESCE(SUM(grant_write), 0) - COALESCE(SUM(cache_write_input_tokens), 0) AS grant_write_delta
  FROM enriched GROUP BY ${dimensions.join(", ")}`;
const insertQuarter = `INSERT INTO usage_quarters (${[...dimensions, "last_ms", ...metrics].join(", ")})
  VALUES (${[...dimensions, "last_ms", ...metrics].map((k) => (nullable.has(k) ? "COALESCE(?, x'')" : "?")).join(", ")})
  ON CONFLICT DO UPDATE SET last_ms = MAX(last_ms, excluded.last_ms), ${add}`;

function schema(sql: ReportSql, now: number) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS usage_tier_transition (id INTEGER PRIMARY KEY CHECK(id=1), activate_ms INTEGER NOT NULL)",
  );
  sql.exec("INSERT OR IGNORE INTO usage_tier_transition VALUES (1, ?)", now + reportDayMs);
  sql.exec(
    `CREATE TABLE IF NOT EXISTS usage_quarters (${dimensions.map((k) => k + (k === "legacy_principal" ? " NOT NULL DEFAULT x''" : " NOT NULL")).join(", ")}, last_ms INTEGER NOT NULL, ${counts}, PRIMARY KEY (${dimensions.join(", ")})) WITHOUT ROWID`,
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS usage_quarter_owner ON usage_quarters (tenant_id, policy_id, principal_key, slot_ms)",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS usage_quarter_activity ON usage_quarters (policy_id, principal_key, ledger_key, slot_ms)",
  );
  sql.exec("CREATE INDEX IF NOT EXISTS usage_quarter_time ON usage_quarters (slot_ms)");
  sql.exec(
    `CREATE TABLE IF NOT EXISTS usage_day_history (tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, day_start_ms INTEGER NOT NULL, provider TEXT NOT NULL, model NOT NULL, ${counts}, PRIMARY KEY (${dayKey})) WITHOUT ROWID`,
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS usage_receipts (id TEXT PRIMARY KEY, occurred_at_ms INTEGER NOT NULL) WITHOUT ROWID",
  );
  sql.exec("CREATE INDEX IF NOT EXISTS usage_receipts_time ON usage_receipts (occurred_at_ms)");
  sql.exec(`CREATE TRIGGER IF NOT EXISTS usage_compacted_duplicate BEFORE INSERT ON usage_events
    WHEN EXISTS (SELECT 1 FROM usage_receipts WHERE id = NEW.id) BEGIN SELECT RAISE(IGNORE); END`);
}

function compact(sql: ReportSql, now: number, bootstrap = false) {
  const from = now - reportRetentionMs;
  const before = now - reportDayMs;
  const groups = [...sql.exec(grouped(page), from, before, batchSize)];
  const deleted: Record<string, unknown>[] = [];
  const remove = () => {
    deleted.push(
      ...sql.exec(
        `DELETE FROM usage_events WHERE rowid IN (${page}) RETURNING id, occurred_at_ms`,
        from,
        before,
        batchSize,
      ),
    );
  };
  if (bootstrap) remove();
  else withUsageCellTransfer(sql, before, remove);
  if (groups.reduce((n, g) => n + Number(g.calls), 0) !== deleted.length)
    throw new Error("usage compaction count mismatch");
  if (bootstrap) schema(sql, now);
  for (const g of groups) {
    if (typeof g.legacy_principal === "string") {
      const normalized = normalizeEmail(g.legacy_principal);
      if (normalized) {
        g.principal_key = normalized;
        g.legacy_principal = null;
      }
    }
    sql.exec(
      insertQuarter,
      ...[...dimensions, "last_ms", ...metrics].map((name) => g[name] as string | number | null),
    );
  }
  for (const row of deleted)
    sql.exec(
      "INSERT INTO usage_receipts (id, occurred_at_ms) VALUES (?, ?)",
      String(row.id),
      Number(row.occurred_at_ms),
    );
}

function ready(sql: ReportSql) {
  return (
    [
      ...sql.exec(
        "SELECT 1 FROM usage_attribution_migration a, usage_rollup_migration r WHERE a.id = 1 AND r.id = 1 AND a.complete = 1 AND r.complete = 1",
      ),
    ].length > 0
  );
}

function hasEligibleDetail(sql: ReportSql, now: number) {
  return [...sql.exec(page, now - reportRetentionMs, now - reportDayMs, 1)].length > 0;
}

export function ensureUsageTiers(sql: ReportSql, now: number) {
  const emergency = (sql.databaseSize ?? 0) >= emergencyBytes;
  if (emergency && ready(sql) && hasEligibleDetail(sql, now)) {
    withUsageReportPair(sql, () => compact(sql, now, true));
  } else if (
    emergency &&
    ![...sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'usage_tier_transition'")].length
  ) {
    withUsageReportPair(sql, () =>
      expireUsageDetail(sql, now - reportRetentionMs, batchSize, undefined, now),
    );
  } else schema(sql, now);
  if (emergency)
    sql.exec("UPDATE usage_tier_transition SET activate_ms = 0 WHERE id = 1 AND activate_ms != 0");
}

export function usageTierActive(sql: ReportSql, now: number): boolean {
  return now >= activation(sql);
}

function activation(sql: ReportSql): number {
  if ((sql.databaseSize ?? 0) >= emergencyBytes) return 0;
  return Number(
    [...sql.exec("SELECT activate_ms FROM usage_tier_transition WHERE id = 1")][0].activate_ms,
  );
}

export function nextTierMaintenance(sql: ReportSql): number {
  const oldest = (table: string, key: string) =>
    Number(
      [...sql.exec(`SELECT ${key} AS at FROM ${table} ORDER BY ${key} LIMIT 1`)][0]?.at ?? Infinity,
    );
  const batchTime = (at: number) => (Math.floor(at / reportCellSlotMs) + 1) * reportCellSlotMs;
  return (
    Math.min(
      Math.max(activation(sql), batchTime(oldest("usage_events", "occurred_at_ms") + reportDayMs)),
      batchTime(oldest("usage_receipts", "occurred_at_ms") + reportRetentionMs),
      oldest("usage_quarters", "slot_ms") + reportRetentionMs + reportCellSlotMs,
    ) + 1
  );
}

export function maintainUsageTiers(sql: ReportSql, now: number) {
  if ((sql.databaseSize ?? 0) >= emergencyBytes)
    sql.exec("UPDATE usage_tier_transition SET activate_ms = 0 WHERE id = 1 AND activate_ms != 0");
  const cutoff = now - reportRetentionMs;
  sql.exec(
    "DELETE FROM usage_receipts WHERE id IN (SELECT id FROM usage_receipts WHERE occurred_at_ms < ? ORDER BY occurred_at_ms LIMIT ?)",
    cutoff,
    batchSize,
  );
  const keys = dimensions.join(", ");
  const old = `SELECT ${keys} FROM usage_quarters WHERE slot_ms <= ? - ${reportCellSlotMs} ORDER BY slot_ms LIMIT ?`;
  const days = [
    ...sql.exec(
      `DELETE FROM usage_quarters WHERE (${keys}) IN (${old}) RETURNING *`,
      cutoff,
      batchSize,
    ),
  ];
  archiveDays(sql, days);
  if (days.length)
    sql.exec("UPDATE usage_report_visibility SET epoch = lower(hex(randomblob(16))) WHERE id = 1");
  if (usageTierActive(sql, now) && ready(sql) && hasEligibleDetail(sql, now)) {
    withUsageReportPair(sql, () => compact(sql, now));
  }
}

function archiveDays(sql: ReportSql, days: Record<string, unknown>[]) {
  for (const row of days)
    sql.exec(
      `INSERT INTO usage_day_history (${dayKey}, ${metrics.join(", ")})
    VALUES (?, ?, ?, ?, COALESCE(?,x''), ${metrics.map(() => "?").join(", ")}) ON CONFLICT DO UPDATE SET ${add}`,
      String(row.tenant_id),
      String(row.policy_id),
      Math.floor(Number(row.slot_ms) / reportDayMs) * reportDayMs,
      String(row.provider),
      typeof row.model === "string" ? row.model : null,
      ...metrics.map((k) => Number(row[k])),
    );
}

export function expireUsageDetail(
  sql: ReportSql,
  cutoff: number,
  batch: number,
  eventId?: string,
  bootstrap?: number,
) {
  const selection =
    eventId === undefined
      ? "SELECT rowid FROM usage_events INDEXED BY usage_events_occurred_at WHERE occurred_at_ms < ? ORDER BY occurred_at_ms, rowid DESC LIMIT ?"
      : "SELECT rowid FROM usage_events WHERE occurred_at_ms < ? AND id = ?";
  const args = [cutoff, eventId ?? batch];
  const days = [...sql.exec(grouped(selection), ...args)];
  const deleted = [
    ...sql.exec(`DELETE FROM usage_events WHERE rowid IN (${selection}) RETURNING 1`, ...args),
  ].length;
  if (days.reduce((n, g) => n + Number(g.calls), 0) !== deleted)
    throw new Error("usage archive count mismatch");
  if (bootstrap !== undefined) schema(sql, bootstrap);
  archiveDays(sql, days);
  return deleted;
}
