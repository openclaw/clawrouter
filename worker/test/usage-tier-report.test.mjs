import assert from "node:assert/strict";
import test from "node:test";
import { completeFixture, complete } from "./usage-complete-fixture.mjs";
import { personalUsage } from "../usage-report.ts";
import { dispatchCompleteUsageShard, withUsageReportPair } from "../usage-report-store.ts";
import { maintainUsageReportCells } from "../usage-report-cells.ts";
import { observeUsageClock } from "../usage-report-visibility.ts";
import { ensureUsageTiers, maintainUsageTiers } from "../usage-tiers.ts";
import { reportCellSlotMs as slot } from "../usage-report-protocol.ts";

const day = 86400000;
async function fixture(t) {
  let now = Math.floor(Date.now() / slot) * slot - day + 60000;
  t.mock.method(Date, "now", () => now);
  const f = await completeFixture(t, 1),
    [{ sql }] = f.shards.values();
  ensureUsageTiers(sql, now);
  now += day + 1000;
  f.now = now;
  const at = Math.floor((f.now - 2 * day) / slot) * slot;
  for (let i = 0; i < 7; i++) {
    const e = f.event("old-" + i, {
      occurred_at_ms: at + i + 1,
      credential_id: null,
      model: null,
      input_tokens: 4,
      grant_key: i < 2 ? "one" : "two",
      principal_id: i === 4 ? "bob@example.com" : "alice@example.com",
    });
    await f.ingest(0, e);
  }
  const [shard] = f.shards.values();
  shard.transactionSync(() =>
    withUsageReportPair(sql, () => {
      sql.exec("UPDATE usage_events SET tenant_id = 'other' WHERE id = 'old-5'");
      sql.exec("UPDATE usage_events SET policy_id = 'other' WHERE id = 'old-6'");
    }),
  );
  shard.transactionSync(() => maintainUsageTiers(sql, f.now));
  await f.ingest(0, f.event("live", { occurred_at_ms: now - 1000 }));
  return {
    f,
    sql,
    at,
    advance: (ms) => (now += ms),
    query: {
      ...f.query,
      to: now,
      from: at,
      groupBy: "key",
      filters: { user: "alice@example.com" },
    },
  };
}

test("permanent rows are additive with live projection and ledger, scoped before grouping and filtering", async (t) => {
  const { f, sql, at, query } = await fixture(t);
  for (const projection of [true, false]) {
    if (!projection) sql.exec("UPDATE usage_report_events SET report_format_version = 1");
    const report = complete(await f.read({ query }));
    assert.equal(report.metrics.calls, 5);
    assert.equal(report.metrics.inputTokens, 17);
    assert.equal(report.recordedChargeMicros, 35);
    assert.equal(report.buckets[0].metrics.calls, 4);
    assert.deepEqual(report.groups[0].identity, { owner: "alice@example.com", value: null });
    assert.equal(report.groups[0].costs[0].amountMicros, 28);
    const legacy = await personalUsage(
      f.env,
      [{ tenantId: "tenant", policyId: "p0" }],
      "alice@example.com",
      new URLSearchParams(),
    );
    assert.equal(legacy.metrics.calls, 5);
    assert.equal(legacy.projectionComplete, projection);
    assert.equal(legacy.groups.find((g) => g.value === null).metrics.calls, 4);
    assert.equal(complete(await f.read({ query: { ...query, filters: {} } })).metrics.calls, 6);
    assert.equal(complete(await f.read({ query: { ...query, from: at + 1 } })).metrics.calls, 1);
    assert.equal(
      complete(
        await f.read({
          query: {
            ...query,
            to: at + 1,
            filters: {
              ...query.filters,
              key: { kind: "session" },
              lane: "api",
              costClass: "calculated",
            },
          },
        }),
      ).metrics.calls,
      4,
    );
    assert.equal(
      complete(
        await f.read({ query: { ...query, filters: { ...query.filters, lane: "subscription" } } }),
      ).metrics.calls,
      0,
    );
  }
});

test("negotiated and original shard plans charge every scoped quarter before filters; insufficient allowance refuses the page", async (t) => {
  const { sql, query } = await fixture(t);
  const input = {
    tenantId: "tenant",
    policyId: "p0",
    query: { ...query, filters: { ...query.filters, status: "denied" } },
  };
  for (const allowance of [undefined, { plan: "report", rows: 0, bytes: 0 }]) {
    const { cut, work } = complete(
      dispatchCompleteUsageShard(sql, { ...input, action: "capture", allowance }),
    );
    assert.equal(work.cellRows, 2);
    assert.equal(work.rows, 1);
    if (allowance) assert.ok(work.probe.rows >= 3);
    const groups = { ...input, action: "groups", cut };
    assert.deepEqual(
      dispatchCompleteUsageShard(sql, { ...groups, allowance: { ...work, cellRows: 1 } }),
      { kind: "unavailable", reason: "capacity" },
    );
    assert.deepEqual(
      complete(dispatchCompleteUsageShard(sql, { ...groups, allowance: work })).rows,
      [],
    );
  }
});

test("compacted minute reports fail explicitly while recent minutes remain available", async (t) => {
  const { f, query, at } = await fixture(t);
  await assert.rejects(
    f.read({ query: { ...query, grain: "minute", to: at + slot } }),
    (e) => e.status === 400 && /compacted history/.test(e.message),
  );
  assert.equal(
    complete(await f.read({ query: { ...query, from: f.now - 3600000, grain: "minute" } })).metrics
      .calls,
    1,
  );
});

test("detail is limited even with a raw backlog, without shortening aggregate history", async (t) => {
  const { f, query } = await fixture(t);
  await f.ingest(0, f.event("waiting", { occurred_at_ms: f.now - day - 1 }));
  await f.ingest(0, f.event("boundary", { occurred_at_ms: f.now - day }));
  const report = complete(await f.read({ intent: "browse", query }));
  assert.equal(report.metrics.calls, 7);
  assert.equal(report.coverage.historicalBucketMs, slot);
  assert.equal(report.coverage.detailFrom, f.now - day);
  const page = complete(await f.continuation({ kind: "events", query, cut: report.cut }));
  assert.deepEqual(
    page.events.map((e) => e.id),
    ["live", "boundary"],
  );
  assert.equal(page.nextCursor, null);
  assert.equal(page.coverage.detailFrom, f.now - day);
  const legacy = await personalUsage(
    f.env,
    [{ tenantId: "tenant", policyId: "p0" }],
    "alice@example.com",
    new URLSearchParams(),
    true,
  );
  assert.equal(legacy.historyComplete, false);
  assert.equal(legacy.detailFrom, f.now - day);
  assert.deepEqual(
    legacy.events.map((e) => e.id),
    ["live", "boundary"],
  );
});

test("folded cache, late raw tail and permanent sums stay disjoint across compaction and cut invalidation", async (t) => {
  const { f, sql, query, advance } = await fixture(t);
  const [shard] = f.shards.values();
  const fold = () => shard.transactionSync(() => maintainUsageReportCells(sql, Date.now()));
  sql.exec("UPDATE usage_report_events SET report_format_version = 1");
  fold();
  advance(slot + 1);
  fold();
  await f.ingest(0, f.event("late", { occurred_at_ms: f.now - day - 1 }));
  const range = { ...query, to: Date.now() };
  const report = complete(await f.read({ intent: "browse", query: range }));
  const { allowance } = f.calls.find((c) => c.body.action === "groups").body;
  assert.equal(allowance.plan, "cells");
  assert.equal(report.metrics.calls, 6);
  assert.equal(report.recordedChargeMicros, 42);
  shard.transactionSync(() => maintainUsageTiers(sql, Date.now()));
  assert.equal(
    (await f.continuation({ kind: "validate", query: range, cut: report.cut })).kind,
    "restart",
  );
  const fresh = complete(await f.read({ query: range }));
  assert.deepEqual(fresh.metrics, report.metrics);
  assert.deepEqual(fresh.groups, report.groups);
});

test("a compacted prefix of the current detail boundary slot does not hide recent minutes", async (t) => {
  const { f, sql, query } = await fixture(t);
  const from = f.now - day;
  await f.ingest(0, f.event("old-prefix", { occurred_at_ms: from - 1 }));
  await f.ingest(0, f.event("recent-suffix", { occurred_at_ms: from + 1 }));
  const [shard] = f.shards.values();
  shard.transactionSync(() => maintainUsageTiers(sql, f.now));
  const minute = { ...query, grain: "minute", from, to: from + 60000 };
  assert.equal(complete(await f.read({ query: minute })).metrics.calls, 1);
  await assert.rejects(f.read({ query: { ...minute, from: from - 1 } }), (e) => e.status === 400);
});

test("historical exports refuse incomplete event lists without blocking aggregate reports", async (t) => {
  const { f, query } = await fixture(t);
  await assert.rejects(
    f.read({ intent: "export", query }),
    (e) => e.status === 400 && /24 hours/.test(e.message),
  );
  assert.ok(complete(await f.read({ query })).metrics.calls > 0);
  assert.equal(
    complete(await f.read({ intent: "export", query: { ...query, from: f.now - 3600000 } })).metrics
      .calls,
    1,
  );
});

for (const intent of ["export", "browse"]) {
  test(`${intent} keeps the two-shard detail boundary through preflight, execution and pagination`, async (t) => {
    let now = Math.floor(Date.now() / slot) * slot - day;
    t.mock.method(Date, "now", () => now);
    const f = await completeFixture(t, 2);
    const shards = [...f.shards.values()];
    for (const { sql } of shards) ensureUsageTiers(sql, now);
    now += day + 1000;
    const boundary = now - day + 50;
    const query = { ...f.query, from: intent === "export" ? boundary : boundary - slot, to: now };
    await f.ingest(0, f.event("earlier", { occurred_at_ms: boundary - 1 }));
    await f.ingest(1, f.event("edge", { occurred_at_ms: boundary }));
    await f.ingest(0, f.event("newer", { occurred_at_ms: boundary + 1000 }));
    observeUsageClock(shards[1].sql, now + 50);
    const report = complete(await f.read({ intent, query }));
    assert.equal(report.metrics.calls, intent === "export" ? 2 : 3);
    assert.equal(report.coverage.detailFrom, intent === "export" ? undefined : boundary);
    const page = async (cursor) => {
      const result = complete(
        await f.continuation({ kind: "events", query, cut: report.cut, pageSize: 1, cursor }),
      );
      assert.deepEqual(result.coverage, report.coverage);
      return result;
    };
    now += 100;
    const first = await page();
    assert.deepEqual(
      first.events.map((e) => e.id),
      ["newer"],
    );
    assert.ok(first.nextCursor);
    f.hook = ({ body }) => {
      if (body.action === "preflight") now += 100;
    };
    const last = await page(first.nextCursor);
    assert.deepEqual(
      last.events.map((e) => e.id),
      ["edge"],
    );
    assert.equal(last.nextCursor, null);
    assert.deepEqual(complete(await f.continuation({ kind: "validate", query, cut: report.cut })), {
      valid: true,
    });
  });
}

test("a partial historical slot discloses missing detail without charging excluded totals", async (t) => {
  const { f, sql, query, at } = await fixture(t);
  sql.exec("UPDATE usage_tier_transition SET activate_ms = ?", f.now + day);
  const partial = { ...query, from: at + 1, to: at + slot };
  const report = complete(await f.read({ intent: "browse", query: partial }));
  assert.equal(report.metrics.calls, 0);
  assert.equal(report.coverage.detailFrom, f.now - day);
  const { work } = complete(
    dispatchCompleteUsageShard(sql, {
      action: "capture",
      tenantId: "tenant",
      policyId: "p0",
      query: partial,
      allowance: { plan: "report", rows: 0, bytes: 0 },
    }),
  );
  assert.equal(work.cellRows ?? 0, 0);
  assert.equal(work.rows, 0);
  assert.equal(work.probe.rows, 1);
  assert.equal(work.detailLimited, true);
  await assert.rejects(f.read({ intent: "export", query: partial }), (e) => e.status === 400);
});

test("cross-shard clipping does not offer a cursor to an invisible lookahead", async (t) => {
  let now = Math.floor(Date.now() / slot) * slot - day;
  t.mock.method(Date, "now", () => now);
  const f = await completeFixture(t, 2),
    shards = [...f.shards.values()];
  now += day + 1000;
  const boundary = now - day + 50,
    query = { ...f.query, from: boundary - slot, to: now };
  await f.ingest(0, f.event("hidden", { occurred_at_ms: boundary - 1 }));
  await f.ingest(0, f.event("visible", { occurred_at_ms: boundary + 1000 }));
  observeUsageClock(shards[1].sql, now + 50);
  const report = complete(await f.read({ intent: "browse", query }));
  const page = complete(
    await f.continuation({ kind: "events", query, cut: report.cut, pageSize: 1 }),
  );
  assert.deepEqual(
    page.events.map((e) => e.id),
    ["visible"],
  );
  assert.equal(page.nextCursor, null);
});

test("a minute query entirely below the cut floor stays outside retention even with an overlapping quarter", async (t) => {
  let now = Math.floor(Date.now() / slot) * slot + 240000;
  t.mock.method(Date, "now", () => now);
  const f = await completeFixture(t, 1),
    [s] = f.shards.values();
  const cutoff = now - 30 * day;
  await f.ingest(0, f.event("old-edge", { occurred_at_ms: cutoff + 1 }));
  s.sql.exec("UPDATE usage_tier_transition SET activate_ms=0");
  await s.ledger.alarm();
  assert.equal(s.sql.exec("SELECT COUNT(*) n FROM usage_quarters")[0].n, 1);
  const result = await f.read({
    query: { ...f.query, from: cutoff, to: cutoff + 360000, grain: "minute" },
  });
  assert.equal(result.kind, "outside_retained_range");
});

test("an unpinned personal read discloses the ledger clock when a boundary row folds in transit", async (t) => {
  const { f, sql, advance } = await fixture(t);
  const from = f.now - day;
  await f.ingest(0, f.event("in-transit", { occurred_at_ms: from }));
  advance(100);
  const [s] = f.shards.values();
  s.transactionSync(() => maintainUsageTiers(sql, Date.now()));
  const params = new URLSearchParams({
    from: new Date(from).toISOString(),
    to: new Date(f.now).toISOString(),
  });
  const page = await personalUsage(
    f.env,
    [{ tenantId: "tenant", policyId: "p0" }],
    "alice@example.com",
    params,
    true,
    f.now,
  );
  assert.equal(page.historyComplete, false);
  assert.equal(page.detailFrom, from + 100);
});

test("a running ledger crossing emergency pressure hides aged detail before the alarm", async (t) => {
  const f = await completeFixture(t, 1),
    [s] = f.shards.values();
  await f.ingest(0, f.event("old", { occurred_at_ms: f.now - 2 * day }));
  s.sql.databaseSize = 10 * 1024 ** 3;
  const page = await personalUsage(
    f.env,
    [{ tenantId: "tenant", policyId: "p0" }],
    "alice@example.com",
    new URLSearchParams(),
    true,
    f.now,
  );
  assert.equal(page.historyComplete, false);
  assert.equal(page.events.length, 0);
});

test("legacy reports translate a quarter-cap refusal into an actionable error", async (t) => {
  const { f, sql } = await fixture(t);
  const exec = sql.exec;
  let measured = false;
  sql.exec = (query, ...args) => {
    if (query.includes("SELECT COUNT(*) AS n FROM (SELECT 1 FROM usage_quarters")) {
      measured = true;
      return [{ n: 1000001 }];
    }
    return exec(query, ...args);
  };
  await assert.rejects(
    personalUsage(
      f.env,
      [{ tenantId: "tenant", policyId: "p0" }],
      "alice@example.com",
      new URLSearchParams(),
    ),
    (e) => e.status === 422,
  );
  assert.ok(measured);
});

test("a pressure transition after preflight restarts export instead of silently losing detail", async (t) => {
  const f = await completeFixture(t, 1),
    [s] = f.shards.values();
  await f.ingest(0, f.event("old", { occurred_at_ms: f.now - 2 * day }));
  const query = { ...f.query, from: f.now - 3 * day, to: f.now };
  const report = complete(await f.read({ intent: "export", query }));
  assert.equal(report.metrics.calls, 1);
  f.hook = ({ body }) => {
    if (body.action === "preflight") s.sql.databaseSize = 10000000000;
  };
  assert.equal(
    (await f.continuation({ kind: "events", query, cut: report.cut, pageSize: 2 })).kind,
    "restart",
  );
});

test("unpinned event limits honor the observed ledger clock after wall clock reversal", async (t) => {
  const { f, advance, sql } = await fixture(t);
  const from = f.now - day - 1000;
  await f.ingest(0, f.event("moved", { occurred_at_ms: from + 500 }));
  const [s] = f.shards.values();
  s.transactionSync(() => maintainUsageTiers(sql, f.now));
  observeUsageClock(sql, f.now);
  advance(-1000);
  const page = await personalUsage(
    f.env,
    [{ tenantId: "tenant", policyId: "p0" }],
    "alice@example.com",
    new URLSearchParams({
      from: new Date(from).toISOString(),
      to: new Date(Date.now()).toISOString(),
    }),
    true,
    Date.now(),
  );
  assert.equal(page.historyComplete, false);
  assert.equal(page.detailFrom, f.now - day);
});

test("minute resolution checks only matching quarters with calls at or after the requested start", async (t) => {
  const { f, sql, query } = await fixture(t);
  const edge = f.now - day;
  await f.ingest(0, f.event("earlier-A", { model: "A", occurred_at_ms: edge - 1000 }));
  await f.ingest(0, f.event("later-B", { model: "B", occurred_at_ms: edge + 1000 }));
  const [shard] = f.shards.values();
  shard.transactionSync(() => maintainUsageTiers(sql, f.now));
  const range = {
    ...query,
    from: edge - 2000,
    to: edge + 2000,
    grain: "minute",
    filters: { model: "B" },
  };
  assert.equal(complete(await f.read({ query: range })).metrics.calls, 1);
  assert.equal(
    complete(await f.read({ query: { ...range, from: edge - 500, filters: {} } })).metrics.calls,
    1,
  );
  await assert.rejects(
    f.read({ query: { ...range, filters: { model: "A" } } }),
    (e) => e.status === 400,
  );
});

test("filtered minute probes count once per capture and once per group page against the shared visit limit", async (t) => {
  const f = await completeFixture(t, 16);
  let visits = 249999,
    probes = 0;
  for (const { sql } of f.shards.values()) {
    const exec = sql.exec;
    sql.exec = (statement, ...args) => {
      if (statement.includes("MAX(matches) AS hit") && statement.includes("FROM usage_quarters")) {
        probes++;
        return [{ n: visits, hit: 0 }];
      }
      return exec(statement, ...args);
    };
  }
  const query = {
    ...f.query,
    from: f.now - day - 60000,
    to: f.now - day,
    grain: "minute",
    filters: { model: "absent" },
  };
  assert.equal(complete(await f.read({ query })).metrics.calls, 0);
  assert.equal(probes, 32);
  visits = 260000;
  const rejected = await f.read({ query });
  assert.equal(rejected.kind, "unavailable");
  assert.equal(rejected.reason, "capacity");
});

test("minute reports ending before the first matching historical call remain available", async (t) => {
  const { f, sql, query } = await fixture(t);
  const at = Math.floor((f.now - 2 * day) / slot) * slot;
  for (const i of [10, 11])
    await f.ingest(0, f.event("after-" + i, { occurred_at_ms: at + i * 60000, model: "late" }));
  const [shard] = f.shards.values();
  shard.transactionSync(() => maintainUsageTiers(sql, f.now));
  const q = {
    ...query,
    grain: "minute",
    filters: { model: "late" },
    from: at + 3 * 60000,
    to: at + 10 * 60000,
  };
  assert.equal(complete(await f.read({ query: q })).metrics.calls, 0);
  await assert.rejects(f.read({ query: { ...q, to: q.to + 1 } }), (e) => e.status === 400);
});

test("common floor excludes old matching quarters before refusing minute resolution", async (t) => {
  const now = Math.floor(Date.now() / slot) * slot;
  t.mock.method(Date, "now", () => now);
  const f = await completeFixture(t, 2),
    [a, b] = f.shards.values();
  const floor = now - 30 * day + slot;
  await f.ingest(0, f.event("excluded", { occurred_at_ms: floor + 10000 }));
  a.sql.exec("UPDATE usage_tier_transition SET activate_ms=0");
  await a.ledger.alarm();
  observeUsageClock(b.sql, now + 60000);
  const query = { ...f.query, from: floor, to: floor + 120000, grain: "minute" };
  assert.equal(complete(await f.read({ query })).metrics.calls, 0);
  assert.equal(
    (await f.read({ query: { ...query, to: floor + 30000 } })).kind,
    "outside_retained_range",
  );
});
