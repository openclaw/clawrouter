import { observeUsageClock } from "./usage-report-visibility.ts";
import { maintainUsageReportCells, withUsageCellTransfer } from "./usage-report-cells.ts";
import { usageTierActive, usageTierActivation, usageTierEmergency } from "./usage-tier-policy.ts";
import { reportDayMs, reportRetentionMs } from "./usage-report-range.ts";
import { reportCellSlotMs } from "./usage-report-protocol.ts";
import { attributionPending } from "./usage-rollups.ts";
import { normalizeEmail } from "./utils.ts";
import { reportCounters, twinCte, twinOwnedColumns } from "./usage-report-twin.ts";
import {
  reclaimUsageReportProjection,
  withUsageReportPair,
  type ReportSql,
} from "./usage-report-store.ts";

const batchSize = 256;
const archivePressureBytes = 8_000_000_000;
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
const exactAddition = metrics
  .map((name) => `("${name}" + excluded."${name}") BETWEEN -9007199254740991 AND 9007199254740991`)
  .join(" AND ");
const largeRow = [
  "input_tokens",
  "output_tokens",
  "total_tokens",
  "legacy_input",
  "legacy_output",
  "grant_read",
  "grant_write",
  "cached_input_tokens",
  "cache_write_input_tokens",
  "reasoning_output_tokens",
  "actual_cost_micros",
  "recorded_charge_micros",
  "reporting_cost_micros",
]
  .map((k) => `${k} > 4398046511103`)
  .join(" OR ");
const dayKey = "tenant_id, policy_id, day_start_ms, provider, model";

const page =
  "SELECT rowid FROM usage_events INDEXED BY usage_events_occurred_at WHERE occurred_at_ms >= ? AND occurred_at_ms < ? ORDER BY occurred_at_ms, rowid DESC LIMIT ?";
const storedCounter = (field: string) =>
  `CASE WHEN typeof(e.${field}) = 'integer' AND e.${field} BETWEEN 0 AND 9007199254740991 THEN e.${field} END`;
function grantCounter(field: string) {
  const value = `CAST(json_extract(e.event_json, '$.${field}') AS NUMERIC)`;
  return `CASE WHEN json_valid(e.event_json) THEN CASE WHEN ${value} BETWEEN 0 AND 9007199254740991 AND ${value} = CAST(${value} AS INTEGER) THEN CAST(${value} AS INTEGER) END END`;
}
const grouped = (
  selection: string,
) => `WITH ${twinCte("SELECT " + twinOwnedColumns() + " FROM usage_events WHERE rowid IN (" + selection + ")")},
  enriched AS (SELECT source.*, source.occurred_at_ms - source.occurred_at_ms % ${reportCellSlotMs} AS slot_ms,
    e.grant_key, e.grant_lane, e.credential_id AS ledger_key, e.principal_nontext, CASE WHEN source.principal_key IS NULL THEN e.principal_id END AS legacy_principal,
    ${grantCounter("cached_input_tokens")} AS grant_read, ${grantCounter("cache_write_input_tokens")} AS grant_write,
    ${storedCounter("total_tokens")} AS total_tokens,
    CASE WHEN ${attributionPending("e.")} AND json_valid(e.event_json) THEN json_extract(e.event_json, '$.cost_basis') ELSE e.cost_basis END AS cost_basis,
    ${storedCounter("actual_cost_micros")} AS actual_cost_micros,
    ${storedCounter("input_tokens")} AS legacy_input, ${storedCounter("output_tokens")} AS legacy_output FROM source JOIN usage_events e ON e.id = source.id)
  SELECT ${dimensions.join(", ")}, MIN(occurred_at_ms) AS first_ms, MAX(occurred_at_ms) AS last_ms,
    ${reportCounters.map(([name, expr]) => `SUM(${expr}) AS "${name}"`).join(", ")},
    COUNT(*) AS request_count, SUM(status = 'success') AS success_count, SUM(status != 'success') AS error_count,
    COALESCE(SUM(total_tokens), 0) AS total_tokens, COALESCE(SUM(actual_cost_micros), 0) AS actual_cost_micros,
    SUM(CASE WHEN cost_basis = 'unpriced_usage' THEN 1 ELSE 0 END) AS unpriced_request_count,
    COALESCE(SUM(legacy_input), 0) AS input_tokens, COALESCE(SUM(legacy_output), 0) AS output_tokens,
    COALESCE(SUM(grant_read), 0) - COALESCE(SUM(cached_input_tokens), 0) AS grant_read_delta,
    COALESCE(SUM(grant_write), 0) - COALESCE(SUM(cache_write_input_tokens), 0) AS grant_write_delta
  FROM enriched GROUP BY ${dimensions.join(", ")}, CASE WHEN ${largeRow} THEN id END`;
function counterWriter(table: string, fields: string[], timeUpdate: string) {
  const columns = [...fields, ...metrics];
  const insert = `INSERT INTO ${table} (${columns.join(", ")}, part) VALUES (${columns.map((k) => (nullable.has(k) ? "COALESCE(?, x'')" : "?")).join(", ")}, `;
  const merge = `${insert}x'') ON CONFLICT DO UPDATE SET ${timeUpdate}, ${add} WHERE ${exactAddition} RETURNING 1`;
  return (sql: ReportSql, ...args: (string | number | null)[]) => {
    if (
      ![...sql.exec(merge, ...args)].length &&
      ![...sql.exec(`${insert}randomblob(16)) RETURNING 1`, ...args)].length
    )
      throw new Error("usage group was not stored");
  };
}
const insertQuarter = counterWriter(
  "usage_quarters",
  [...dimensions, "first_ms", "last_ms"],
  "first_ms = MIN(first_ms, excluded.first_ms), last_ms = MAX(last_ms, excluded.last_ms)",
);
const insertDay = counterWriter(
  "usage_day_history",
  [...dayKey.split(", "), "archived_ms"],
  "archived_ms = excluded.archived_ms",
);

const dailyKey = [
  "policy_id",
  "day_start_ms",
  "principal_key",
  "provider",
  "ledger_key",
  "principal_nontext",
  "legacy_principal",
];
const dailyCounts = ["request_count", "success_count", "error_count", "unpriced_request_count"];
const dailyAmounts = ["total_tokens", "input_tokens", "output_tokens", "actual_cost_micros"];
const radix = 67108864;
const dailyParts = [...dailyCounts, ...dailyAmounts.flatMap((k) => [`${k}_high`, `${k}_low`])];
const dayOf = (at: string) => `${at} - ${at} % ${reportDayMs}`;

function ensureQuarterDays(sql: ReportSql) {
  const keys = dailyKey.join(", ");
  sql.exec(`CREATE TABLE IF NOT EXISTS usage_quarter_days (
    ${dailyKey.map((k) => k + " NOT NULL").join(", ")},
    ${dailyParts.map((k) => k + " INTEGER NOT NULL").join(", ")}, PRIMARY KEY (${keys})) WITHOUT ROWID`);
  sql.exec(
    "CREATE INDEX IF NOT EXISTS usage_quarter_days_owner ON usage_quarter_days (policy_id, principal_key, day_start_ms)",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS usage_quarter_days_key ON usage_quarter_days (policy_id, principal_key, ledger_key, day_start_ms)",
  );
  const keyValues = (ref: string) =>
    dailyKey
      .map((k) => (k === "day_start_ms" ? dayOf(ref + ".slot_ms") : ref + "." + k))
      .join(", ");
  const values = (ref: string) => [
    ...dailyCounts.map((k) => ref + "." + k),
    ...dailyAmounts.flatMap((k) => [
      `CAST(${ref}.${k} / ${radix} AS INTEGER)`,
      `${ref}.${k} % ${radix}`,
    ]),
  ];
  const old = values("OLD");
  const where = `(${keys}) = (${keyValues("OLD")})`;
  const remove = `UPDATE usage_quarter_days SET ${dailyParts.map((k, i) => `${k}=${k}-${old[i]}`).join(", ")} WHERE ${where};
    DELETE FROM usage_quarter_days WHERE ${where} AND request_count = 0;`;
  const insert = `INSERT INTO usage_quarter_days VALUES (${keyValues("NEW")},${values("NEW").join(", ")}) ON CONFLICT DO UPDATE SET
    ${dailyParts.map((k) => `${k}=${k}+excluded.${k}`).join(", ")};`;
  for (const [op, body] of [
    ["INSERT", insert],
    ["UPDATE", remove + insert],
    ["DELETE", remove],
  ])
    sql.exec(
      `CREATE TRIGGER IF NOT EXISTS usage_quarter_days_${op} AFTER ${op} ON usage_quarters BEGIN ${body} END`,
    );
}

export const quarterDayTokens = `total_tokens_high * ${radix} + total_tokens_low`;
export function snapshotHistory(cutoff: number) {
  if (!Number.isSafeInteger(cutoff)) throw new Error("Invalid usage cutoff");
  const fullDays = Math.ceil(cutoff / reportDayMs) * reportDayMs;
  const dims = dailyKey.filter((k) => k !== "day_start_ms").join(", ");
  const amounts = dailyAmounts.map((k) => `${k}_high * ${radix} + ${k}_low AS ${k}`).join(", ");
  return `(SELECT day_start_ms AS slot_ms, ${dims}, ${dailyCounts.join(", ")}, ${amounts}
    FROM usage_quarter_days WHERE day_start_ms >= ${fullDays}
    UNION ALL SELECT slot_ms, ${dims}, ${dailyCounts.join(", ")}, ${dailyAmounts.join(", ")}
    FROM usage_quarters WHERE slot_ms >= ${cutoff} AND slot_ms < ${fullDays})`;
}

function schema(sql: ReportSql, now: number) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS usage_tier_transition (id INTEGER PRIMARY KEY CHECK(id=1), activate_ms INTEGER NOT NULL, prune_through_ms INTEGER NOT NULL DEFAULT -1)",
  );
  sql.exec(
    "INSERT OR IGNORE INTO usage_tier_transition (id, activate_ms) VALUES (1, ?)",
    now + reportDayMs,
  );
  sql.exec(
    `CREATE TABLE IF NOT EXISTS usage_quarters (${dimensions.map((k) => k + (k === "legacy_principal" ? " NOT NULL DEFAULT x''" : " NOT NULL")).join(", ")}, first_ms INTEGER NOT NULL DEFAULT 0, last_ms INTEGER NOT NULL, part BLOB NOT NULL DEFAULT x'', ${counts}, PRIMARY KEY (${dimensions.join(", ")}, part)) WITHOUT ROWID`,
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS usage_quarter_owner ON usage_quarters (tenant_id, policy_id, principal_key, slot_ms)",
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS usage_quarter_activity ON usage_quarters (policy_id, principal_key, ledger_key, principal_nontext, slot_ms DESC, last_ms DESC)",
  );
  sql.exec(
    `CREATE INDEX IF NOT EXISTS usage_quarter_grants ON usage_quarters (policy_id, CAST(slot_ms / ${reportDayMs} AS INTEGER), provider, grant_key, grant_lane, model)`,
  );
  sql.exec("CREATE INDEX IF NOT EXISTS usage_quarter_time ON usage_quarters (slot_ms)");
  sql.exec(
    `CREATE TABLE IF NOT EXISTS usage_day_history (tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, day_start_ms INTEGER NOT NULL, provider TEXT NOT NULL, model NOT NULL, archived_ms INTEGER NOT NULL DEFAULT 0, part BLOB NOT NULL DEFAULT x'', ${counts}, PRIMARY KEY (day_start_ms, tenant_id, policy_id, provider, model, part)) WITHOUT ROWID`,
  );
  sql.exec(
    "CREATE INDEX IF NOT EXISTS usage_day_history_age ON usage_day_history(day_start_ms, archived_ms DESC)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS usage_receipts (id TEXT PRIMARY KEY, occurred_at_ms INTEGER NOT NULL) WITHOUT ROWID",
  );
  sql.exec("CREATE INDEX IF NOT EXISTS usage_receipts_time ON usage_receipts (occurred_at_ms)");
  ensureQuarterDays(sql);
  sql.exec(`CREATE TRIGGER IF NOT EXISTS usage_compacted_duplicate BEFORE INSERT ON usage_events
    WHEN EXISTS (SELECT 1 FROM usage_receipts WHERE id = NEW.id) BEGIN SELECT RAISE(IGNORE); END`);
}

function compact(sql: ReportSql, now: number, bootstrap = false, limit = batchSize) {
  const from = now - reportRetentionMs;
  const before = now - reportDayMs;
  const groups = [...sql.exec(grouped(page), from, before, limit)];
  const deleted: Record<string, unknown>[] = [];
  const remove = () => {
    deleted.push(
      ...sql.exec(
        `DELETE FROM usage_events WHERE rowid IN (${page}) RETURNING id, occurred_at_ms`,
        from,
        before,
        limit,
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
    insertQuarter(
      sql,
      ...[...dimensions, "first_ms", "last_ms", ...metrics].map(
        (name) => g[name] as string | number | null,
      ),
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

function activate(sql: ReportSql) {
  sql.exec("UPDATE usage_tier_transition SET activate_ms = 0 WHERE id = 1 AND activate_ms != 0");
}

export function reclaimPressureProjection(sql: ReportSql, initial = false) {
  if (!initial) activate(sql);
  sql.exec(
    "UPDATE usage_report_coverage SET verified_generation=-1, round_generation=-1 WHERE id=1 AND (verified_generation != -1 OR round_generation != -1)",
  );
  reclaimUsageReportProjection(sql);
}

export function ensureUsageTiers(sql: ReportSql, now: number) {
  const emergency = usageTierEmergency(sql);
  const initial =
    emergency &&
    ![...sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'usage_tier_transition'")].length;
  if (emergency) {
    now = observeUsageClock(sql, now);
    reclaimPressureProjection(sql, initial);
    if (!initial) expireTiers(sql, now);
  }
  if (initial) {
    maintainUsageReportCells(sql, now);
    withUsageReportPair(sql, () => {
      const { days, deleted } = takeExpired(sql, now - reportRetentionMs, batchSize);
      if (deleted < batchSize && ready(sql)) compact(sql, now, true, batchSize - deleted);
      else schema(sql, now);
      archiveDays(sql, days);
    });
  } else if (emergency && ready(sql) && hasEligibleDetail(sql, now)) {
    withUsageReportPair(sql, () => compact(sql, now, true));
  } else schema(sql, now);
  if (initial) activate(sql);
}

function archiveTarget(sql: ReportSql) {
  const [first] = [
    ...sql.exec(
      `SELECT day_start_ms, archived_ms FROM usage_day_history ORDER BY day_start_ms, archived_ms DESC LIMIT 1`,
    ),
  ];
  if (!first) return null;
  const day = Number(first.day_start_ms);
  const through = Number(
    [...sql.exec("SELECT prune_through_ms FROM usage_tier_transition WHERE id=1")][0]
      .prune_through_ms,
  );
  if (day <= through) return { day, due: 0 };
  if ((sql.databaseSize ?? 0) < archivePressureBytes) return null;
  const end = day + reportDayMs;
  if (
    [
      ...sql.exec(
        `SELECT 1 WHERE EXISTS (SELECT 1 FROM usage_quarters INDEXED BY usage_quarter_time WHERE slot_ms < ?)
    OR EXISTS (SELECT 1 FROM usage_events INDEXED BY usage_events_occurred_at WHERE occurred_at_ms < ?)`,
        end,
        end,
      ),
    ].length
  )
    return null;
  const latest = Number(first.archived_ms);
  return { day, due: Math.max(day + reportDayMs + reportRetentionMs, latest + reportCellSlotMs) };
}

function pruneDailyHistory(sql: ReportSql, now: number) {
  const target = archiveTarget(sql);
  if (!target || target.due > now) return;
  sql.exec(
    "UPDATE usage_tier_transition SET prune_through_ms = MAX(prune_through_ms, ?) WHERE id = 1",
    target.day,
  );
  sql.exec(
    `DELETE FROM usage_day_history WHERE (${dayKey}, part) IN
    (SELECT ${dayKey}, part FROM usage_day_history WHERE day_start_ms = ? LIMIT ?)`,
    target.day,
    batchSize,
  );
}

const batchTime = (at: number) => (Math.floor(at / reportCellSlotMs) + 1) * reportCellSlotMs;
export function detailDeadline(sql: ReportSql, at: number): number {
  return Math.max(usageTierActivation(sql), batchTime(at + reportDayMs)) + 1;
}

export function nextTierMaintenance(sql: ReportSql): number {
  const oldest = (table: string, key: string) =>
    Number(
      [...sql.exec(`SELECT ${key} AS at FROM ${table} ORDER BY ${key} LIMIT 1`)][0]?.at ?? Infinity,
    );
  return (
    Math.min(
      archiveTarget(sql)?.due ?? Infinity,
      detailDeadline(sql, oldest("usage_events", "occurred_at_ms")) - 1,
      batchTime(oldest("usage_receipts", "occurred_at_ms") + reportRetentionMs),
      oldest("usage_quarters", "slot_ms") + reportRetentionMs + reportCellSlotMs,
    ) + 1
  );
}

export function maintainUsageTiers(sql: ReportSql, now: number) {
  now = observeUsageClock(sql, now);
  if (usageTierEmergency(sql)) activate(sql);
  expireTiers(sql, now);
  if (usageTierActive(sql, now) && ready(sql) && hasEligibleDetail(sql, now)) {
    withUsageReportPair(sql, () => compact(sql, now));
  }
}

function expireTiers(sql: ReportSql, now: number) {
  pruneDailyHistory(sql, now);
  const cutoff = now - reportRetentionMs;
  sql.exec(
    "DELETE FROM usage_receipts WHERE id IN (SELECT id FROM usage_receipts WHERE occurred_at_ms < ? ORDER BY occurred_at_ms LIMIT ?)",
    cutoff,
    batchSize,
  );
  const keys = [...dimensions, "part"].join(", ");
  const old = `SELECT ${keys} FROM usage_quarters WHERE slot_ms <= ? - ${reportCellSlotMs} ORDER BY slot_ms LIMIT ?`;
  const days = [
    ...sql.exec(
      `DELETE FROM usage_quarters WHERE (${keys}) IN (${old}) RETURNING *`,
      cutoff,
      batchSize,
    ),
  ];
  archiveDays(sql, days);
}

function archiveDays(sql: ReportSql, days: Record<string, unknown>[]) {
  if (!days.length) return;
  const archivedAt = observeUsageClock(sql, Date.now());
  const through = Number(
    [...sql.exec("SELECT prune_through_ms FROM usage_tier_transition WHERE id = 1")][0]
      .prune_through_ms,
  );
  for (const row of days) {
    const day = Math.floor(Number(row.slot_ms) / reportDayMs) * reportDayMs;
    if (day <= through) continue;
    insertDay(
      sql,
      String(row.tenant_id),
      String(row.policy_id),
      day,
      String(row.provider),
      typeof row.model === "string" ? row.model : null,
      archivedAt,
      ...metrics.map((k) => Number(row[k])),
    );
  }
}

function takeExpired(sql: ReportSql, cutoff: number, batch: number, eventId?: string) {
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
  return { days, deleted };
}

export function expireUsageDetail(sql: ReportSql, cutoff: number, batch: number, eventId?: string) {
  const { days, deleted } = takeExpired(sql, cutoff, batch, eventId);
  archiveDays(sql, days);
  return deleted;
}
