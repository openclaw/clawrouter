import type { ReportSql } from "./usage-report-store.ts";
import { reportCounters, twinCte, twinOwnedColumns } from "./usage-report-twin.ts";
import { observeUsageClock } from "./usage-report-visibility.ts";
import { reportCutTtlMs, reportRetentionMs } from "./usage-report-range.ts";
import { reportCellSlotMs } from "./usage-report-protocol.ts";

// Cells hold rows with rowid <= folded_rowid; reads add the unfolded tail and range edges raw.
const cellSlotMs = reportCellSlotMs;
const cellFoldBatch = 2_000;
const pressure = 8 * 1024 ** 3;
// Above pressure, reserve space for canonical writes rather than discarding a compact cache.
// Logical growth is charged separately from the physical backstop (SQLite pages/fragmentation).
const growthBudget = 64 * 1024 ** 2;
const emergency = 9.25 * 1024 ** 3;
const dims = ["principal_key", "key_id", "model", "provider", "status", "lane", "cost_class"] as const;
const nullable = new Set<string>(["principal_key", "key_id", "model"]);
const cellColumns = ["tenant_id", "policy_id", "slot_ms", ...dims];
const key = cellColumns.join(", ");
// Nullable dimensions are stored as x'' (a BLOB never equals TEXT) so NULL keeps a unique key.
const storedDim = (d: string) => nullable.has(d) ? "COALESCE(" + d + ", x'')" : d;
export const cellDim = (d: string, alias = "") => nullable.has(d) ? "NULLIF(" + alias + d + ", x'')" : alias + d;
const table = "CREATE TABLE usage_report_cells (tenant_id TEXT NOT NULL, policy_id TEXT NOT NULL, slot_ms INTEGER NOT NULL, " +
  dims.map(d => d + " NOT NULL").join(", ") + ", " + reportCounters.map(([name]) => '"' + name + '" INTEGER NOT NULL').join(", ") + ", PRIMARY KEY (" + key + ")) WITHOUT ROWID";
const index = "CREATE INDEX usage_report_cells_owner ON usage_report_cells (tenant_id, policy_id, principal_key, slot_ms)";
const state = (column: string) => "(SELECT " + column + " FROM usage_report_cell_state WHERE id = 1)";
const unhealthy = " BEGIN UPDATE usage_report_cell_state SET healthy = 0 WHERE id = 1; END";
const triggers: Record<string, string> = {
  // T never decreases, so a reused rowid at or below any folded/targeted row is always caught.
  usage_report_cells_insert_v1: "AFTER INSERT ON usage_events WHEN NEW.rowid <= " + state("target_rowid") + unhealthy,
  usage_report_cells_update_v1: "AFTER UPDATE ON usage_events WHEN OLD.rowid <= " + state("target_rowid") + " OR NEW.rowid <= " + state("target_rowid") + unhealthy,
  // Retention deletes sit below every cut floor and are pruned by the alarm, not the writer.
  usage_report_cells_delete_v1: "AFTER DELETE ON usage_events WHEN OLD.rowid <= " + state("folded_rowid") +
    " AND NOT COALESCE(OLD.occurred_at_ms < (SELECT retention_marker FROM usage_report_visibility WHERE id = 1), 0)" + unhealthy,
};
const fold = "WITH " + twinCte("SELECT " + twinOwnedColumns() + " FROM usage_events WHERE rowid > ? AND rowid <= ? AND occurred_at_ms >= ?") +
  " INSERT INTO usage_report_cells (" + key + ", " + reportCounters.map(([name]) => '"' + name + '"').join(", ") + ") SELECT tenant_id, policy_id, occurred_at_ms - occurred_at_ms % " + cellSlotMs + ", " +
  dims.map(storedDim).join(", ") + ", " + reportCounters.map(([, expression]) => expression).join(", ") +
  " FROM source WHERE true ON CONFLICT (" + key + ") DO UPDATE SET " + reportCounters.map(([name]) => '"' + name + '" = "' + name + '" + excluded."' + name + '"').join(", ");
const definition = JSON.stringify([table, index, triggers, fold]);
const definitions = Object.entries(triggers).map(([name, body]) => ({ name, sql: "CREATE TRIGGER " + name + " " + body }));
const objects = [{ name: "usage_report_cells", sql: table }, { name: "usage_report_cells_owner", sql: index }, ...definitions];

const transferRow = `WITH ${twinCte("SELECT " + twinOwnedColumns() + " FROM usage_events WHERE rowid = OLD.rowid")}
  SELECT tenant_id, policy_id, occurred_at_ms - occurred_at_ms % ${cellSlotMs} AS slot_ms,
    ${dims.map(d => `${storedDim(d)} AS ${d}`).join(", ")},
    ${reportCounters.map(([name, expression]) => `${expression} AS "${name}"`).join(", ")}
  FROM source`;
const transferTrigger = (before: number) => `CREATE TRIGGER usage_report_cells_delete_v1 BEFORE DELETE ON usage_events
  WHEN OLD.rowid <= ${state("folded_rowid")} OR OLD.occurred_at_ms >= ${before}
  BEGIN
    SELECT RAISE(ABORT, 'usage transfer outside detail cutoff') WHERE OLD.occurred_at_ms >= ${before};
    UPDATE usage_report_cells SET ${reportCounters.map(([name]) => `"${name}" = usage_report_cells."${name}" - delta."${name}"`).join(", ")}
    FROM (${transferRow}) AS delta
    WHERE (${cellColumns.map(d => `usage_report_cells.${d}`).join(", ")}) = (${cellColumns.map(d => `delta.${d}`).join(", ")});
  END`;
const removeEmpty = `CREATE TRIGGER usage_report_cells_empty AFTER UPDATE ON usage_report_cells
  WHEN NEW.calls = 0 BEGIN DELETE FROM usage_report_cells WHERE (${key}) = (${cellColumns.map(d => `NEW.${d}`).join(", ")}); END`;

export function withUsageCellTransfer(sql: ReportSql, before: number, operation: () => void): void {
  if (!usableCells(sql) || !Number.isSafeInteger(before)) return operation();
  sql.exec("DROP TRIGGER usage_report_cells_delete_v1");
  sql.exec(transferTrigger(before));
  sql.exec(removeEmpty);
  try { operation(); } finally {
    sql.exec("DROP TRIGGER usage_report_cells_empty");
    sql.exec("DROP TRIGGER usage_report_cells_delete_v1");
    sql.exec("CREATE TRIGGER usage_report_cells_delete_v1 " + triggers.usage_report_cells_delete_v1);
  }
}

// Keep the existing cell manifest and cursor compatible. Meter only NEW keys, not UPSERTs
// into existing cells. Charge the dimension bytes twice (WITHOUT ROWID PK + owner index)
// plus a fixed record/counter allowance. Old releases can fold and prune through these same
// triggers. This is NET logical growth above the smallest footprint since installation:
// removing a pre-upgrade key also frees space, offsetting growth, but cannot bank credit
// below zero. No bootstrap scan of existing cells. Physical pressure applies regardless.
const charge = (row: string) => "256 + 2 * (" + ["tenant_id", "policy_id", ...dims].map(d => `length(CAST(${row}.${d} AS BLOB))`).join(" + ") + ")";
function ensureGrowthMeter(sql: ReportSql) {
  sql.exec("CREATE TABLE IF NOT EXISTS usage_report_cell_growth (id INTEGER PRIMARY KEY CHECK (id = 1), bytes INTEGER NOT NULL, resume_at INTEGER NOT NULL)");
  if ([...sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'usage_report_cell_grow'")].length) return;
  // Dropping the cells (including on rollback) also drops their triggers.
  // The rebuilt table starts empty, but a pressure pause must survive rollback.
  sql.exec("INSERT INTO usage_report_cell_growth VALUES (1, 0, 0) ON CONFLICT(id) DO UPDATE SET bytes = 0");
  sql.exec(`CREATE TRIGGER usage_report_cell_grow AFTER INSERT ON usage_report_cells BEGIN UPDATE usage_report_cell_growth SET bytes = bytes + ${charge("NEW")} WHERE id = 1; END`);
  sql.exec(`CREATE TRIGGER IF NOT EXISTS usage_report_cell_shrink AFTER DELETE ON usage_report_cells BEGIN UPDATE usage_report_cell_growth SET bytes = MAX(0, bytes - (${charge("OLD")})) WHERE id = 1; END`);
}
// Hysteresis prevents a refold/reclaim loop when dropping the cache alone clears
// the threshold. A small cache can recover at 9 GiB after a temporary spike.
function pauseUntil(sql: ReportSql): number {
  const size = sql.databaseSize ?? 0;
  if (size <= pressure - 256 * 1024 ** 2) return 0;
  const [growth] = sql.exec("SELECT bytes, resume_at FROM usage_report_cell_growth WHERE id = 1");
  if (size >= pressure && Number(growth.bytes) > growthBudget) return pressure - 256 * 1024 ** 2;
  if (growth.resume_at && size > Number(growth.resume_at)) return Number(growth.resume_at);
  return size >= emergency ? 9 * 1024 ** 3 : 0;
}
export function cellPauseReason(sql: ReportSql) {
  const resumeAt = pauseUntil(sql);
  return !resumeAt ? undefined : resumeAt === 9 * 1024 ** 3 ? 'storage' : 'growth';
}

interface CellState { folded_rowid: number; target_rowid: number; target_at: number; healthy: number; definition: string }
function read(sql: ReportSql): CellState | undefined { return [...sql.exec("SELECT * FROM usage_report_cell_state WHERE id = 1")][0] as unknown as CellState | undefined; }
function matchesSchema(sql: ReportSql, value: CellState): boolean {
  return value.definition === definition && objects.every(o => [...sql.exec("SELECT sql FROM sqlite_master WHERE name = ?", o.name)][0]?.sql === o.sql);
}
/** Caller owns the transaction. Missing, stale, or unhealthy cells are dropped and refolded from rowid 0.
 * Returns true when a release with another classifier last defined them (a cells-era rollout, rollback or roll-forward). */
export function ensureUsageReportCells(sql: ReportSql): boolean {
  sql.exec("CREATE TABLE IF NOT EXISTS usage_report_cell_state (id INTEGER PRIMARY KEY CHECK (id = 1), folded_rowid INTEGER NOT NULL, target_rowid INTEGER NOT NULL, target_at INTEGER NOT NULL, healthy INTEGER NOT NULL, definition TEXT NOT NULL)");
  const value = read(sql), redefined = value !== undefined && value.definition !== definition;
  // Old readers also require healthy=1; they rebuild rather than trust a partial drain.
  if (value && (value.healthy === 1 || value.healthy === 2) && matchesSchema(sql, value)) {
    ensureGrowthMeter(sql);
    return false;
  }
  for (const d of definitions) sql.exec("DROP TRIGGER IF EXISTS " + d.name);
  sql.exec("DROP TABLE IF EXISTS usage_report_cells");
  sql.exec(table); sql.exec(index);
  sql.exec("INSERT OR REPLACE INTO usage_report_cell_state VALUES (1, 0, 0, 0, 1, ?)", definition);
  for (const d of definitions) sql.exec(d.sql);
  ensureGrowthMeter(sql);
  return redefined;
}
/** Cells usable for a read in this transaction (folded rowid bound; `folding`: rows above it remain for the alarm,
 * which a report read wakes, to fold, whether or not a target covers them yet), or null. */
export function usableCells(sql: ReportSql): { folded: number; folding: boolean; tailUpperBound: number } | null {
  const value = read(sql);
  if (!value || value.healthy !== 1 || value.folded_rowid <= 0 || !matchesSchema(sql, value)) return null;
  // Rowid gaps only overestimate the tail. This is a plan-choice hint,
  // never substituted for the exact transactional work measurement.
  const tailUpperBound = Math.max(0, Number([...sql.exec("SELECT COALESCE(MAX(rowid), 0) AS max FROM usage_events")][0].max) - value.folded_rowid);
  return { folded: value.folded_rowid, folding: tailUpperBound > 0, tailUpperBound };
}
/**
 * One bounded alarm step; caller owns the transaction. Folds rows <= T only once T is a full cut
 * TTL old on the persisted shard clock: every cut still valid was created after T was chosen, so
 * every folded row predates it. Returns when the next step is due (null: nothing pending).
 */
export function maintainUsageReportCells(sql: ReportSql, now: number): number | null {
  ensureUsageReportCells(sql);
  const clock = observeUsageClock(sql, now), cutoff = clock - reportRetentionMs;
  const resumeAt = pauseUntil(sql), paused = resumeAt !== 0;
  sql.exec("UPDATE usage_report_cell_growth SET resume_at = ? WHERE id = 1 AND resume_at != ?", resumeAt, resumeAt);
  // Reclaim derived data in bounded transactions. Fence the entire cache before
  // deleting its first row, and finish draining even if pressure clears midway.
  const s = read(sql)!;
  if (s.healthy === 2 || paused || ![...sql.exec("SELECT 1 FROM usage_events LIMIT 1")].length) {
    if (!s.target_rowid && s.healthy === 1 && ![...sql.exec("SELECT 1 FROM usage_report_cells LIMIT 1")].length) return null;
    if (paused && s.healthy !== 2) console.log(JSON.stringify({ event: "usage_report_cells_paused", databaseSize: sql.databaseSize }));
    sql.exec(`DELETE FROM usage_report_cells WHERE (${key}) IN (SELECT ${key} FROM usage_report_cells NOT INDEXED LIMIT ${cellFoldBatch})`);
    const more = [...sql.exec("SELECT 1 FROM usage_report_cells LIMIT 1")].length > 0;
    sql.exec("UPDATE usage_report_cell_state SET healthy = ?, folded_rowid = 0, target_rowid = 0, target_at = 0 WHERE id = 1", more ? 2 : 1);
    return more || (!paused && s.healthy === 2) ? now : null;
  }
  // Whole expired slots are below every cut floor. Bound pruning even after an idle
  // day on a busy shard, and seek by owner rather than scanning live slots.
  let remaining = cellFoldBatch;
  for (const { tenant_id, policy_id } of expiredCellOwners(sql, cutoff - cellSlotMs)) {
    const deleted = sql.exec(`DELETE FROM usage_report_cells WHERE (${key}) IN
      (SELECT ${key} FROM usage_report_cells WHERE tenant_id = ? AND policy_id = ? AND slot_ms <= ? LIMIT ?) RETURNING 1`,
      String(tenant_id), String(policy_id), cutoff - cellSlotMs, remaining);
    remaining -= [...deleted].length;
    if (!remaining) return now;
  }
  if (s.folded_rowid >= s.target_rowid) {
    const max = Number([...sql.exec("SELECT COALESCE(MAX(rowid), 0) AS max FROM usage_events")][0].max);
    if (max <= s.target_rowid) return null;
    sql.exec("UPDATE usage_report_cell_state SET target_rowid = MAX(target_rowid, ?), target_at = ? WHERE id = 1", max, clock);
    return clock + reportCutTtlMs;
  }
  if (clock < s.target_at + reportCutTtlMs) return s.target_at + reportCutTtlMs;
  const page = [...sql.exec("SELECT MAX(rowid) AS last, COUNT(*) AS n FROM (SELECT rowid FROM usage_events WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ?)", s.folded_rowid, s.target_rowid, cellFoldBatch)][0];
  const upto = Number(page.n) < cellFoldBatch ? s.target_rowid : Number(page.last);
  sql.exec(fold, s.folded_rowid, upto, cutoff);
  sql.exec("UPDATE usage_report_cell_state SET folded_rowid = ? WHERE id = 1", upto);
  return now; // Next batch, or choose the next target.
}
function* expiredCellOwners(sql: ReportSql, cutoff: number) {
  const first = (where: string, ...bindings: string[]) => [...sql.exec(
    "SELECT tenant_id, policy_id, slot_ms FROM usage_report_cells NOT INDEXED " + where + " ORDER BY tenant_id, policy_id, slot_ms LIMIT 1", ...bindings)][0];
  for (let row = first(""); row;) {
    const tenant = String(row.tenant_id), policy = String(row.policy_id);
    if (Number(row.slot_ms) <= cutoff) yield row;
    row = first("WHERE tenant_id = ? AND policy_id > ?", tenant, policy) ?? first("WHERE tenant_id > ?", tenant);
  }
}
/** Next fold step time for alarm scheduling from the ingest path (no writes). */
export function usageReportCellsDue(sql: ReportSql, latestRowid: number): number | null {
  const s = read(sql);
  if (s?.healthy === 2) return 0;
  // A paused shard cannot fold; leave it on the ordinary maintenance cadence.
  if (!s) return null;
  if (cellPauseReason(sql)) return s.target_rowid ? 0 : null;
  // Flagged by a canonical rewrite or reused rowid: the next step drops and refolds them.
  if (s.healthy !== 1) return 0;
  if (s.folded_rowid < s.target_rowid) return s.target_at + reportCutTtlMs;
  return latestRowid > s.target_rowid ? 0 : null;
}
