import assert from "node:assert/strict";
import test from "node:test";
import { insertUsageReportEvent, openUsageReportCut, withUsageReportPair } from "../usage-report-store.ts";
import { validateUsageVisibility } from "../usage-report-visibility.ts";
import { usageReportFixture } from "./usage-report-fixture.mjs";
import { legacySnapshot, snapshotRequest } from "./usage-snapshot-fixture.mjs";

const day = 86_400_000, now = Date.parse("2026-12-10T12:00:00Z"), cutoff = now - 30 * day;

function fixture(t) {
  t.mock.method(Date, "now", () => now);
  const f = usageReportFixture(now);
  t.after(() => f.db.close());
  f.open();
  return f;
}

function holdAlarmLookup(f) {
  const held = Promise.withResolvers();
  f.state.storage.getAlarm = () => held.promise;
  f.state.waitUntil = work => { held.wake = work; };
  return held;
}

test("expired backlog preserves receipts, rolling totals, projection coverage and cuts across alarm retries", async t => {
  const f = fixture(t), { sql, transactionSync } = f.state.storage;
  const event = (id, at, extra) => f.event(id, { occurred_at_ms: at, policy_id: "policy", ...extra });
  const insert = value => { f.insert(value); insertUsageReportEvent(sql, value); };
  transactionSync(() => withUsageReportPair(sql, () => {
    for (let i = 1; i <= 4_041; i++) insert(event(i, cutoff - i));
    insert(event(5000, cutoff, { principal_id: " Alice@Example.com ", cost_basis: "unpriced_usage" }));
    insert(event(5001, cutoff + 1, { principal_id: null }));
    insert(event(5002, now - day, { principal_id: "bob@example.com" }));
    insert(event(5003, cutoff + 2, { policy_id: "other" }));
  }));
  const ledger = f.open(), cut = openUsageReportCut(sql, now - day, now);
  const expired = () => f.db.prepare("SELECT COUNT(*) AS n FROM usage_events WHERE occurred_at_ms < ?").get(cutoff).n;
  Date.now.mock.mockImplementation(() => now - 1000);
  const replacement = event(500, now - 1000);
  assert.equal((await (await f.ingest(f.open(), replacement)).json()).outcome, "stored");
  assert.equal(expired(), 4_036);
  assert.equal((await (await f.ingest(ledger, event(500, cutoff - 500))).json()).outcome, "duplicate");
  assert.equal((await (await f.ingest(ledger, event(2, cutoff - 2))).json()).outcome, "expired_by_retention");
  for (const scope of [{ kind: "admin" }, { kind: "principal", id: "alice@example.com" }, { kind: "credential", id: "key-a" }]) {
    const expected = legacySnapshot(f.db, scope, now);
    assert.deepEqual(await (await ledger.fetch(snapshotRequest(scope))).json(), expected);
  }
  const query = f.query();
  query.range = { ...query.range, from: cutoff - 2000, to: cutoff - 1 };
  const page = await ledger.fetch(new Request("https://ledger/personal-events", { method: "POST", body: JSON.stringify({ query, limit: 1 }) }));
  assert.deepEqual((await page.json()).events, []);
  const lookup = holdAlarmLookup(f);
  const grants = await (await ledger.fetch(new Request("https://ledger/grant-usage?policy_id=policy&days=31"))).json();
  assert.equal(grants.grants.reduce((sum, grant) => sum + grant.requests, 0), 4);
  assert.ok(lookup.wake);
  lookup.reject(new Error("alarm unavailable"));
  await lookup.wake;
  Date.now.mock.mockImplementation(() => now);
  const remaining = expired();
  assert.ok(remaining > 4000);
  f.db.exec("CREATE TRIGGER stop_expiry BEFORE DELETE ON usage_report_events BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
  await assert.rejects(ledger.alarm(), /interrupted/);
  assert.equal(expired(), remaining);
  assert.equal(f.db.prepare("SELECT retention_marker FROM usage_report_visibility").get().retention_marker, null);
  f.db.exec("DROP TRIGGER stop_expiry");
  for (let n = remaining; n > 0; n -= 2000) {
    await f.open().alarm();
    assert.equal(expired(), Math.max(0, n - 2000));
    if (n > 2000) assert.equal(f.alarm(), now + 500);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM usage_report_events").get().n, expired() + 5);
    assert.equal(f.db.prepare("SELECT SUM(request_count) AS n FROM usage_rollups").get().n, expired() + 5);
    assert.equal(f.report().projectionComplete, true);
    validateUsageVisibility(sql, cut, cut.floor, now);
  }
  assert.equal(f.alarm(), now + 900_000);
});

test("a pressured expiry backlog yields to reads and continues across an alarm retry", async t => {
  const f = fixture(t), { sql } = f.state.storage;
  for (let i = 0; i < 501; i++) f.insert(f.event(i, { policy_id: "policy", occurred_at_ms: cutoff - 1 }));
  f.insert(f.event(501, { policy_id: "policy", occurred_at_ms: now - 1000 }));
  const rows = () => f.db.prepare("SELECT COUNT(*) AS n FROM usage_events").get().n;
  sql.databaseSize = 9.5 * 1024**3;
  await f.open().alarm();
  const left = rows();
  assert.ok(left > 1 && left < 502);
  assert.equal(f.alarm(), now + 500);
  const scope = {kind:"admin"};
  assert.deepEqual(await (await f.open().fetch(snapshotRequest(scope))).json(), legacySnapshot(f.db,scope,now));
  sql.databaseSize = 0;
  await f.open().alarm({isRetry:true, retryCount:1});
  assert.ok(rows() > 1 && rows() < left - 4);
  await f.open().alarm();
  assert.equal(rows(),1);
  assert.equal(f.db.prepare("SELECT SUM(request_count) AS n FROM usage_rollups").get().n,1);
});

test("a complete read wakes orphan-only retention without waiting for alarm storage", async t => {
  const f = fixture(t), held = holdAlarmLookup(f), alarms = [];
  f.db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i < 4001)
    INSERT INTO usage_report_events(id, occurred_at_ms, tenant_id, policy_id, provider, status, call_kind, lane, cost_class, detail_json)
    SELECT 'orphan-' || i, ?, 'tenant', 'policy', 'openai', 'success', 'generation', 'api', 'unknown', '{}' FROM n`).run(cutoff - 1);
  f.db.exec("DROP TABLE usage_report_coverage");
  f.state.storage.setAlarm = async at => { alarms.push(at - now); };
  const ledger = f.open();
  const request = new Request("https://ledger/complete-usage", { method: "POST", body: JSON.stringify({
    action: "capture", tenantId: "tenant", policyId: "policy",
    query: { from: now - day, to: now, timezone: "UTC", grain: "day", groupBy: "model", rankBy: "calls", filters: {} },
  }) });
  assert.equal((await (await ledger.fetch(request)).json()).kind, "complete");
  held.resolve(now + day);
  await held.wake;
  assert.deepEqual(alarms, [500]);
  const count = () => f.db.prepare("SELECT COUNT(*) AS n FROM usage_report_events").get().n;
  assert.equal(count(), 4001);
  await ledger.alarm();
  assert.equal(count(), 1);
  assert.deepEqual(alarms, [500, 500]);
  await f.open().alarm();
  assert.equal(count(), 0);
  assert.deepEqual(alarms, [500, 500]);
});
