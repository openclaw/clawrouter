import assert from "node:assert/strict";
import test from "node:test";
import { usageReportFixture } from "./usage-report-fixture.mjs";
import { openUsageReportCut } from "../usage-report-store.ts";
import { validateUsageVisibility } from "../usage-report-visibility.ts";
import { reportDayMs as day } from "../usage-report-range.ts";

const start = Date.UTC(2026, 10, 10, 12);
function setup(t) {
  const f = usageReportFixture(start);
  t.after(() => f.db.close());
  let clock = start;
  t.mock.method(Date, "now", () => clock);
  const read = (query) => f.db.prepare(query).get();
  const event = (i) =>
    f.event(i, {
      occurred_at_ms: start - 10000 + i,
      model: "m",
      status: "success",
      input_tokens: 9,
      output_tokens: 3,
      total_tokens: 12,
      actual_cost_micros: 7,
      cost_basis: "policy_fixed",
      cached_input_tokens: 2,
    });
  return {
    ...f,
    read,
    event,
    at(now) {
      clock = now;
    },
  };
}

test("tier migration replaces detail once, invalidates old cuts, preserves redelivery and archives daily sums", async (t) => {
  const f = setup(t),
    l = f.open();
  for (let i = 0; i < 5; i++) await f.ingest(l, f.event(i));
  await l.alarm();
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 5);
  f.at(start + day + 1);
  const cut = openUsageReportCut(f.state.storage.sql, start - day, Date.now());
  await l.alarm();
  assert.throws(
    () => validateUsageVisibility(f.state.storage.sql, cut, start - day, Date.now()),
    /mutation/,
  );
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 0);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_report_events").n, 0);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_receipts").n, 5);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_quarters").n, 4);
  assert.equal(
    f.read("SELECT calls FROM usage_quarters WHERE policy_id='policy' AND provider='anthropic'")
      .calls,
    2,
  );
  const q = f.read(
    "SELECT SUM(calls) calls, SUM(request_count) request_count, SUM(cachedInputTokens) cachedInputTokens, SUM(total_tokens) total_tokens, SUM(actual_cost_micros) actual_cost_micros, SUM(recordedChargeMicros) recordedChargeMicros FROM usage_quarters",
  );
  assert.deepEqual(
    [
      q.calls,
      q.request_count,
      q.cachedInputTokens,
      q.total_tokens,
      q.actual_cost_micros,
      q.recordedChargeMicros,
    ],
    [5, 5, 10, 60, 35, 35],
  );
  const resumed = f.open();
  assert.equal(
    (await (await f.ingest(resumed, { ...f.event(0), actual_cost_micros: 999 })).json()).outcome,
    "duplicate",
  );
  assert.equal((await (await f.ingest(resumed, f.event(6))).json()).outcome, "stored");
  await resumed.alarm();
  assert.equal(f.read("SELECT SUM(actual_cost_micros) AS n FROM usage_quarters").n, 42);
  f.at(start + 31 * day);
  await resumed.alarm();
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_quarters").n, 0);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_receipts").n, 0);
  assert.equal(f.read("SELECT SUM(actual_cost_micros) n FROM usage_day_history").n, 42);
  assert.equal(
    (await (await f.ingest(resumed, f.event(0))).json()).outcome,
    "expired_by_retention",
  );
  await f.open().alarm();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 6);
});

test("compaction failure rolls back deletes, charges and receipt writes as one unit", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, f.event(0));
  f.at(start + day + 1);
  f.db.exec(
    "CREATE TRIGGER interrupt BEFORE INSERT ON usage_receipts BEGIN SELECT RAISE(ABORT,'receipt interrupted'); END",
  );
  await assert.rejects(l.alarm(), /receipt interrupted/);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 1);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_quarters").n, 0);
  assert.equal(f.read("SELECT SUM(actual_cost_micros) n FROM usage_rollups").n, 7);
  f.db.exec("DROP TRIGGER interrupt");
  await f.open().alarm();
  assert.equal(f.read("SELECT SUM(actual_cost_micros) n FROM usage_quarters").n, 7);
});

test("a full pre-tier ledger can bootstrap and resume writes without increasing the page cap", async (t) => {
  const f = setup(t);
  f.open();
  f.db.exec(
    "DROP TRIGGER usage_compacted_duplicate; DROP TABLE usage_quarters; DROP TABLE usage_receipts; DROP TABLE usage_day_history; DROP TABLE usage_tier_transition",
  );
  for (let i = 0; i < 1000; i++) f.insert({ ...f.event(i), client: "x".repeat(900) });
  f.db.exec("VACUUM");
  const pages = f.read("PRAGMA page_count").page_count;
  f.db.exec("PRAGMA max_page_count=" + pages);
  assert.throws(
    () => f.insert({ ...f.event(1001), client: "x".repeat(9000) }),
    /database or disk is full/,
  );
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  f.at(start + 2 * day);
  const upgraded = f.open();
  const newEvent = { ...f.event(2000), occurred_at_ms: Date.now(), client: "x".repeat(9000) };
  assert.equal((await (await f.ingest(upgraded, newEvent)).json()).outcome, "stored");
  for (let i = 0; i < 5; i++) await f.open().alarm();
  assert.equal(f.read("SELECT sum(calls) n FROM usage_quarters").n, 1000);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 1);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_receipts").n, 1000);
  assert.ok(f.read("PRAGMA freelist_count").freelist_count > pages / 2);
  assert.equal(f.read("PRAGMA page_count").page_count, pages);
  assert.equal((await (await f.ingest(upgraded, f.event(15))).json()).outcome, "duplicate");
});

test("invalid text principals never become credential-owned and original grant counters survive", async (t) => {
  const f = setup(t),
    ledger = f.open();
  const row = {
    ...f.event(1),
    principal_id: "invalid",
    credential_id: "key",
    cached_input_tokens: 20,
  };
  await f.ingest(ledger, row);
  f.at(start + 2 * day);
  const read = async (path) => (await ledger.fetch(new Request("https://ledger/" + path))).json();
  const check = async () => {
    const cred = await read("snapshot?policy_id=policy&events=credential&event_owner=key");
    assert.equal(cred.personal.summary.requestCount, 0);
    const admin = await read("snapshot?policy_id=policy&events=admin");
    assert.equal(admin.principals[0].principalId, "invalid");
    assert.equal((await read("grant-usage?policy_id=policy&days=7")).grants[0].cacheReadTokens, 20);
  };
  await check();
  await ledger.alarm();
  await check();
});

test("an existing tier schema recovers from pressure on reopen before the first scheduled alarm", async (t) => {
  const f = setup(t),
    l = f.open();
  const delayed = { ...f.event(1), occurred_at_ms: start - 3 * day };
  await f.ingest(l, delayed);
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  const reopened = f.open();
  assert.equal(f.read("SELECT calls FROM usage_quarters").calls, 1);
  assert.equal((await (await f.ingest(reopened, delayed)).json()).outcome, "duplicate");
  f.state.storage.sql.databaseSize = 1000000;
  assert.equal(f.read("SELECT activate_ms FROM usage_tier_transition").activate_ms, 0);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 0);
});
