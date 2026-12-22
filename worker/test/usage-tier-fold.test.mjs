import assert from "node:assert/strict";
import test from "node:test";
import { completeFixture, complete } from "./usage-complete-fixture.mjs";
import { reportCellSlotMs as slot } from "../usage-report-protocol.ts";
import { reportDayMs as day, reportCutTtlMs } from "../usage-report-range.ts";
import { usableCells, withUsageCellTransfer } from "../usage-report-cells.ts";

async function foldedShard(t) {
  const start = Math.floor(Date.now() / slot) * slot;
  let now = start;
  t.mock.method(Date, "now", () => now);
  const f = await completeFixture(t, 1);
  const [shard] = f.shards.values();
  const { sql, ledger } = shard;
  const ingest = (id, offset, tokens, model = null) =>
    f.ingest(
      0,
      f.event(id, {
        occurred_at_ms: start + offset,
        input_tokens: tokens,
        model,
        credential_id: null,
      }),
    );
  await ingest("whole", -slot, 1, "gone");
  await ingest("prefix", 1, 2);
  await ingest("boundary", 2, 4);
  await ingest("suffix", 3, 8);
  await ledger.alarm();
  now += reportCutTtlMs + 1;
  await ledger.alarm();
  assert.equal(usableCells(sql)?.folded, 4);
  await ingest("late", 0, 16);
  await ingest("tail", 4, 32);
  now = start + day + 2;
  const query = { ...f.query, from: start - slot, to: now };
  sql.exec("UPDATE usage_report_events SET report_format_version = 1");
  const report = async () => {
    const result = complete(await f.read({ query }));
    assert.equal(f.calls.findLast((c) => c.body.action === "groups").body.allowance.plan, "cells");
    return result;
  };
  return { sql, ledger, report, shard };
}

test("alarm transfers only deleted folded contributions across a mixed detail slot", async (t) => {
  const { sql, ledger, report } = await foldedShard(t);
  const before = await report();
  await ledger.alarm();
  assert.equal(usableCells(sql)?.folded, 4);
  assert.deepEqual(
    sql.exec("SELECT id FROM usage_events ORDER BY rowid").map((r) => r.id),
    ["boundary", "suffix", "tail"],
  );
  const [cell, ...extra] = sql.exec("SELECT * FROM usage_report_cells");
  assert.equal(extra.length, 0);
  assert.equal(cell.calls, 2);
  assert.equal(cell.inputTokens, 12);
  assert.equal(sql.exec("SELECT SUM(inputTokens) AS tokens FROM usage_quarters")[0].tokens, 19);
  const after = await report();
  assert.equal(after.metrics.calls, 6);
  assert.deepEqual(after.metrics, before.metrics);
  assert.deepEqual(after.groups, before.groups);
  sql.exec("DELETE FROM usage_events WHERE id = 'boundary'");
  assert.equal(usableCells(sql), null);
});

test("failed transfer rolls back the original fold, growth meter and historical delete trigger", async (t) => {
  const { sql, shard } = await foldedShard(t);
  const snapshot = () => [
    ...sql.exec("SELECT * FROM usage_report_cells"),
    ...sql.exec("SELECT * FROM usage_report_cell_growth"),
    ...sql.exec("SELECT * FROM usage_report_cell_state"),
    ...sql.exec("SELECT sql FROM sqlite_master WHERE name = 'usage_report_cells_delete_v1'"),
  ];
  const before = snapshot();
  const remove = () =>
    withUsageCellTransfer(sql, Date.now() - day, () => {
      sql.exec("DELETE FROM usage_events WHERE id IN ('whole', 'prefix', 'late')");
    });
  assert.throws(
    () =>
      shard.transactionSync(() => {
        remove();
        assert.equal(sql.exec("SELECT SUM(calls) AS n FROM usage_report_cells")[0].n, 2);
        throw new Error("synthetic quarter failure");
      }),
    /synthetic quarter failure/,
  );
  assert.deepEqual(snapshot(), before);
  assert.equal(sql.exec("SELECT COUNT(*) AS n FROM usage_events")[0].n, 6);
  assert.throws(
    () =>
      shard.transactionSync(() =>
        withUsageCellTransfer(sql, Date.now() - day, () => {
          sql.exec("DELETE FROM usage_events WHERE id = 'boundary'");
        }),
      ),
    /outside detail cutoff/,
  );
  assert.deepEqual(snapshot(), before);
  shard.transactionSync(remove);
  assert.equal(usableCells(sql)?.folded, 4);
  assert.equal(sql.exec("SELECT inputTokens FROM usage_report_cells")[0].inputTokens, 12);
  assert.deepEqual(snapshot().at(-1), before.at(-1));
});

test("successive alarm batches transfer part of a single folded key without refolding its survivors", async (t) => {
  const start = Math.floor(Date.now() / slot) * slot;
  let now = start;
  t.mock.method(Date, "now", () => now);
  const f = await completeFixture(t, 1);
  const [{ sql, ledger }] = f.shards.values();
  for (let i = 0; i < 258; i++) {
    await f.ingest(0, f.event(`batch-${i}`, { occurred_at_ms: start + i, input_tokens: i + 1 }));
  }
  await ledger.alarm();
  now += reportCutTtlMs + 1;
  await ledger.alarm();
  assert.equal(usableCells(sql)?.folded, 258);
  now = start + day + 257;
  for (const remaining of [2, 1]) {
    await ledger.alarm();
    assert.equal(usableCells(sql)?.folded, 258);
    const [cell] = sql.exec("SELECT calls, inputTokens FROM usage_report_cells");
    assert.equal(cell.calls, remaining);
    assert.equal(cell.inputTokens, remaining === 2 ? 257 + 258 : 258);
    assert.equal(sql.exec("SELECT SUM(calls) AS n FROM usage_quarters")[0].n, 258 - remaining);
  }
});
