import assert from "node:assert/strict";
import test from "node:test";
import { completeFixture, complete } from "./usage-complete-fixture.mjs";
import { personalUsage } from "../usage-report.ts";
import { dispatchCompleteUsageShard, withUsageReportPair } from "../usage-report-store.ts";
import { maintainUsageReportCells } from "../usage-report-cells.ts";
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
