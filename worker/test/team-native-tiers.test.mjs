import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { proxyKey, usageEnv } from "./usage-budget-fixture.mjs";
const { default: worker } = await import("../index.ts");

// Simulate already-stored permissive Team authority; do not make the admin API
// accept obsolete grants just to reproduce the old state.
const all = ["default", "flex", "priority", "ultrafast"];
for (const [provider, path, model, fields, extraHeaders] of [
  ["anthropic", "/v1/messages", "claude-opus-5-5", { speed: "fast" }],
  ["google-gemini", "/v1/native/google-gemini/v1beta/models/gemini-3.5-flash:generateContent", null, { service_tier: "flex", serviceTier: "priority" }],
  ["aws-bedrock", "/v1/native/aws-bedrock/model/amazon.nova-lite-v1:0/invoke", null, {}, { "x-amzn-bedrock-service-tier": "priority" }],
]) test("Team denies native premium selectors before upstream I/O: " + provider, async t => {
  const pending = [];
  const env = usageEnv([], { provider, limit: null, budgetMode: "soft", retainContent: false, serviceTiers: { allowed: all }, credentialServiceTiers: all,
    admissionReply: reply => { reply.policy.policyId = reply.credential.credential.policyId = "team_server"; return reply; } });
  env.USAGE_QUEUE = { async send() {} };
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream"); });
  const response = await worker.fetch(new Request("https://router.example" + path, { method: "POST", headers: { authorization: "Bearer " + proxyKey(), "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify({ ...(model ? { model } : {}), ...fields }) }), env, { waitUntil: promise => pending.push(promise) });
  assert.equal(response.status, 400, await response.clone().text());
  const { error } = await response.json();
  assert.equal(provider === "anthropic" ? response.headers.get("x-clawrouter-error-code") : error.code, "service_tier_not_allowed");
  await Promise.all(pending);
  assert.equal(upstream.mock.callCount(), 0);
});
