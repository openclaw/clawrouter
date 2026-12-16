import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";


const { budgetPrincipal } = await import("../budget-scope.ts");
const { authenticateProxyKey } = await import("../proxy-auth.ts");
const { sessionCredentialsRequest } = await import("../session-credentials.ts");

import { credential, digest, fixture, policy, session, sha256 } from "./credential-fixture.mjs";

test("session issuance forces ownership and authenticates with the session principal budget scope", async t => {
  const env = await fixture(t);
  const response = await put(env, "self_key", { policyId: "maintainer_access", secretSha256: digest, principalId: "victim@example.com", enabled: false });
  assert.equal(response.status, 200);
  assert.equal(env.credentials.get("self_key").principalId, session.email);
  assert.equal(env.credentials.get("self_key").enabled, true);
  assert.equal(env.credentials.get("self_key").policyGeneration, policy.generation);

  const keyMaterial = "12345678";
  env.credentials.set("self_key", { ...env.credentials.get("self_key"), secretSha256: await sha256(keyMaterial) });
  const auth = await authenticateProxyKey(new Headers({ authorization: `Bearer clawrouter-live-self_key-${keyMaterial}` }), env);
  assert.ok(!(auth instanceof Response));
  assert.equal(auth.principalId, session.email);
  assert.equal(budgetPrincipal(auth), session.email);
});

test("session issuance rejects foreign credential ids", async t => {
  const env = await fixture(t, [["self_key", credential("elsewhere@example.com")]]);
  const response = await put(env, "self_key", { policyId: "maintainer_access", secretSha256: digest });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "credential_owned_elsewhere");
  assert.equal(env.credentials.get("self_key").principalId, "elsewhere@example.com");
});

test("session issuance rejects policies outside the effective session bindings", async t => {
  const env = await fixture(t);
  const response = await put(env, "self_key", { policyId: "other_policy", secretSha256: digest });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "credential_policy_not_held");
});

test("session issuance caps enabled principal credentials while allowing rotation", async t => {
  const entries = Array.from({ length: 24 }, (_, index) => [`key_${index}`, credential(session.email)]);
  const env = await fixture(t, entries);
assert.equal((await put(env, "key_25", { policyId: "maintainer_access", secretSha256: digest })).status, 200);
  const blocked = await put(env, "key_new", { policyId: "maintainer_access", secretSha256: digest });
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).error.code, "credential_limit_reached");

  const rotated = await put(env, "key_0", { policyId: "maintainer_access", secretSha256: "cd".repeat(32) });
  assert.equal(rotated.status, 200);
  assert.equal(env.credentials.get("key_0").secretSha256, "cd".repeat(32));
});

test("session issuance bounds retained revoked records without reducing the enabled limit", async t => {
  const entries = [
    ["live_key", credential(session.email)],
    ...Array.from({ length: 99 }, (_, index) => [`old_${String(index).padStart(3, "0")}`, { ...credential(session.email), enabled: false }]),
  ];
  const env = await fixture(t, entries);
  const response = await put(env, "key_new", { policyId: "maintainer_access", secretSha256: digest });
  assert.equal(response.status, 200);
  assert.equal(env.credentials.size, 100);
  assert.equal(env.credentials.has("old_000"), false);
  assert.equal(env.credentials.has("key_new"), true);
});

test("session revocation applies only to owned credentials", async t => {
  const env = await fixture(t, [
    ["own_key", credential(session.email)],
    ["other_key", credential("elsewhere@example.com")],
  ]);
  const own = await sessionCredentialsRequest(new Request("https://clawrouter.example/v1/session/credentials/own_key/revoke", { method: "POST" }), env, "/v1/session/credentials/own_key/revoke", session);
  assert.equal(own.status, 200);
  assert.equal(env.credentials.get("own_key").enabled, false);

  const foreign = await sessionCredentialsRequest(new Request("https://clawrouter.example/v1/session/credentials/other_key/revoke", { method: "POST" }), env, "/v1/session/credentials/other_key/revoke", session);
  assert.equal(foreign.status, 403);
  assert.equal((await foreign.json()).error.code, "credential_owned_elsewhere");
  assert.equal(env.credentials.get("other_key").enabled, true);
});

test("session credential list returns only the caller's public credential shape", async t => {
  const env = await fixture(t, [
    ["own_key", credential(session.email)],
    ["other_key", credential("elsewhere@example.com")],
  ]);
  const response = await sessionCredentialsRequest(new Request("https://clawrouter.example/v1/session/credentials"), env, "/v1/session/credentials", session);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { credentials: [{ credentialId: "own_key", name: null, policyId: "maintainer_access", enabled: true, active: true, expiresAt: null, expired: false, serviceTiers: null }] });
});

test("session credential activity uses the canonical policy after a binding is removed", async t => {
  const env = await fixture(t, [["own_key", credential(session.email)]], { held: false });
  const response = await sessionCredentialsRequest(new Request("https://clawrouter.example/v1/session/credentials"), env, "/v1/session/credentials", session);
  assert.deepEqual(await response.json(), { credentials: [{ credentialId: "own_key", name: null, policyId: "maintainer_access", enabled: true, active: true, expiresAt: null, expired: false, serviceTiers: null }] });
});

test("the revoke subresource rejects PUT without rotating the credential", async t => {
  const original = credential(session.email), env = await fixture(t, [["own_key", original]]);
  const response = await sessionCredentialsRequest(new Request("https://clawrouter.example/v1/session/credentials/own_key/revoke", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ policyId: "maintainer_access", secretSha256: "cd".repeat(32) }) }), env, "/v1/session/credentials/own_key/revoke", session);
  assert.equal(response.status, 405);
  assert.deepEqual(env.credentials.get("own_key"), original);
});

function put(env, id, body) {
  return sessionCredentialsRequest(new Request(`https://clawrouter.example/v1/session/credentials/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), env, `/v1/session/credentials/${id}`, session);
}

test("opt-in activity batches active own keys, separates retained timestamps from UTC totals, and omits unavailable data", async t => {
  const { usageFixture, syntheticUsage } = await import("./usage-snapshot-fixture.mjs");
  const now = Date.parse("2026-11-05T12:34:56Z"), from = Date.parse("2026-10-30T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const env = await fixture(t, [
    ["live", credential()], ["old", credential()], ["idle", credential()],
    ["revoked", { ...credential(), enabled: false }], ["foreign", credential("other@example.com")],
  ]);
  const f = usageFixture(":memory:", true), ledger = f.open();
  t.after(() => f.db.close());
  for (const [i, [key, at, owner = " OWNER@Example.com ", policyId = "maintainer_access"]] of [
    ["live", from - 1], ["live", from], ["live", now - 10], ["live", now, "other@example.com"],
    ["live", now, null], ["live", now, session.email, "other_policy"], ["old", from - 1], ["idle", now - 31 * 86400000],
    // Same owner and key, but activity before reassignment belongs to the previous policy.
    ["idle", now - 5, session.email, "previous_policy"],
  ].entries()) f.insert({ ...syntheticUsage(i, now), credential_id: key, principal_id: owner, policy_id: policyId, occurred_at_ms: at, total_tokens: 10 });
  // Older writers could store a raw principal without a normalized projection.
  f.db.exec("UPDATE usage_events SET principal_key = NULL WHERE id = 'event-2'");
  const requests = [];
  env.USAGE_LEDGER = { idFromName: name => name, get: shard => ({ fetch(url, init) {
    requests.push([shard, JSON.parse(init.body).credentialIds.sort()]);
    return ledger.fetch(new Request(url, init));
  } }) };
  const list = async (query = "?activity=1") => {
    const path = "/v1/session/credentials";
    const response = await sessionCredentialsRequest(new Request(`https://clawrouter.example${path}${query}`), env, path, session);
    assert.equal(response.status, 200);
    return (await response.json()).credentials;
  };
  const plain = await list("");
  assert.equal(requests.length, 0);
  const keys = await list();
  assert.deepEqual(requests, [["policy:default:maintainer_access", ["idle", "live", "old"]]]);
  assert.deepEqual(keys.map(({ activity, ...key }) => key), plain);
  assert.deepEqual(Object.fromEntries(keys.map(key => [key.credentialId, key.activity])), {
    live: { calls: 2, tokens: 20, lastActiveAt: now - 10, from }, old: { calls: 0, tokens: 0, lastActiveAt: from - 1, from },
    idle: { calls: 0, tokens: 0, lastActiveAt: null, from }, revoked: undefined,
  });
  f.db.exec("UPDATE usage_rollup_migration SET complete = 0");
  assert.deepEqual(await list(), plain);
  env.USAGE_LEDGER = undefined;
  assert.deepEqual(await list(), plain);
});

test("activity preserves the legacy blank tenant shard address", async t => {
  const env = await fixture(t, [["live", credential()]]);
  await env.call("/policies/put", { policyId: "maintainer_access", policy: { ...policy, tenantId: "" } });
  const shards = [], activity = { from: 1, calls: 2, tokens: 10, lastActiveAt: 42 };
  env.USAGE_LEDGER = { idFromName: name => name, get: shard => ({ async fetch() {
    shards.push(shard);
    return Response.json({ from: activity.from, activity: [{ credentialId: "live", ...activity }] });
  } }) };
  const path = "/v1/session/credentials";
  const response = await sessionCredentialsRequest(new Request(`https://clawrouter.example${path}?activity=1`), env, path, session);
  assert.deepEqual(shards, ["policy::maintainer_access"]);
  assert.deepEqual((await response.json()).credentials[0].activity, activity);
});

test("only an explicitly retryable activity reset gets a fresh stub inside the same deadline", async t => {
  const env = await fixture(t, [["live", credential()]]), path = "/v1/session/credentials";
  for (const [flags, message, expected] of [[{retryable:true},"reset",2],[{},"reset",1],[{retryable:true,overloaded:true},"busy",1],[{retryable:true},"SQLITE_FULL",1]]) {
    let stubs = 0, reads = 0, signal;
    env.USAGE_LEDGER = { idFromName: name => name, get() {
      const n = ++stubs;
      return { async fetch(url, init) {
        reads++; signal ??= init.signal; assert.equal(init.signal,signal);
        if (n === 1) throw Object.assign(Error(message),{durableObjectReset:true,...flags});
        return Response.json({from:1,activity:[{credentialId:"live",calls:1,tokens:3,lastActiveAt:42}]});
      } };
    } };
    const response = await sessionCredentialsRequest(new Request(`https://clawrouter.example${path}?activity=1`), env, path, session);
    assert.equal((await response.json()).credentials[0].activity?.calls, expected === 2 ? 1 : undefined);
    assert.equal(reads,expected); assert.equal(stubs,expected);
  }
});

test("stalled activity fetch and body reads abort without hiding keys or healthy policy activity", { timeout: 3000 }, async t => {
  const env = await fixture(t, [["live", credential()]]);
  for (const policyId of ["slow_fetch", "slow_body"]) {
    await env.call("/policies/put", { policyId, policy });
    env.credentials.set(policyId, { ...credential(), policyId });
  }
  const signals = new Map();
  const stall = () => new Promise(() => {});
  env.USAGE_LEDGER = { idFromName: name => name, get: () => ({ async fetch(url, init) {
    const { policyId } = JSON.parse(init.body);
    signals.set(policyId, init.signal);
    if (policyId === "slow_fetch") return stall();
    if (policyId === "slow_body") return { ok: true, json: stall };
    return Response.json({ from: 1, activity: [{ credentialId: "live", calls: 2, tokens: 10, lastActiveAt: 42 }] });
  } }) };
  const path = "/v1/session/credentials";
  const response = await sessionCredentialsRequest(new Request(`https://clawrouter.example${path}?activity=1`), env, path, session);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("ClawRouter-Usage-Failure"), "activity-deadline");
  const { credentials } = await response.json();
  assert.deepEqual(Object.fromEntries(credentials.map(key => [key.credentialId, key.activity])), {
    live: { from: 1, calls: 2, tokens: 10, lastActiveAt: 42 }, slow_fetch: undefined, slow_body: undefined,
  });
  assert.ok(signals.get("slow_fetch").aborted);
  assert.ok(signals.get("slow_body").aborted);
  assert.equal(signals.get("maintainer_access").aborted, false);
});
