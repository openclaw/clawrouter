import assert from "node:assert/strict";
import test from "node:test";
import { snapshotRequest, syntheticUsage, usageFixture } from "./usage-snapshot-fixture.mjs";
import { reportCounters } from "../usage-report-twin.ts";

const day = 86_400_000,
  now = Date.parse("2026-11-07T12:04:00Z"),
  slot = now - 2 * day - 240_000;
const alice = { kind: "principal", id: " ALICE@example.com " };

test("legacy reads add compacted quarters without reassigning historical owners or exposing expired detail", async (t) => {
  t.mock.method(Date, "now", () => now);
  const f = usageFixture(":memory:", true),
    ledger = f.open();
  t.after(() => f.db.close());
  const read = async (path, body) => {
    const result = await ledger.fetch(
      typeof path === "string"
        ? new Request(
            `https://ledger/${path}`,
            body && { method: "POST", body: JSON.stringify(body) },
          )
        : path,
    );
    assert.equal(result.status, 200);
    return result.json();
  };
  const event = {
    ...syntheticUsage(1, now),
    credential_id: "key",
    principal_id: "bob@example.com",
  };
  f.insert(event);
  f.insert({ ...event, id: "backlog", occurred_at_ms: slot + 6000 });
  const quarter = {
    ...Object.fromEntries(reportCounters.map(([name]) => [name, 0])),
    tenant_id: "tenant",
    policy_id: "policy",
    slot_ms: slot,
    last_ms: slot + 1000,
    principal_key: "alice@example.com",
    principal_nontext: 0,
    key_id: "key",
    ledger_key: "key",
    model: event.model,
    provider: event.provider,
    status: "success",
    lane: "api",
    cost_class: "priced",
    grant_key: Buffer.alloc(0),
    grant_lane: Buffer.alloc(0),
    request_count: 2,
    success_count: 1,
    error_count: 1,
    total_tokens: 10,
    actual_cost_micros: 3,
    unpriced_request_count: 1,
    input_tokens: 7,
    output_tokens: 3,
    cachedInputTokens: 4,
    cacheWriteInputTokens: 1,
  };
  const insert = f.db.prepare(
    `INSERT INTO usage_quarters (${Object.keys(quarter).join(",")}) VALUES (${Object.keys(quarter).map(() => "?")})`,
  );
  for (const override of [
    {},
    { last_ms: slot + 2000, status: "denied" },
    { principal_key: Buffer.alloc(0) },
    { principal_key: Buffer.alloc(0), principal_nontext: 1 },
    { policy_id: "other" },
  ])
    insert.run(...Object.values({ ...quarter, ...override }));
  const snapshot = await read(snapshotRequest(alice));
  assert.equal(snapshot.summary.requestCount, 10);
  assert.deepEqual(snapshot.personal.summary, {
    requestCount: 4,
    successCount: 2,
    errorCount: 2,
    totalTokens: 20,
    actualCostMicros: 6,
    unpricedRequestCount: 2,
    inputTokens: 14,
    outputTokens: 6,
  });
  assert.equal(snapshot.personal.providers[0].requestCount, 4);
  assert.equal(snapshot.personal.daily[0].requestCount, 4);
  assert.equal(
    (await read(snapshotRequest({ kind: "credential", id: "key" }))).personal.summary.requestCount,
    2,
  );
  const admin = await read(snapshotRequest({ kind: "admin" }));
  assert.deepEqual(
    admin.events.map((row) => row.id),
    [event.id],
  );
  assert.equal(
    admin.principals.find((row) => row.principalId === "alice@example.com").summary.requestCount,
    4,
  );
  assert.deepEqual(await read("daily-usage", { policyId: "policy", scope: alice, now }), [
    { dayStartMs: Math.floor(slot / day) * day, calls: 4, successes: 2, reportedTokens: 20 },
  ]);
  const activity = await read("credential-activity", {
    policyId: "policy",
    principal: alice.id,
    credentialIds: ["key", "unused"],
    now,
  });
  assert.deepEqual(activity.activity, [
    { credentialId: "key", calls: 4, tokens: 20, lastActiveAt: slot + 2000 },
    { credentialId: "unused", calls: 0, tokens: 0, lastActiveAt: null },
  ]);
  const grants = await read("grant-usage?policy_id=policy&days=7");
  assert.deepEqual(grants.grants, [
    {
      provider: event.provider,
      grantKey: null,
      grantLane: null,
      requests: 10,
      inputTokens: 30,
      outputTokens: 14,
      cacheReadTokens: 16,
      cacheWriteTokens: 4,
      costMicros: 14,
    },
  ]);
  assert.equal((await read("grant-usage?policy_id=policy&days=2")).grants[0].requests, 1);
});

test("compacting and reopening preserves legacy aggregates and key activity while retiring detail", async (t) => {
  let clock = now - day;
  t.mock.method(Date, "now", () => clock);
  const f = usageFixture(":memory:", true);
  t.after(() => f.db.close());
  let ledger = f.open();
  clock = now;
  for (const [i, principal_id] of [alice.id, null, 42, "bob@example.com", alice.id].entries()) {
    f.insert({
      ...syntheticUsage(i + 1, now),
      occurred_at_ms: i === 4 ? now - 1000 : slot + i,
      principal_id,
      credential_id: "key",
      cached_input_tokens: 1,
      cache_write_input_tokens: 0,
    });
  }
  const report = async () => {
    const post = async (path, body) =>
      (
        await ledger.fetch(
          new Request(`https://ledger/${path}`, {
            method: "POST",
            body: JSON.stringify({ policyId: "policy", now, ...body }),
          }),
        )
      ).json();
    const results = [];
    for (const scope of [
      { kind: "admin" },
      alice,
      { kind: "credential", id: "key" },
      { kind: "principal", id: "invalid" },
    ]) {
      const { events, ...totals } = await (await ledger.fetch(snapshotRequest(scope))).json();
      results.push(totals);
      if (scope.kind === "admin" || scope === alice)
        results.push(await post("daily-usage", { scope }));
    }
    results.push(
      await post("credential-activity", { principal: alice.id, credentialIds: ["key"] }),
    );
    results.push(
      await (
        await ledger.fetch(new Request("https://ledger/grant-usage?policy_id=policy&days=7"))
      ).json(),
    );
    return results;
  };
  const before = await report();
  await ledger.alarm();
  assert.equal(f.db.prepare("SELECT SUM(request_count) AS n FROM usage_quarters").get().n, 4);
  ledger = f.open();
  assert.deepEqual(await report(), before);
  assert.equal(
    (await (await ledger.fetch(snapshotRequest({ kind: "admin" }))).json()).events.length,
    1,
  );
});
