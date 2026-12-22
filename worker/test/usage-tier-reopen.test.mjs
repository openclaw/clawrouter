import test from "node:test";
import assert from "node:assert/strict";
import { usageReportFixture } from "./usage-report-fixture.mjs";
import { snapshotRequest } from "./usage-snapshot-fixture.mjs";
import { openUsageReportCut } from "../usage-report-store.ts";
import { reportDayMs as day, reportCutTtlMs } from "../usage-report-range.ts";
const start = Date.UTC(2026, 11, 10, 12);
function setup(t) {
  let clock = start;
  t.mock.method(Date, "now", () => clock);
  const f = usageReportFixture(start);
  t.after(() => f.db.close());
  const ledger = f.open();
  const read = (sql) => f.db.prepare(sql).get();
  return {
    ...f,
    ledger,
    read,
    at(ms) {
      clock = ms;
    },
    pressure() {
      f.state.storage.sql.databaseSize = 10000000000;
    },
  };
}
test("a full installed ledger archives expired raw history before new quarter and receipt allocation", async (t) => {
  const f = setup(t);
  for (let i = 0; i < 1000; i++) f.insert(f.event(i, { occurred_at_ms: start - 32 * day - i }));
  for (let i = 0; i < 100; i++)
    f.insert(
      f.event(2000 + i, { occurred_at_ms: start - 2 * day - i, metadata: "", model: "m" + i }),
    );
  for (let i = 0; i < 55; i++)
    f.insert(f.event(4000 + i, { occurred_at_ms: start - i, metadata: "" }));
  f.db.exec("VACUUM");
  const cap = f.read("PRAGMA page_count").page_count;
  f.db.exec("PRAGMA max_page_count=" + cap);
  f.pressure();
  const next = f.open();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 256);
  for (let i = 0; i < 10; i++) await next.alarm();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 1000);
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_quarters").n, 100);
  assert.equal(f.read("SELECT count(*) n FROM usage_events").n, 55);
  assert.equal(f.read("PRAGMA page_count").page_count, cap);
});
test("a pressure reopen drains at most one folded cache batch and fences the rest", async (t) => {
  const f = setup(t);
  for (let i = 0; i < 4200; i++)
    f.insert(f.event(i, { model: "model" + i, occurred_at_ms: start - i }));
  await f.ledger.alarm();
  f.at(start + reportCutTtlMs + 1);
  for (let i = 0; i < 3; i++) await f.ledger.alarm();
  const count = () => f.read("SELECT count(*) n FROM usage_report_cells").n;
  assert.equal(count(), 4200);
  f.at(start + 2 * day);
  f.pressure();
  f.open();
  assert.equal(count(), 2200);
  assert.equal(f.read("SELECT healthy n FROM usage_report_cell_state").n, 2);
  f.open();
  assert.equal(count(), 200);
});
for (const caller of ["snapshot", "fresh"])
  test(`${caller} restores a lost alarm for an existing late event`, async (t) => {
    const f = setup(t);
    f.at(start + 2 * day);
    f.pressure();
    f.insert(f.event(1, { occurred_at_ms: Date.now() - 23 * 3600000 }));
    if (caller === "snapshot") await f.ledger.fetch(snapshotRequest({ kind: "admin" }));
    else await f.ingest(f.ledger, f.event(2, { occurred_at_ms: Date.now() }));
    assert.equal(f.alarm(), Date.now() + 4500001);
  });
test("a snapshot advancing retention also advances the next report cut after clock reversal", async (t) => {
  const f = setup(t);
  f.at(start + 2 * day);
  const at = Date.now();
  await f.ledger.fetch(snapshotRequest({ kind: "admin" }));
  f.at(at - 1000);
  assert.equal(openUsageReportCut(f.state.storage.sql, at - day, Date.now()).createdAt, at);
});

test("an alarm lost after completed maintenance is restored on the next snapshot", async (t) => {
  const f = setup(t);
  f.at(start + 2 * day);
  f.pressure();
  const now = Date.now();
  f.insert(f.event(1, { occurred_at_ms: now - 23 * 3600000 }));
  await f.ledger.alarm();
  assert.equal(f.alarm(), now + 4500001);
  f.state.storage.getAlarm = async () => null;
  let restored;
  f.state.storage.setAlarm = async (at) => {
    restored = at;
  };
  f.at(now + 1000);
  await f.ledger.fetch(snapshotRequest({ kind: "admin" }));
  assert.equal(restored, now + 4500001);
});
