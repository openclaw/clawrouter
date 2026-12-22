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
    "DROP TRIGGER usage_compacted_duplicate; DROP TABLE usage_quarters; DROP TABLE usage_quarter_days; DROP TABLE usage_receipts; DROP TABLE usage_day_history; DROP TABLE usage_tier_transition",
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

test("an expiring event reaches daily history even before the transition starts", async (t) => {
  const f = setup(t),
    l = f.open();
  const at = start - 30 * day + 3600000;
  for (let i = 1; i <= 8; i++) await f.ingest(l, { ...f.event(i), occurred_at_ms: at });
  f.at(start + 3600001);
  assert.equal(
    (await (await f.ingest(l, { ...f.event(8), occurred_at_ms: Date.now() })).json()).outcome,
    "stored",
  );
  await l.alarm();
  await f.open().alarm();
  assert.deepEqual(
    { ...f.read("SELECT SUM(calls) calls,SUM(actual_cost_micros) charge FROM usage_day_history") },
    { calls: 8, charge: 56 },
  );
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 1);
});

test("a compacted receipt resolves even a replay with an expired timestamp", async (t) => {
  const f = setup(t),
    l = f.open(),
    e = f.event(1);
  await f.ingest(l, e);
  f.at(start + 2 * day);
  await l.alarm();
  assert.equal(
    (await (await f.ingest(f.open(), { ...e, occurred_at_ms: 0 })).json()).outcome,
    "duplicate",
  );
  f.at(start + 31 * day);
  assert.equal(
    (await (await f.ingest(f.open(), { ...e, occurred_at_ms: Date.now() })).json()).outcome,
    "stored",
  );
});

test("older writers with valid raw email aliases keep personal totals across migration", async (t) => {
  const f = setup(t),
    l = f.open();
  f.insert({ ...f.event(1), principal_id: " Alice@Example.com " });
  f.db.exec("UPDATE usage_events SET principal_key=NULL");
  f.at(start + 2 * day);
  const get = async () =>
    (
      await l.fetch(
        new Request("https://ledger/daily-usage", {
          method: "POST",
          body: JSON.stringify({
            policyId: "policy",
            scope: { kind: "principal", id: "alice@example.com" },
            now: Date.now(),
          }),
        }),
      )
    ).json();
  const before = await get();
  assert.equal(before[0].calls, 1);
  await l.alarm();
  assert.deepEqual(await get(), before);
});

test("malformed historical cache counters cannot strand an emergency upgrade", async (t) => {
  const f = setup(t);
  f.open();
  f.insert({ ...f.event(1), cached_input_tokens: 1.5 });
  f.insert(f.event(2));
  f.db.exec("UPDATE usage_events SET event_json='broken' WHERE id='event-2'");
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  f.at(start + 2 * day);
  f.open();
  assert.equal(f.read("SELECT SUM(request_count) n FROM usage_quarters").n, 2);
  assert.equal(f.read("SELECT SUM(actual_cost_micros) n FROM usage_quarters").n, 14);
});

test("an interrupted daily archive retains the original and retry accounts only once", async (t) => {
  const f = setup(t),
    l = f.open(),
    event = f.event(1);
  await f.ingest(l, event);
  f.at(start + 31 * day);
  f.db.exec(
    "CREATE TRIGGER fail_day BEFORE INSERT ON usage_day_history BEGIN SELECT RAISE(ABORT,'daily failed'); END",
  );
  await assert.rejects(l.alarm(), /daily failed/);
  assert.equal(f.read("SELECT COUNT(*) AS n FROM usage_events").n, 1);
  f.db.exec("DROP TRIGGER fail_day");
  await f.open().alarm();
  await f.open().alarm();
  assert.equal(f.read("SELECT SUM(actual_cost_micros) AS n FROM usage_day_history").n, 7);
  assert.equal(f.read("SELECT COUNT(*) AS n FROM usage_events").n, 0);
});

test("an expired-only full prior store frees pages before creating the archive", async (t) => {
  const f = setup(t);
  f.open();
  f.db.exec(
    "DROP TRIGGER usage_compacted_duplicate; DROP TABLE usage_quarters; DROP TABLE usage_quarter_days; DROP TABLE usage_receipts; DROP TABLE usage_day_history; DROP TABLE usage_tier_transition",
  );
  for (let i = 0; i < 1000; i++) f.insert(f.event(i));
  f.db.exec("VACUUM");
  const pages = f.read("PRAGMA page_count").page_count;
  f.db.exec("PRAGMA max_page_count=" + pages);
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  f.at(start + 31 * day);
  const ledger = f.open();
  for (let i = 0; i < 8; i++) await ledger.alarm();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 1000);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 0);
  assert.equal(
    (await (await f.ingest(ledger, { ...f.event(2000), occurred_at_ms: Date.now() })).json())
      .outcome,
    "stored",
  );
});

test("credential ownership never falls back to unverified JSON after compaction", async (t) => {
  const f = setup(t),
    l = f.open();
  f.insert({ ...f.event(1), credential_id: "key" });
  f.db.exec("UPDATE usage_events SET principal_id=NULL, principal_key=NULL, credential_id=NULL");
  f.at(start + 2 * day);
  const count = async () =>
    (
      await (
        await l.fetch(
          new Request("https://ledger/snapshot?policy_id=policy&events=credential&event_owner=key"),
        )
      ).json()
    ).personal.summary.requestCount;
  assert.equal(await count(), 0);
  await l.alarm();
  assert.equal(await count(), 0);
});

test("pressure activates all readers on a running shard and historical key activity seeks by owner", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, { ...f.event(1), occurred_at_ms: start - 2 * day });
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  await l.alarm();
  assert.equal(f.read("SELECT activate_ms n FROM usage_tier_transition").n, 0);
  assert.equal(f.read("SELECT sum(calls) n FROM usage_quarters").n, 1);
  await l.fetch(
    new Request("https://ledger/credential-activity", {
      method: "POST",
      body: JSON.stringify({
        policyId: "policy",
        principal: "alice@example.com",
        credentialIds: ["key-a"],
        now: start,
      }),
    }),
  );
  const sql = f.queries.findLast((q) => q.includes("WITH historical AS MATERIALIZED"));
  const plan = f.db
    .prepare("EXPLAIN QUERY PLAN " + sql)
    .all(...Array((sql.match(/\?/g) ?? []).length).fill(null));
  assert.ok(
    plan.some(
      (r) =>
        r.detail.includes("usage_quarter_days_key") &&
        r.detail.includes("ledger_key=?") &&
        r.detail.includes("day_start_ms>"),
    ),
    JSON.stringify(plan),
  );
  assert.ok(sql.includes("ORDER BY slot_ms DESC, last_ms DESC LIMIT 1"));
  assert.ok(
    plan.some(
      (r) =>
        r.detail.includes("usage_quarter_activity") &&
        r.detail.includes("principal_key=?") &&
        r.detail.includes("ledger_key=?"),
    ),
    JSON.stringify(plan),
  );
});

test("8 GB reclaims oldest archived days only, in bounded batches, until pressure clears", async (t) => {
  const f = setup(t),
    l = f.open();
  const sql = f.state.storage.sql;
  const insert = f.db.prepare(
    `INSERT INTO usage_day_history(tenant_id,policy_id,day_start_ms,provider,model,calls) VALUES('tenant','policy',?,'openai',?,1)`,
  );
  for (let i = 0; i < 310; i++) insert.run(start - 60 * day, "m" + i);
  insert.run(start - 50 * day, "mid");
  insert.run(start - 40 * day, "new");
  f.at(start + 2 * day);
  await f.ingest(l, { ...f.event(3), occurred_at_ms: Date.now() });
  await f.ingest(l, f.event(4));
  sql.databaseSize = 7999999999;
  await l.alarm();
  const count = () => f.read("SELECT COUNT(*) n FROM usage_day_history").n;
  assert.equal(count(), 312);
  sql.databaseSize = 8000000000;
  await l.alarm();
  assert.equal(count(), 56);
  sql.databaseSize = 7900000000;
  await f.open().alarm();
  assert.equal(count(), 2);
  await l.alarm();
  assert.equal(count(), 2);
  sql.databaseSize = 8000000001;
  await l.alarm();
  assert.equal(count(), 1);
  assert.equal(f.read("SELECT model FROM usage_day_history").model, "new");
  for (const table of ["usage_events", "usage_receipts", "usage_quarters"])
    assert.equal(f.read("SELECT COUNT(*) n FROM " + table).n, 1);
  assert.equal((await (await f.ingest(l, f.event(4))).json()).outcome, "duplicate");
});

test("full legacy ledger with expired backlog and one small retained event can create its schema", async (t) => {
  const f = setup(t);
  f.open();
  f.db.exec(
    "DROP TRIGGER usage_compacted_duplicate; DROP TABLE usage_quarters; DROP TABLE usage_quarter_days; DROP TABLE usage_receipts; DROP TABLE usage_day_history; DROP TABLE usage_tier_transition",
  );
  for (let i = 0; i < 800; i++) f.insert(f.event(i));
  f.at(start + 32 * day);
  f.insert({ ...f.event(801), occurred_at_ms: Date.now() - 2 * day, metadata: "" });
  f.db.exec("VACUUM");
  f.db.exec("PRAGMA max_page_count=" + f.read("PRAGMA page_count").page_count);
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  const restored = f.open();
  f.state.storage.sql.databaseSize = 1000000;
  for (let i = 0; i < 6; i++) await restored.alarm();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 800);
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_quarters").n, 1);
});

test("historical fractional token counts cannot block a valid charge", async (t) => {
  const f = setup(t);
  f.open();
  f.insert({ ...f.event(1), input_tokens: 1.5, output_tokens: 2.5, total_tokens: 4.5 });
  f.insert(f.event(2));
  f.at(start + 2 * day);
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  f.open();
  assert.deepEqual(
    {
      ...f.read(
        "SELECT SUM(request_count) n,SUM(actual_cost_micros) charge,SUM(input_tokens) i,SUM(output_tokens) o,SUM(total_tokens) tokens FROM usage_quarters",
      ),
    },
    { n: 2, charge: 14, i: 9, o: 3, tokens: 12 },
  );
});

test("a report cut survives archiving only invisible old quarters", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, f.event(1));
  f.at(start + 2 * day);
  await l.alarm();
  f.at(start + 32 * day);
  const floor = Date.now() - day,
    cut = openUsageReportCut(f.state.storage.sql, floor, Date.now());
  await l.alarm();
  validateUsageVisibility(f.state.storage.sql, cut, floor, Date.now());
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 1);
});

test("historical activity does not hide a truncated lookup with a newer unobserved call", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, f.event(1));
  f.at(start + 3 * day);
  await l.alarm();
  const read = async () =>
    (
      await (
        await l.fetch(
          new Request("https://ledger/credential-activity", {
            method: "POST",
            body: JSON.stringify({
              policyId: "policy",
              principal: "alice@example.com",
              credentialIds: ["key-a"],
              now: Date.now(),
            }),
          }),
        )
      ).json()
    ).activity[0];
  assert.equal((await read()).lastActiveAt, f.event(1).occurred_at_ms);
  f.insert({ ...f.event(2), occurred_at_ms: Date.now() - 500 });
  for (let i = 0; i < 64; i++)
    f.insert({
      ...f.event(100 + i),
      policy_id: "policy",
      principal_id: "bob@example.com",
      occurred_at_ms: Date.now() - 100 + i,
    });
  assert.equal((await read()).lastActiveAt, null);
});

test("one expired row cannot crowd out a full batch of retained detail at the page cap", async (t) => {
  const f = setup(t);
  f.open();
  f.db.exec(
    "DROP TRIGGER usage_compacted_duplicate; DROP TABLE usage_quarters; DROP TABLE usage_quarter_days; DROP TABLE usage_receipts; DROP TABLE usage_day_history; DROP TABLE usage_tier_transition",
  );
  f.at(start + 32 * day);
  f.insert({ ...f.event(0), metadata: "" });
  for (let i = 1; i <= 800; i++)
    f.insert({ ...f.event(i), occurred_at_ms: Date.now() - 2 * day - i });
  f.db.exec("VACUUM");
  f.db.exec("PRAGMA max_page_count=" + f.read("PRAGMA page_count").page_count);
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  const restored = f.open();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 1);
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_quarters").n, 255);
  assert.equal(
    (await (await f.ingest(restored, { ...f.event(800), occurred_at_ms: 0 })).json()).outcome,
    "duplicate",
  );
});

test("fractional historical charges do not block valid accounting or daily archival", async (t) => {
  const f = setup(t);
  f.open();
  f.insert({ ...f.event(1), actual_cost_micros: 1.5 });
  f.insert(f.event(2));
  f.at(start + 2 * day);
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  const l = f.open();
  for (const table of ["usage_quarters", "usage_day_history"]) {
    assert.deepEqual(
      {
        ...f.read(
          `SELECT sum(calls) n, sum(actual_cost_micros) charge, sum(chargeReportedCalls) known FROM ${table}`,
        ),
      },
      { n: 2, charge: 7, known: 1 },
    );
    f.at(start + 32 * day);
    await l.alarm();
  }
});

test("expiry before attribution backfill preserves unpriced usage from canonical JSON", async (t) => {
  const f = setup(t),
    l = f.open();
  f.insert({ ...f.event(1), cost_basis: "unpriced_usage" });
  f.db.exec(
    "UPDATE usage_attribution_migration SET complete=0,last_rowid=0,upper_rowid=1; UPDATE usage_events SET cost_basis=NULL",
  );
  f.at(start + 31 * day);
  await l.alarm();
  assert.equal(f.read("SELECT SUM(unpriced_request_count) n FROM usage_day_history").n, 1);
});

test("a late write advances a pending alarm to the coming detail deadline", async (t) => {
  const f = setup(t),
    l = f.open();
  f.at(start + 2 * day);
  f.state.storage.sql.databaseSize = 10 * 1024 ** 3;
  let alarm = Date.now() + day;
  f.state.storage.getAlarm = async () => alarm;
  f.state.storage.setAlarm = async (at) => {
    alarm = at;
  };
  await f.ingest(l, { ...f.event(1), occurred_at_ms: Date.now() - 23 * 3600000 });
  assert.equal(alarm, Date.now() + 3600000 + 900000 + 1);
});

test("legacy grant cache coercion survives folding and SQL reduces many owners to one daily group", async (t) => {
  const f = setup(t),
    l = f.open();
  for (let i = 0; i < 120; i++)
    f.insert({
      ...f.event(i),
      policy_id: "policy",
      provider: "openai",
      principal_id: `owner${i}@example.com`,
      cached_input_tokens: i === 0 ? "12x" : 4,
      cache_write_input_tokens: i === 1 ? "3.0" : 0,
    });
  f.at(start + 2 * day);
  const grants = async () =>
    (
      await (
        await l.fetch(new Request("https://ledger/grant-usage?policy_id=policy&days=7"))
      ).json()
    ).grants;
  const before = await grants();
  assert.equal(before[0].cacheReadTokens, 488);
  await l.alarm();
  const execute = f.state.storage.sql.exec;
  let rows = 0;
  f.state.storage.sql.exec = (s, ...args) => {
    const result = execute(s, ...args);
    if (s.includes("FROM usage_quarters") && s.includes("cacheReadTokens")) rows += result.length;
    return result;
  };
  assert.deepEqual(await grants(), before);
  assert.equal(rows, 1);
  assert.equal(f.read("SELECT SUM(cachedInputTokens) AS n FROM usage_quarters").n, 476);
});

test("full recent-only ledger reopens by reclaiming an unread projection without dropping detail", async (t) => {
  const f = setup(t),
    l = f.open();
  for (let i = 0; i < 350; i++) await f.ingest(l, f.event(i));
  f.insert(f.event(351));
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_report_events").n, 350);
  f.db.exec(
    "DROP TRIGGER usage_compacted_duplicate; DROP TABLE usage_quarters; DROP TABLE usage_quarter_days; DROP TABLE usage_receipts; DROP TABLE usage_day_history; DROP TABLE usage_tier_transition; VACUUM",
  );
  f.db.exec("PRAGMA max_page_count=" + f.read("PRAGMA page_count").page_count);
  f.state.storage.sql.databaseSize = 10000000000;
  const upgraded = f.open();
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 351);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_report_events").n, 0);
  assert.equal((await (await f.ingest(upgraded, f.event(352))).json()).outcome, "stored");
});

test("daily accumulation beyond SQLite integer range retains exact parts and never blocks expiration", async (t) => {
  const f = setup(t),
    l = f.open();
  for (let i = 0; i < 1025; i++)
    f.insert({
      ...f.event(i),
      credential_id: `key-${i}`,
      policy_id: "policy",
      provider: "openai",
      input_tokens: Number.MAX_SAFE_INTEGER,
    });
  f.at(start + 2 * day);
  for (let i = 0; i < 6; i++) await l.alarm();
  f.at(start + 32 * day);
  for (let i = 0; i < 6; i++) await l.alarm();
  const parts = f.db.prepare("SELECT calls,input_tokens FROM usage_day_history").all();
  assert.equal(
    parts.reduce((n, r) => n + BigInt(r.input_tokens), 0n),
    1025n * BigInt(Number.MAX_SAFE_INTEGER),
  );
  assert.equal(
    parts.reduce((n, r) => n + r.calls, 0),
    1025,
  );
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_quarters").n, 0);
});

test("a full verified recent projection is expendable but its only authoritative copy is not", async (t) => {
  const f = setup(t),
    l = f.open();
  for (let i = 0; i < 300; i++) await f.ingest(l, f.event(i));
  assert.equal(
    f.read("SELECT verified_generation=generation verified FROM usage_report_coverage").verified,
    1,
  );
  f.db.exec(
    "DROP TRIGGER usage_compacted_duplicate; DROP TABLE usage_quarters; DROP TABLE usage_quarter_days; DROP TABLE usage_receipts; DROP TABLE usage_day_history; DROP TABLE usage_tier_transition; VACUUM",
  );
  f.db.exec("PRAGMA max_page_count=" + f.read("PRAGMA page_count").page_count);
  f.state.storage.sql.databaseSize = 10000000000;
  const next = f.open();
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 300);
  assert.equal(
    f.read("SELECT verified_generation=generation verified FROM usage_report_coverage").verified,
    0,
  );
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_report_events").n, 0);
  assert.equal((await (await f.ingest(next, f.event(301))).json()).outcome, "stored");
  assert.equal(f.read("SELECT SUM(request_count) n FROM usage_rollups").n, 301);
});

test("Home reads only daily data after transfer, late arrival, and expiry", async (t) => {
  const f = setup(t),
    l = f.open();
  for (let i = 1; i <= 65; i++)
    await f.ingest(l, { ...f.event(i), model: "m" + i, policy_id: "policy" });
  f.at(start + 2 * day);
  await l.alarm();
  await f.ingest(l, { ...f.event(90), policy_id: "policy" });
  await l.alarm();
  const daily = async (scope) => {
    f.queries.length = 0;
    const response = await l.fetch(
      new Request("https://ledger/daily-usage", {
        method: "POST",
        body: JSON.stringify({ policyId: "policy", now: Date.now(), scope }),
      }),
    );
    assert.equal(response.status, 200);
    assert.ok(f.queries.every((q) => !q.includes("FROM usage_quarters")));
    return response.json();
  };
  assert.equal((await daily({ kind: "admin" }))[0].calls, 66);
  assert.equal(
    (await daily({ kind: "principal", id: "alice@example.com" }))[0].reportedTokens,
    792,
  );
  f.at(start + 32 * day);
  await l.alarm();
  assert.deepEqual(await daily({ kind: "admin" }), []);
});

test("pruning cannot jump over pending quarters even if a newer archived day has settled", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, f.event(1));
  f.at(start + 2 * day);
  await l.alarm();
  const newer = start + day - day / 2;
  f.db
    .prepare(
      "INSERT INTO usage_day_history(tenant_id,policy_id,day_start_ms,provider,model,calls) VALUES('tenant','policy',?,'openai','m',10)",
    )
    .run(newer);
  f.at(start + 34 * day);
  f.state.storage.sql.databaseSize = 8000000000;
  await l.alarm();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 11);
  assert.equal(f.read("SELECT prune_through_ms n FROM usage_tier_transition").n, -1);
  f.at(start + 34 * day + 900001);
  await l.alarm();
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_day_history").n, 10);
  f.state.storage.sql.databaseSize = 6000000000;
  await l.alarm();
  assert.equal(f.read("SELECT day_start_ms n FROM usage_day_history").n, newer);
});

for (const path of ["reopen", "alarm", "ingest"])
  test(`an installed store reclaims verified projection under new pressure through ${path}`, async (t) => {
    const f = setup(t),
      l = f.open();
    for (let i = 0; i < 320; i++) await f.ingest(l, f.event(i));
    f.db.exec("VACUUM");
    const cap = f.read("PRAGMA page_count").page_count;
    f.db.exec("PRAGMA max_page_count=" + cap);
    f.state.storage.sql.databaseSize = 10000000000;
    if (path === "alarm") await l.alarm();
    const owner = path === "reopen" ? f.open() : l;
    const sent = await f.ingest(owner, { ...f.event(321), metadata: "x".repeat(9000) });
    assert.equal((await sent.json()).outcome, "stored");
    assert.equal(f.read("SELECT COUNT(*) n FROM usage_report_events").n, 0);
    assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 321);
    assert.equal(f.read("SELECT SUM(request_count) n FROM usage_rollups").n, 321);
  });

test("a reversed wall clock never brings old detail back to a snapshot", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, { ...f.event(1), occurred_at_ms: start - 500 });
  f.db.exec(`UPDATE usage_report_visibility SET observed_clock=${start + day}`);
  f.at(start + day - 1000);
  const snapshot = await (
    await l.fetch(new Request("https://ledger/snapshot?events=admin&policy_id=policy"))
  ).json();
  assert.equal(snapshot.summary.requestCount, 1);
  assert.deepEqual(snapshot.events, []);
});

test("snapshot reads use maintained daily contributions and only the partial cutoff day from quarters", async (t) => {
  const f = setup(t),
    l = f.open();
  for (let i = 1; i < 75; i++)
    await f.ingest(l, { ...f.event(i), policy_id: "policy", model: "m" + i });
  f.at(start + 3 * day);
  await l.alarm();
  f.queries.length = 0;
  const snapshot = await (
    await l.fetch(new Request("https://ledger/snapshot?events=admin&policy_id=policy"))
  ).json();
  assert.equal(snapshot.summary.requestCount, 74);
  assert.equal(snapshot.principals[0].summary.requestCount, 74);
  const history = f.queries.filter(
    (q) => q.includes("FROM usage_quarters") && !q.includes("LIMIT 1"),
  );
  assert.ok(history.length > 0);
  assert.ok(history.every((q) => q.includes("FROM usage_quarter_days") && q.includes("slot_ms <")));
});

test("emergency reopen frees settled daily archive before a quarter needs a new page", async (t) => {
  const f = setup(t);
  f.open();
  const insert = f.db.prepare(
    `INSERT INTO usage_day_history(tenant_id,policy_id,day_start_ms,provider,model,calls) VALUES('tenant','policy',?,'openai',?,1)`,
  );
  for (let i = 0; i < 256; i++) insert.run(start - 60 * day, "old" + i + "x".repeat(300));
  f.insert({ ...f.event(1), occurred_at_ms: start - 2 * day, metadata: "", model: "a" });
  for (let i = 2; i <= 30; i++) f.insert({ ...f.event(i), metadata: "" });
  f.db.exec("VACUUM");
  f.db.exec("PRAGMA max_page_count=" + f.read("PRAGMA page_count").page_count);
  f.state.storage.sql.databaseSize = 10000000000;
  f.open();
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_day_history").n, 0);
  assert.equal(f.read("SELECT SUM(calls) n FROM usage_quarters").n, 1);
  assert.equal(f.read("SELECT COUNT(*) n FROM usage_events").n, 29);
});

test("reclaiming a verified projection keeps activation when pressure drops before the alarm", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, { ...f.event(1), occurred_at_ms: start - 2 * day });
  f.state.storage.sql.databaseSize = 10000000000;
  await f.ingest(l, f.event(2));
  f.state.storage.sql.databaseSize = 100000;
  assert.equal(f.read("SELECT activate_ms n FROM usage_tier_transition").n, 0);
  const r = await (
    await l.fetch(new Request("https://ledger/snapshot?events=admin&policy_id=policy"))
  ).json();
  assert.deepEqual(
    r.events.map((e) => e.id),
    ["event-2"],
  );
});

test("a pressure reopen persists the clock before folding and prevents time reversal exposing a gap", async (t) => {
  const f = setup(t);
  f.open();
  f.insert({ ...f.event(1), occurred_at_ms: start - 500 });
  f.at(start + day);
  f.state.storage.sql.databaseSize = 10000000000;
  const l = f.open();
  f.state.storage.sql.databaseSize = 100000;
  f.at(start + day - 1000);
  assert.equal(f.read("SELECT observed_clock n FROM usage_report_visibility").n, start + day);
  const query = f.query();
  query.range.from = start - 1000;
  query.range.to = Date.now();
  query.range.retentionStart = Date.now() - 30 * day;
  const r = await (
    await l.fetch(
      new Request("https://ledger/personal-events", {
        method: "POST",
        body: JSON.stringify({ query, limit: 2 }),
      }),
    )
  ).json();
  assert.equal(r.detailFrom, start);
  assert.equal(r.historyComplete, false);
});

test("emergency reopen reclaims expired receipts before creating new quarter groups", async (t) => {
  const f = setup(t);
  f.open();
  f.at(start + 2 * day);
  const add = f.db.prepare("INSERT INTO usage_receipts VALUES (?,?)");
  for (let i = 0; i < 512; i++) add.run(`receipt-${i}-${"a".repeat(180)}`, start - 40 * day + i);
  f.insert({ ...f.event(1), metadata: "", model: "one" });
  for (let i = 2; i < 18; i++)
    f.insert({ ...f.event(i), occurred_at_ms: Date.now() - i, metadata: "" });
  f.db.exec("VACUUM");
  f.db.exec("PRAGMA max_page_count=" + f.read("PRAGMA page_count").page_count);
  f.state.storage.sql.databaseSize = 10000000000;
  f.open();
  assert.equal(f.read("SELECT count(*) n FROM usage_receipts").n, 257);
  assert.equal(f.read("SELECT sum(calls) n FROM usage_quarters").n, 1);
});

test("a duplicate after alarm failure restores the original upcoming deadline", async (t) => {
  const f = setup(t),
    l = f.open();
  f.at(start + 2 * day);
  f.state.storage.sql.databaseSize = 10000000000;
  let alarm = null;
  const event = { ...f.event(1), occurred_at_ms: Date.now() - 23 * 3600000 };
  f.state.storage.setAlarm = async () => {
    throw Error("alarm unavailable");
  };
  await assert.rejects(f.ingest(l, event), /alarm unavailable/);
  f.state.storage.setAlarm = async (at) => {
    alarm = at;
  };
  assert.equal(
    (await (await f.ingest(l, { ...event, occurred_at_ms: Date.now() })).json()).outcome,
    "duplicate",
  );
  assert.equal(alarm, Date.now() + 4500001);
});

test("daily history settlement uses the same monotonic clock as pressure cleanup", async (t) => {
  const f = setup(t),
    l = f.open();
  await f.ingest(l, f.event(1));
  f.at(start + 2 * day);
  await l.alarm();
  f.at(start + 32 * day);
  const observed = Date.now() + 1200000;
  f.db.exec(`UPDATE usage_report_visibility SET observed_clock=${observed}`);
  f.state.storage.sql.databaseSize = 8000000000;
  await l.alarm();
  await l.alarm();
  assert.equal(f.read("SELECT archived_ms FROM usage_day_history")?.archived_ms, observed);
});
