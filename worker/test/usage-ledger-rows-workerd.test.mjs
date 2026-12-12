import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { startWorkerdFixture } from "../../test/helpers/workerd.mjs";

const now = Date.parse("2030-01-30T12:00:00Z");
const day = 86_400_000;
const policies = ["busy", "other-a", "other-b"];
const owner = "alice@example.com";
const cookie = "a".repeat(64);
const eventCount = 165_000;
const profile = process.env.CLAWROUTER_LEDGER_PROFILE === "1";
const readLimits = {
  "daily summary": 12_000,
  admin: 175_000, principal: 65_000, credential: 65_000, "session usage": 75_000,
  "session report": 125_000, "session events": 5_000, alarm: 1_000, ingest: 100, activity: 500,
};
const baselineSnapshotHashes = {
  admin: "9b5e3e09f91cb0306d4fb32d9ca93727c3725c20cb488ef82c491e4c726f12dc",
  principal: "25a60d1b40208bdb7089edbe3bf929979c79ab3a9d73dd1c60e6b9c3baee51da",
  credential: "e661181eeec4a0061c8a8fcb68af200d1c1093b9338ec57e9046876cb97ef325",
  "session usage": "da8fa43011b1af613acff4f16512d52936707bff9f7533dc9807890376fb60d1",
};

const router = `
export * from "./worker/index.ts";
import handler from "./worker/index.ts";
import { UsageLedgerObject as Ledger } from "./worker/ledgers.ts";
import { authorityCall } from "./worker/authority.ts";
import { usageStub } from "./worker/usage-ledger-client.ts";
import { normalizeEmail, sha256Hex } from "./worker/utils.ts";
import { insertUsageReportEvent, withUsageReportPair } from "./worker/usage-report-store.ts";
import { maintainUsageVisibility } from "./worker/usage-report-visibility.ts";

const now = ${now}, day = ${day}, policies = ${JSON.stringify(policies)}, owner = ${JSON.stringify(owner)};
let clock = now;
Date.now = () => clock;
function event(index, count, policyId) {
  const principal = [owner, owner, owner, "bob@example.com", "carol@example.com", null, null, null][index % 8];
  const status = index % 11 === 0 ? "server_error" : "success";
  return { type: "clawrouter.usage.v1", id: "event-" + index, tenant_id: "fixture", policy_id: policyId, key_id: policyId,
    occurred_at_ms: now - 29 * day + Math.floor(index * 29 * day / count), principal_id: principal,
    credential_id: "credential-" + (principal ? Math.floor(index / 8) % 6 : 6 + Math.floor(index / 8) % 588),
    provider: ["openai", "anthropic", "vertex"][index % 3], model: "model-" + index % 5,
    status, status_code: status === "success" ? 200 : 500, input_tokens: index % 100, output_tokens: 20,
    total_tokens: index % 100 + 20, actual_cost_micros: index % 10, cost_basis: index % 11 ? "manifest_pricing" : "unpriced_usage",
    grant_lane: "api_key", capability: "llm.responses", request_format: "openai.responses", fixture_padding: "x".repeat(1_450) };
}

export class UsageLedgerObject extends Ledger {
  constructor(state) { super(state); this.storage = state.storage; }

  async fetch(request) {
    const path = new URL(request.url).pathname, sql = this.storage.sql;
    if (path === "/fixture/seed") {
      const { start, end, count, policyId } = await request.json();
      this.storage.transactionSync(() => withUsageReportPair(sql, () => {
        for (let index = start; index < end; index++) {
          const value = event(index, count, policyId);
          sql.exec("INSERT INTO usage_events (id, occurred_at_ms, tenant_id, policy_id, provider, status, status_code, input_tokens, output_tokens, total_tokens, actual_cost_micros, event_json, principal_id, principal_key, credential_id, cost_basis) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            value.id, value.occurred_at_ms, value.tenant_id, value.policy_id, value.provider, value.status, value.status_code, value.input_tokens, value.output_tokens,
            value.total_tokens, value.actual_cost_micros, JSON.stringify(value), value.principal_id, value.principal_id && normalizeEmail(value.principal_id), value.credential_id, value.cost_basis);
          if (!insertUsageReportEvent(sql, value)) throw Error("fixture projection failed");
        }
        const seedClock = now - Math.ceil((count - end) / 1000) * 16 * 60_000;
        maintainUsageVisibility(sql, seedClock);
      }));
      return Response.json({ seeded: end });
    }
    if (path === "/fixture/fold") {
      const { steps } = await request.json();
      clock = now;
      await super.alarm();
      clock += 15 * 60_000 + 1;
      try { for (let step = 0; step < steps; step++) await super.alarm(); }
      finally { clock = now; }
      return Response.json({ databaseSize: sql.databaseSize, rollups: [...sql.exec("SELECT COUNT(*) AS n FROM usage_rollups")][0].n,
        folded: [...sql.exec("SELECT folded_rowid FROM usage_report_cell_state")][0].folded_rowid,
        projected: [...sql.exec("SELECT COUNT(*) AS n FROM usage_report_events")][0].n });
    }
    if (path === "/fixture/collect") {
      const statements = this.statements ?? [];
      this.statements = [];
      return Response.json(statements);
    }
    const statements = this.statements ??= [];
    const describe = ${profile};
    this.sql = {
      get databaseSize() { return sql.databaseSize; },
      exec(query, ...bindings) {
        const cursor = sql.exec(query, ...bindings);
        const entry = { query, bindings, rowsRead: cursor.rowsRead, rowsWritten: cursor.rowsWritten };
        statements.push(entry);
        const capture = () => { entry.rowsRead = cursor.rowsRead; entry.rowsWritten = cursor.rowsWritten; };
        return { *[Symbol.iterator]() { try { yield* cursor; } finally { capture(); } } };
      },
    };
    let response;
    try {
      if (path === "/fixture/alarm") { await super.alarm(); response = Response.json({ ok: true }); }
      else response = await super.fetch(request);
    } finally { this.sql = sql; }
    if (describe) for (const entry of statements) if ((entry.rowsRead >= 1000 || /WITH RECURSIVE owners|SELECT tenant_id, policy_id, slot_ms/.test(entry.query)) && !entry.plan)
      entry.plan = [...sql.exec("EXPLAIN QUERY PLAN " + entry.query, ...entry.bindings)].map(row => row.detail);
    return response;
  }
}

export default { async fetch(request, env, context) {
  const url = new URL(request.url);
  env = { ...env, CLAWROUTER_LOCAL_AUTH: "enabled" };
  if (url.pathname === "/fixture/session") {
    const user = { email: owner, record: { role: "user", enabled: true, tenantId: "fixture", groups: [] } };
    await authorityCall(env, "/users/put", user);
    for (const policyId of policies) await authorityCall(env, "/policies/put", { policyId, policy: { enabled: true, generation: "g1", providers: ["openai"], tenantId: "fixture" } });
    await authorityCall(env, "/users/put-bindings", { user, policyIds: policies, seed: { principal: { principalType: "user", principalId: owner }, bindings: [] } });
    await env.POLICY_KV.put("local/sessions/" + await sha256Hex(${JSON.stringify(cookie)}), JSON.stringify({ email: owner, role: "user", createdAt: new Date(now).toISOString(), expiresAtMs: now + day }));
    return Response.json({ ok: true });
  }
  if (url.pathname.startsWith("/fixture/") || url.pathname === "/snapshot" || url.pathname === "/ingest" || url.pathname === "/credential-activity")
    return usageStub(env, "fixture", url.searchParams.get("policy_id") ?? policies[0]).fetch(request);
  return handler.fetch(request, env, context);
} };
`;

function workerdCpuSampler() {
  if (!profile || process.platform !== "darwin") return () => null;
  const processes = execFileSync("ps", ["-ax", "-o", "pid=,ppid=,comm="], { encoding: "utf8" });
  const pid = processes.split("\n").map(line => line.trim().split(/\s+/, 3))
    .find(([, parent, command]) => Number(parent) === process.pid && command?.endsWith("/workerd"))?.[0];
  if (!pid) return () => null;
  return () => execFileSync("ps", ["-p", pid, "-o", "time="], { encoding: "utf8" }).trim().split(":")
    .reduce((seconds, part) => seconds * 60 + Number(part), 0) * 1000;
}

test("retained usage reads on a 165k-event SQLite shard", { timeout: 240_000 }, async t => {
  const scratch = join(process.cwd(), ".openclaw/tmp");
  await mkdir(scratch, { recursive: true });
  const temporary = await mkdtemp(join(scratch, "usage-ledger-rows-"));
  let worker;
  t.after(async () => { await worker?.dispose(); await rm(temporary, { recursive: true, force: true }); });
  worker = await startWorkerdFixture(temporary, router, "export default { fetch() { throw Error('unexpected upstream'); } };", { preventEviction: true });
  const fetch = (path, body) => worker.dispatchFetch("https://router.example" + path, {
    headers: { cookie: "clawrouter_session=" + cookie },
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
  });
  const read = async (path, body) => {
    const response = await fetch(path, body);
    const text = await response.text();
    assert.equal(response.status, 200, text);
    return JSON.parse(text);
  };
  await read("/fixture/session");
  for (const policyId of policies) {
    const count = policyId === "busy" ? eventCount : 2_000;
    for (let start = 0; start < count; start += 1000) await read("/fixture/seed?policy_id=" + policyId, { start, end: Math.min(start + 1000, count), count, policyId });
    const state = await read("/fixture/fold?policy_id=" + policyId, { steps: Math.ceil(count / 2000) });
    assert.equal(state.folded, count);
    assert.equal(state.projected, count);
    if (profile) t.diagnostic(JSON.stringify({ policyId, ...state }));
  }
  const sampleCpu = workerdCpuSampler();
  const measure = async (name, path, body) => {
    const cpuStart = sampleCpu(), started = performance.now();
    const response = await fetch(path, body), text = await response.text();
    const wallMs = Math.round(performance.now() - started), cpuEnd = sampleCpu();
    const stats = (await Promise.all(policies.map(policyId => read("/fixture/collect?policy_id=" + policyId)))).flat();
    const rowsRead = stats.reduce((total, statement) => total + statement.rowsRead, 0);
    const rowsWritten = stats.reduce((total, statement) => total + statement.rowsWritten, 0);
    const sha256 = createHash("sha256").update(text).digest("hex");
    if (profile) t.diagnostic(JSON.stringify({ name, status: response.status, wallMs, cpuMs: cpuStart === null ? null : Math.round(cpuEnd - cpuStart),
      rowsRead, rowsWritten, sha256,
      top: stats.sort((left, right) => right.rowsRead - left.rowsRead).slice(0, 8).map(({ bindings, ...statement }) => statement),
      seeks: stats.filter(statement => /WITH RECURSIVE owners|SELECT tenant_id, policy_id, slot_ms/.test(statement.query)).map(({ bindings, ...statement }) => statement) }));
    assert.equal(response.status, 200, text);
    assert.ok(rowsRead <= readLimits[name], `${name} read ${rowsRead} rows, limit ${readLimits[name]}`);
    if (baselineSnapshotHashes[name]) assert.equal(sha256, baselineSnapshotHashes[name], `${name} snapshot bytes changed`);
    return JSON.parse(text);
  };
  const snapshot = (scope, id = "") => "/snapshot?policy_id=busy&events=" + scope + "&event_owner=" + encodeURIComponent(id);
  assert.equal((await measure("admin", snapshot("admin"))).summary.requestCount, eventCount);
  assert.ok((await measure("principal", snapshot("principal", owner))).personal.summary.requestCount > 0);
  assert.ok((await measure("credential", snapshot("credential", "credential-6"))).personal.summary.requestCount > 0);
  assert.equal((await measure("session usage", "/v1/session/usage")).usage.summary.requestCount, eventCount + 4000);
  for (const days of [7, 30]) {
    const from = now - (days - 0.5) * day;
    let calls = 0, tokens = 0;
    for (const count of [eventCount, 2000, 2000]) for (let i = 0; i < count; i++) {
      if (i % 8 >= 3 || now - 29 * day + Math.floor(i * 29 * day / count) < from) continue;
      calls++; tokens += i % 100 + 20;
    }
    assert.deepEqual(await measure("daily summary", "/v1/session/usage?personal_days=" + days), { from, to: now, calls, tokens });
  }
  const report = await measure("session report", "/v1/session/usage/report?intent=browse&days=7&timezone=UTC");
  assert.equal(report.kind, "complete", JSON.stringify(report));
  const { query, cut } = report.value;
  const params = new URLSearchParams({ from: new Date(query.from).toISOString(), to: new Date(query.to).toISOString(), timezone: query.timezone, cut, limit: "100" });
  assert.equal((await measure("session events", "/v1/session/usage/events?" + params)).value.events.length, 100);
  await measure("alarm", "/fixture/alarm");
  // Thousands of newer former-owner events on each key; only one has an older current-owner call.
  const principal = "reassigned@example.com";
  assert.equal((await measure("ingest", "/ingest", { id: "older", occurred_at_ms: now - 3 * day, tenant_id: "fixture", policy_id: "busy",
    principal_id: principal, credential_id: "credential-0", provider: "openai", status: "success", total_tokens: 17, actual_cost_micros: 1 })).outcome, "stored");
  const { activity } = await measure("activity", "/credential-activity", { policyId: "busy", principal, credentialIds: ["credential-0", "credential-1"], now });
  assert.deepEqual(activity.sort((a, b) => a.credentialId.localeCompare(b.credentialId)), [
    { credentialId: "credential-0", calls: 1, tokens: 17, lastActiveAt: null },
    { credentialId: "credential-1", calls: 0, tokens: 0, lastActiveAt: null },
  ]);
  assert.equal((await measure("ingest", "/ingest", { id: "new", occurred_at_ms: now, tenant_id: "fixture", policy_id: "busy", provider: "openai", status: "success", actual_cost_micros: 1 })).outcome, "stored");
});
