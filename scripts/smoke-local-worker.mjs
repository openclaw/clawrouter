import assert from "node:assert/strict";
import packageMetadata from "../package.json" with { type: "json" };
import providerSnapshot from "../worker/generated/provider-snapshot.json" with { type: "json" };
import wranglerMetadata from "wrangler/package.json" with { type: "json" };
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { fileURLToPath } from "node:url";
import { waitForChildExit } from "./smoke-process.mjs";

// Signal Wrangler directly; a package-manager launcher may leave its child alive.
const wrangler = fileURLToPath(new URL(wranglerMetadata.bin.wrangler, import.meta.resolve("wrangler/package.json")));
const port = await availablePort();
const config = `.wrangler.local-e2e-${process.pid}.toml`;
const persistence = `.wrangler/e2e-${process.pid}`;
const adminToken = "local-e2e-admin-token";
const proxySecret = "secret_1234";
const proxyKey = `clawrouter-live-migrate-${proxySecret}`;
const legacySecret = "legacy_secret_1234";
const legacyKey = `clawrouter-live-legacy-${legacySecret}`;
const generation = "migration_e2e";
const seedRecords = [];
writeFileSync(config, `${readFileSync("wrangler.toml", "utf8").trim()}\n\n[[kv_namespaces]]\nbinding = "POLICY_KV"\nid = "local-e2e"\n`);
mkdirSync(persistence, { recursive: true });
putLocalKv("policies/migrate", { enabled: true, generation, providers: ["firecrawl", "replicate"], tenantId: "default", tokenRole: "service", monthlyBudgetMicros: 10_000, requestCostMicros: 100, retainRequestContent: true });
putLocalKv("credentials/migrate", { enabled: true, secretSha256: sha256(proxySecret), policyId: "migrate", policyGeneration: generation });
putLocalKv("keys/legacy", { enabled: true, secretSha256: sha256(legacySecret), generation: "legacy", providers: ["firecrawl"], tenantId: "default", retainRequestContent: true });
putLocalKv("oauth/migrate/legacy_invalid", { provider: "aws-bedrock", kind: "api_key", credentials: Object.fromEntries([["access" + "KeyId", "local"], ["secret" + "AccessKey", "   "]]) });

const failoverSecret = "failover123";
const failoverKey = `clawrouter-live-failover-${failoverSecret}`;
putLocalKv("policies/failover", { enabled: true, generation, providers: ["local-openai"], tenantId: "default", tokenRole: "service", requestCostMicros: 1, retainRequestContent: false });
putLocalKv("credentials/failover", { enabled: true, secretSha256: sha256(failoverSecret), policyId: "failover", policyGeneration: generation });

const rotationSecret = "rotation123";
const rotationKey = `clawrouter-live-rotation-${rotationSecret}`;
const routingDefaults = { strategy: "round_robin", stickiness: "none", failover: true, staleState: "allow", staleAfterSeconds: 300, switchAtUsedPercent: 90, hysteresisPercent: 10, eligibleGrants: {} };
putLocalKv("policies/rotation", { enabled: true, generation, providers: ["local-openai"], tenantId: "default", tokenRole: "service", requestCostMicros: 1, retainRequestContent: false, grantRouting: routingDefaults });
putLocalKv("credentials/rotation", { enabled: true, secretSha256: sha256(rotationSecret), policyId: "rotation", policyGeneration: generation });

const noFailoverSecret = "nofail123";
const noFailoverKey = `clawrouter-live-no_failover-${noFailoverSecret}`;
putLocalKv("policies/no_failover", { enabled: true, generation, providers: ["local-openai"], tenantId: "default", tokenRole: "service", requestCostMicros: 1, retainRequestContent: false, grantRouting: { ...routingDefaults, strategy: "priority", failover: false } });
putLocalKv("credentials/no_failover", { enabled: true, secretSha256: sha256(noFailoverSecret), policyId: "no_failover", policyGeneration: generation });

const restrictedSecret = "restricted123";
const restrictedKey = `clawrouter-live-restricted-${restrictedSecret}`;
putLocalKv("policies/restricted", { enabled: true, generation, providers: ["local-openai"], tenantId: "default", tokenRole: "service", requestCostMicros: 1, retainRequestContent: false, grantRouting: { ...routingDefaults, eligibleGrants: { "local-openai": [] } } });
putLocalKv("credentials/restricted", { enabled: true, secretSha256: sha256(restrictedSecret), policyId: "restricted", policyGeneration: generation });

const fusionSecret = "fusion123";
const fusionKey = `clawrouter-live-fusionlocal-${fusionSecret}`;
putLocalKv("policies/fusion_local", { enabled: true, generation, providers: ["local-openai", "openai"], tenantId: "default", tokenRole: "service", monthlyBudgetMicros: 1, retainRequestContent: false });
putLocalKv("policies/fusion_ready", { enabled: true, generation, providers: ["local-openai", "openai"], tenantId: "default", tokenRole: "service", monthlyBudgetMicros: 100, requestCostMicros: 1, retainRequestContent: false });
putLocalKv("credentials/fusionlocal", { enabled: true, secretSha256: sha256(fusionSecret), policyId: "fusion_local", policyGeneration: generation });
const fusionReadyKey = `clawrouter-live-fusionready-${fusionSecret}`;
putLocalKv("credentials/fusionready", { enabled: true, secretSha256: sha256(fusionSecret), policyId: "fusion_ready", policyGeneration: generation });
seedLocalKv();
const upstreamPort = await availablePort();
const upstreamCalls = [];
const failoverCalls = [];
const rotationCalls = [];
const noFailoverCalls = [];
let stalledUpstreamClosed = false;
const upstreamServer = createHttpServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  upstreamCalls.push(body);
  const authorization = request.headers.authorization ?? "";
  if (body.messages?.[0]?.content === "synthetic binary response") {
    response.writeHead(200, { "content-type": "application/octet-stream" });
    response.end(Buffer.from(Array.from({ length: 65536 }, (_, index) => index % 256)));
    return;
  }
  if (body.model === "default" && authorization === "Bearer rate-limited") {
    failoverCalls.push(authorization);
    response.writeHead(429, { "content-type": "application/json", "retry-after": "120", "x-ratelimit-limit-requests": "100", "x-ratelimit-remaining-requests": "0", "x-ratelimit-reset-requests": "120" });
    response.end(JSON.stringify({ error: { message: "fixture rate limit" } }));
    return;
  }
  if (body.model === "default" && authorization === "Bearer no-fail-primary") {
    noFailoverCalls.push(authorization);
    response.writeHead(429, { "content-type": "application/json", "retry-after": "120" });
    response.end(JSON.stringify({ error: { message: "fixture rate limit" } }));
    return;
  }
  if (body.model === "default" && authorization === "Bearer healthy") failoverCalls.push(authorization);
  if (body.model === "default" && ["Bearer rotate-a", "Bearer rotate-b", "Bearer rotate-c", "Bearer ticket-secret-sentinel"].includes(authorization)) rotationCalls.push(authorization);
  if (body.model === "default" && authorization === "Bearer no-fail-backup") noFailoverCalls.push(authorization);
  if (body.model === "stall") {
    response.on("close", () => { stalledUpstreamClosed = true; });
    response.writeHead(200, { "content-type": "application/json" });
    response.write('{"choices":[{"message":{"content":"partial');
    return;
  }
  if (body.model === "unavailable") {
    response.writeHead(503, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: "synthetic adviser unavailable" } }));
    return;
  }
  const content = body.model === "adviser"
    ? "local proposal"
    : JSON.stringify(body.messages).includes("local proposal") ? "fused answer" : "proposal missing";
  response.writeHead(200, { "content-type": "application/json", ...(authorization === "Bearer healthy" ? { "x-clawrouter-grant-failover": "1", "x-ratelimit-limit-requests": "100", "x-ratelimit-remaining-requests": "80", "x-ratelimit-reset-requests": "120" } : {}) });
  response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } }));
});
await new Promise((resolve, reject) => upstreamServer.listen(upstreamPort, "127.0.0.1", resolve).once("error", reject));

// This fixture exercises the Worker path without starting native containers.
const child = spawn(process.execPath, [wrangler, "dev", "--local", "--enable-containers=false", "--ip", "127.0.0.1", "--port", String(port), "--persist-to", persistence, "--config", config, "--var", `CLAWROUTER_ADMIN_TOKEN_SHA256:${sha256(adminToken)}`, "--var", `LOCAL_OPENAI_BASE_URL:http://127.0.0.1:${upstreamPort}`, "--var", "OPENAI_API_KEY:fixture", "--var", "AWS_REGION:us-east-1", "--var", "AWS_SESSION_TOKEN:", "--log-level", "info"], {
  cwd: process.cwd(),
  env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
const externalLogFile = process.env.CLAWROUTER_E2E_LOG_FILE;
if (externalLogFile) writeFileSync(externalLogFile, "", { mode: 0o600 });
for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => {
  output = `${output}${chunk}`.slice(-12_000);
  if (externalLogFile) appendFileSync(externalLogFile, chunk, { mode: 0o600 });
});

try {
  const base = `http://127.0.0.1:${port}`;
  await waitUntilReady(`${base}/v1/health`);
  const healthResponse = await fetch(`${base}/v1/health`);
  assert.equal(healthResponse.status, 200);
  const health = await healthResponse.json();
  const versionId = healthResponse.headers.get("x-clawrouter-version-id");
  assert.match(versionId, /^[0-9a-f-]{36}$/i, "workerd version metadata is bound");
  assert.deepEqual(health, {
    ok: true,
    service: "clawrouter-edge",
    version: packageMetadata.version,
    versionId,
    runtime: "typescript",
    environment: "production",
    observability: {
      mode: "metadata_only",
      requestContentRetentionDefault: true,
    },
  });
  const providers = await json(`${base}/v1/providers`);
  assert.deepEqual(providers.providers.map(provider => provider.id).sort(), providerSnapshot.providers.map(provider => provider.id).sort());
  assert.equal(new Set(providers.providers.map((provider) => provider.id)).size, providers.providers.length);
  assert.ok(providers.providers.some((provider) => provider.id === "local-openai"));
  const openaiProvider = providers.providers.find((provider) => provider.id === "openai");
  assert.equal(openaiProvider.auth.authorization, null, "OpenAI must not advertise unsupported browser Connect");
  assert.equal(openaiProvider.base_urls.default, "https://api.openai.com");
  const routes = await json(`${base}/v1/routes`);
  assert.ok(routes.openaiCompatible.some((route) => route.provider === "openai"));
  assert.ok(routes.manifestProxy.some((route) => route.provider === "anthropic" && route.endpoint === "count_tokens"));
  const preflight = await fetch(`${base}/v1/chat/completions`, { method: "OPTIONS", headers: { origin: "https://client.example", "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type,x-stainless-retry-count,x-stainless-timeout,x-stainless-runtime" } });
  assert.equal(preflight.status, 204);
  for (const header of ["x-stainless-retry-count", "x-stainless-timeout", "x-stainless-runtime"]) assert.ok(preflight.headers.get("access-control-allow-headers")?.includes(header));
  assert.match(preflight.headers.get("x-request-id"), /^req_[a-f0-9]{32}$/);
  assert.ok(preflight.headers.get("access-control-allow-headers").split(",").map((value) => value.trim()).includes("x-request-id"));
  assert.ok(preflight.headers.get("access-control-allow-headers").split(",").map((value) => value.trim()).includes("traceparent"));
  assert.ok(preflight.headers.get("access-control-expose-headers").split(",").map((value) => value.trim()).includes("x-request-id"));
  const suppliedRequestId = await fetch(`${base}/v1/health`, { headers: { "x-request-id": "caller-model-call-1" } });
  assert.equal(suppliedRequestId.headers.get("x-request-id"), "caller-model-call-1");
  const generatedRequestIdA = (await fetch(`${base}/v1/health`)).headers.get("x-request-id");
  const generatedRequestIdB = (await fetch(`${base}/v1/health`)).headers.get("x-request-id");
  assert.match(generatedRequestIdA, /^req_[a-f0-9]{32}$/);
  assert.match(generatedRequestIdB, /^req_[a-f0-9]{32}$/);
  assert.notEqual(generatedRequestIdA, generatedRequestIdB);
  for (const [label, value] of [["whitespace", "bad id"], ["control", "bad\tid"], ["oversized", "x".repeat(129)]]) {
    const invalidCorrelation = await fetch(`${base}/v1/health`, { headers: { "x-request-id": value } });
    assert.equal(invalidCorrelation.status, 400, `${label} request id is rejected`);
    assert.equal((await invalidCorrelation.json()).error.code, "invalid_request_id");
    assert.match(invalidCorrelation.headers.get("x-request-id"), /^req_[a-f0-9]{32}$/);
    assert.notEqual(invalidCorrelation.headers.get("x-request-id"), value);
  }
  const root = await fetch(base, { redirect: "manual" });
  assert.equal(root.status, 302); assert.equal(root.headers.get("location"), "/dashboard");
  const dashboard = await fetch(`${base}/dashboard/home`);
  assert.equal(dashboard.status, 401);
  assert.equal((await dashboard.json()).error.code, "access_session_required");
  const inspection = await fetch(`${base}/v1/key/inspect`, { headers: { authorization: `Bearer ${proxyKey}` } });
  const inspectionBody = await inspection.json();
  assert.equal(inspection.status, 200, JSON.stringify(inspectionBody));
  assert.equal(inspectionBody.verification, "verified", "KV-only credential migrates into authority on first use");
  const lowercaseAdminAuth = await fetch(`${base}/v1/admin/overview`, { headers: { authorization: `bearer ${adminToken}` } });
  assert.equal(lowercaseAdminAuth.status, 200, "HTTP bearer auth scheme matching is case-insensitive");
  const bootstrap = await fetch(`${base}/v1/admin/bootstrap`, { headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(bootstrap.status, 200);
  const bootstrapBody = await bootstrap.json();
  assert.ok(bootstrapBody.policies.some((policy) => policy.policyId === "migrate"));
  assert.ok(bootstrapBody.credentials.some((credential) => credential.credentialId === "migrate"));
  assert.ok(bootstrapBody.policies.some((policy) => policy.policyId === "legacy"));
  assert.ok(bootstrapBody.credentials.some((credential) => credential.credentialId === "legacy"));
  assert.deepEqual(bootstrapBody.providers.map(provider => provider.id).sort(), providers.providers.map(provider => provider.id).sort());
  assert.equal(bootstrapBody.fusion.modelId, "clawrouter/fusion");
  assert.equal(bootstrapBody.fusion.enabled, false);
  const adminHeaders = { authorization: `Bearer ${adminToken}`, "content-type": "application/json" };
  for (const [method, path] of [
    ["POST", "/v1/proxy/%ZZ/search"],
    ["POST", "/v1/proxy/tavily/%ZZ"],
    ["POST", "/v1/native/%ZZ/v1/chat/completions"],
    ["POST", "/v1/native/google-gemini/v1beta/models/%E0%A4:streamGenerateContent"],
    ["POST", "/v1/pool-submissions/pst_%FF/consume"],
    ["PUT", "/v1/admin/policies/%ZZ"],
    ["PUT", "/v1/admin/access-users/%ZZ"],
    ["PUT", "/v1/admin/upstream-grants/policies/default/%ZZ"],
  ]) {
    const invalidPath = await fetch(`${base}${path}`, {
      method, body: "{}",
      headers: { "content-type": "application/json", "x-request-id": "malformed-path-e2e", authorization: `Bearer ${path.startsWith("/v1/admin/") ? adminToken : proxyKey}` },
    });
    assert.equal(invalidPath.status, 400, path);
    assert.equal((await invalidPath.json()).error.code, "invalid_path_encoding");
    assert.equal(invalidPath.headers.get("x-request-id"), "malformed-path-e2e");
  }
  assert.equal(upstreamCalls.length, 0, "malformed routes do not reach the provider");
  for (const body of [null, []]) {
    const invalidFusion = await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify(body) });
    assert.equal(invalidFusion.status, 400);
    assert.equal((await invalidFusion.json()).error.code, "fusion_config_invalid");
  }
  const compatibleFusion = await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ ...bootstrapBody.fusion, adviserModels: ["cohere/command-a-plus-05-2026"] }) });
  assert.equal(compatibleFusion.status, 200, "Cohere compatibility Chat is a qualified Fusion adviser");
  assert.deepEqual((await compatibleFusion.json()).adviserModels, ["cohere/command-a-plus-05-2026"]);
  for (const model of ["cohere/embed-v4.0", "cloudflare-ai-gateway/auto"]) {
    const incompatibleFusion = await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ ...bootstrapBody.fusion, adviserModels: [model] }) });
    assert.equal(incompatibleFusion.status, 400);
    assert.equal((await incompatibleFusion.json()).error.code, "fusion_model_incompatible");
  }
  const deniedFusionConfig = { ...bootstrapBody.fusion, enabled: true, adviserModels: ["local/adviser"], aggregatorModel: "openai/gpt-4.1-mini" };
  const invalidFusionPreview = await fetch(`${base}/v1/admin/fusion/preview`, { method: "POST", headers: adminHeaders, body: "null" });
  assert.equal(invalidFusionPreview.status, 400);
  assert.equal((await invalidFusionPreview.json()).error.code, "fusion_preview_invalid");
  const missingFusionPolicy = await fetch(`${base}/v1/admin/fusion/preview`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ config: deniedFusionConfig }) });
  assert.equal(missingFusionPolicy.status, 400);
  assert.equal((await missingFusionPolicy.json()).error.code, "fusion_policy_required");
  const unknownFusionPolicy = await fetch(`${base}/v1/admin/fusion/preview`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ policyId: "not_found", config: deniedFusionConfig }) });
  assert.equal(unknownFusionPolicy.status, 404);
  assert.equal((await unknownFusionPolicy.json()).error.code, "fusion_policy_not_found");
  const blockedFusionPreview = await fetch(`${base}/v1/admin/fusion/preview`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ policyId: "migrate", config: deniedFusionConfig }) });
  assert.equal(blockedFusionPreview.status, 200);
  const blockedFusionReadiness = await blockedFusionPreview.json();
  assert.equal(blockedFusionReadiness.executable, false);
  assert.equal(blockedFusionReadiness.callCount, 2);
  assert.equal(blockedFusionReadiness.estimatedReservationMicros, 0, "blocked synthesizer prevents every reservation and adviser fan-out");
  assert.ok(blockedFusionReadiness.calls.every((call) => call.policyAllowed === false));
  const underfundedFusionPreview = await fetch(`${base}/v1/admin/fusion/preview`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ policyId: "fusion_local", config: deniedFusionConfig }) });
  assert.equal(underfundedFusionPreview.status, 200);
  assert.equal((await underfundedFusionPreview.json()).executable, false, "readiness catches a synthesizer reservation above remaining budget");
  const readyFusionPreview = await fetch(`${base}/v1/admin/fusion/preview`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ policyId: "fusion_ready", config: deniedFusionConfig }) });
  assert.equal(readyFusionPreview.status, 200);
  const readyFusionReadiness = await readyFusionPreview.json();
  assert.equal(readyFusionReadiness.executable, true);
  assert.equal(readyFusionReadiness.readyAdviserCount, 1);
  assert.equal(readyFusionReadiness.calls.at(-1).stage, "synthesizer");
  assert.ok(readyFusionReadiness.estimatedReservationMicros > 0);
  assert.equal((await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify(deniedFusionConfig) })).status, 200);
  const deniedModels = await fetch(`${base}/v1/models`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(deniedModels.status, 200);
  assert.equal((await deniedModels.json()).data.some((model) => model.id === "clawrouter/fusion"), false, "fusion stays hidden until its synthesizer route is executable for the caller");
  const budgetBlockedFusion = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${fusionKey}`, "content-type": "application/json", "x-request-id": "fusion-e2e-budget-blocked" }, body: JSON.stringify({ model: "clawrouter/fusion", messages: [{ role: "user", content: "solve" }] }) });
  assert.equal(budgetBlockedFusion.status, 402);
  assert.equal((await budgetBlockedFusion.json()).error.code, "budget_exhausted");
  assert.equal(upstreamCalls.length, 0, "synthesizer budget reservation blocks adviser spend before the final answer can be funded");
  const localFusionConfig = { ...deniedFusionConfig, aggregatorModel: "local/final" };
  assert.equal((await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify(localFusionConfig) })).status, 200);
  const upstreamCallsBeforeMalformedFusion = upstreamCalls.length;
  const malformedFusion = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${fusionKey}`, "content-type": "application/json" }, body: JSON.stringify({ model: "clawrouter/fusion", messages: [null] }) });
  assert.equal(malformedFusion.status, 400);
  assert.equal((await malformedFusion.json()).error.code, "fusion_messages_invalid");
  assert.equal(upstreamCalls.length, upstreamCallsBeforeMalformedFusion, "malformed fusion messages never reach an upstream model");
  const fusionModels = await fetch(`${base}/v1/models`, { headers: { authorization: `Bearer ${fusionKey}` } });
  assert.equal(fusionModels.status, 200);
  assert.equal((await fusionModels.json()).data.some((model) => model.id === "clawrouter/fusion"), true);
  const fusionResponse = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${fusionKey}`, "content-type": "application/json", "x-request-id": "fusion-e2e-retry" }, body: JSON.stringify({ model: "clawrouter/fusion", messages: [{ role: "user", content: "solve" }] }) });
  assert.equal(fusionResponse.status, 200, JSON.stringify(await fusionResponse.clone().json()));
  assert.equal((await fusionResponse.json()).choices[0].message.content, "fused answer");
  assert.equal(fusionResponse.headers.get("x-clawrouter-fusion-adviser-count"), "1");
  assert.equal(fusionResponse.headers.get("x-clawrouter-fusion-failed-count"), "0");
  assert.deepEqual(upstreamCalls.map((call) => call.model), ["adviser", "final"]);
  const selectionFailureCallStart = upstreamCalls.length;
  const selectionFailureConfig = { ...localFusionConfig, adviserModels: ["azure-openai/deployment"] };
  assert.equal((await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify(selectionFailureConfig) })).status, 200);
  const selectionFailureResponse = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${fusionKey}`, "content-type": "application/json", "x-request-id": "fusion-e2e-selection-failure" }, body: JSON.stringify({ model: "clawrouter/fusion", messages: [{ role: "user", content: "solve without configured adviser" }] }) });
  assert.equal(selectionFailureResponse.status, 200, JSON.stringify(await selectionFailureResponse.clone().json()));
  assert.equal(selectionFailureResponse.headers.get("x-clawrouter-fusion-adviser-count"), "0");
  assert.equal(selectionFailureResponse.headers.get("x-clawrouter-fusion-failed-count"), "1");
  assert.deepEqual(upstreamCalls.slice(selectionFailureCallStart).map((call) => call.model), ["final"], "selection failures are audited without attempting the invalid upstream route");
  const stalledCallStart = upstreamCalls.length;
  const stalledFusionConfig = { ...localFusionConfig, adviserModels: ["local/stall"], adviserTimeoutMs: 1_000 };
  assert.equal((await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify(stalledFusionConfig) })).status, 200);
  const stalledFusionResponse = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${fusionKey}`, "content-type": "application/json", "x-request-id": "fusion-e2e-retry" }, body: JSON.stringify({ model: "clawrouter/fusion", messages: [{ role: "user", content: "solve after timeout" }] }) });
  assert.equal(stalledFusionResponse.status, 200, JSON.stringify(await stalledFusionResponse.clone().json()));
  assert.equal(stalledFusionResponse.headers.get("x-clawrouter-fusion-adviser-count"), "0");
  assert.equal(stalledFusionResponse.headers.get("x-clawrouter-fusion-failed-count"), "1");
  await waitUntil(() => stalledUpstreamClosed, "timed-out adviser upstream connection did not close");
  assert.deepEqual(upstreamCalls.slice(stalledCallStart).map((call) => call.model), ["stall", "final"]);
  let fusionUsageBody;
  await waitUntil(async () => {
    const fusionUsage = await fetch(`${base}/v1/usage`, { headers: { authorization: `Bearer ${fusionKey}` } });
    assert.equal(fusionUsage.status, 200);
    fusionUsageBody = await fusionUsage.json();
    const synthesizers = fusionUsageBody.usage.events.filter((event) => event.request_id === "fusion-e2e-retry" && event.compound_request_stage === "fusion_synthesizer");
    const visibleCompoundIds = new Set(synthesizers.map((event) => event.compound_request_id));
    const blocked = fusionUsageBody.usage.events.find((event) => event.request_id === "fusion-e2e-budget-blocked");
    const selectionSynthesizer = fusionUsageBody.usage.events.find((event) => event.request_id === "fusion-e2e-selection-failure" && event.compound_request_stage === "fusion_synthesizer");
    const selectionEvents = selectionSynthesizer ? fusionUsageBody.usage.events.filter((event) => event.compound_request_id === selectionSynthesizer.compound_request_id) : [];
    return visibleCompoundIds.size >= 2 && fusionUsageBody.usage.events.filter((event) => visibleCompoundIds.has(event.compound_request_id)).length >= 4 && blocked?.compound_request_stage === "fusion_synthesizer" && selectionEvents.length >= 2;
  }, "fusion usage lineage was not delivered");
  const compoundIds = [...new Set(fusionUsageBody.usage.events.filter((event) => event.request_id === "fusion-e2e-retry").map((event) => event.compound_request_id))];
  assert.equal(compoundIds.length, 2, "reused caller request ids must not merge separate Fusion invocations");
  const lineage = fusionUsageBody.usage.events
    .filter((event) => compoundIds.includes(event.compound_request_id))
    .map((event) => ({ request_id: event.request_id, compound_request_id: event.compound_request_id, stage: event.compound_request_stage, index: event.compound_request_index, model: event.model }));
  assert.equal(lineage.length, 4, JSON.stringify(lineage));
  assert.equal(fusionUsageBody.budget.spentMicros, 0, "dynamic local models retain zero-price accounting under a budgeted policy");
  const blockedLineage = fusionUsageBody.usage.events.find((event) => event.request_id === "fusion-e2e-budget-blocked");
  assert.equal(blockedLineage.status_code, 402);
  assert.equal(blockedLineage.compound_request_stage, "fusion_synthesizer");
  assert.equal(blockedLineage.compound_request_size, 1, "pre-fan-out rejection is a complete one-call Fusion group");
  assert.ok(blockedLineage.compound_request_started_at_ms <= blockedLineage.occurred_at_ms);
  const selectionSynthesizer = fusionUsageBody.usage.events.find((event) => event.request_id === "fusion-e2e-selection-failure" && event.compound_request_stage === "fusion_synthesizer");
  const selectionLineage = fusionUsageBody.usage.events.filter((event) => event.compound_request_id === selectionSynthesizer.compound_request_id);
  assert.equal(selectionLineage.length, 2);
  const selectionAdviser = selectionLineage.find((event) => event.compound_request_stage === "fusion_adviser");
  assert.equal(selectionAdviser.provider, "azure-openai");
  assert.equal(selectionAdviser.status_code, 503);
  for (const compoundId of compoundIds) {
    const events = fusionUsageBody.usage.events.filter((event) => event.compound_request_id === compoundId);
    assert.deepEqual(events.map((event) => event.compound_request_stage).sort(), ["fusion_adviser", "fusion_synthesizer"]);
    assert.equal(events.find((event) => event.compound_request_stage === "fusion_synthesizer").request_id, "fusion-e2e-retry");
    assert.notEqual(events.find((event) => event.compound_request_stage === "fusion_adviser").request_id, "fusion-e2e-retry");
    assert.equal(events.find((event) => event.compound_request_stage === "fusion_adviser").compound_request_index, 1);
    assert.ok(events.every((event) => event.compound_request_size === 2));
    assert.equal(new Set(events.map((event) => event.compound_request_started_at_ms)).size, 1);
  }
  const unavailableFusionConfig = { ...localFusionConfig, adviserModels: ["local/unavailable"] };
  assert.equal((await fetch(`${base}/v1/admin/fusion`, { method: "PUT", headers: adminHeaders, body: JSON.stringify(unavailableFusionConfig) })).status, 200);
  const unavailableFusionResponse = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${fusionReadyKey}`, "content-type": "application/json", "x-request-id": "fusion-e2e-http-error" }, body: JSON.stringify({ model: "clawrouter/fusion", messages: [{ role: "user", content: "solve despite adviser HTTP failure" }] }) });
  assert.equal(unavailableFusionResponse.status, 200);
  await unavailableFusionResponse.text();
  assert.equal(unavailableFusionResponse.headers.get("x-clawrouter-fusion-failed-count"), "1");
  let unavailableUsage;
  await waitUntil(async () => {
    const response = await fetch(`${base}/v1/usage`, { headers: { authorization: `Bearer ${fusionReadyKey}` } });
    assert.equal(response.status, 200);
    unavailableUsage = await response.json();
    return unavailableUsage.usage.events.length === 2 && unavailableUsage.budget.spentMicros === 1;
  }, "HTTP-error adviser accounting was not delivered");
  const unavailableAdviser = unavailableUsage.usage.events.find(event => event.compound_request_stage === "fusion_adviser");
  assert.equal(unavailableAdviser.status_code, 503);
  assert.equal(unavailableAdviser.reserved_cost_micros, 1);
  assert.equal(unavailableAdviser.actual_cost_micros, 0);
  assert.equal(unavailableUsage.budget.spentMicros, 1, "only the successful synthesizer is charged; the failed adviser reservation is released");
  assert.equal(new Set(unavailableUsage.usage.events.map(event => event.compound_request_id)).size, 1);
  const legacyInvalidGrant = bootstrapBody.grants.find((entry) => entry.tokenRef === "legacy_invalid");
  assert.equal(legacyInvalidGrant.hasCredential, false, "stored empty credential bundles are not reported as configured");
  assert.deepEqual(legacyInvalidGrant.credentialFields, []);
  assert.equal(legacyInvalidGrant.usable, false);
  const legacyInspection = await fetch(`${base}/v1/key/inspect`, { headers: { authorization: `Bearer ${legacyKey}` } });
  assert.equal(legacyInspection.status, 200, "bootstrap imports genuine combined legacy keys before setting migration markers");
  const clientCatalog = await fetch(`${base}/v1/catalog`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(clientCatalog.status, 200);
  assert.deepEqual((await clientCatalog.json()).providers.map((provider) => provider.id), ["firecrawl"], "authorized but unconfigured providers stay out of the client catalog");
  const mismatch = await fetch(`${base}/v1/proxy/firecrawl/scrape`, { method: "POST", headers: { authorization: `Bearer ${proxyKey}`, "content-type": "application/json" }, body: JSON.stringify({ body: { model: "openai/gpt-5.5", url: "https://example.com" } }) });
  assert.equal(mismatch.status, 400);
  assert.equal((await mismatch.json()).error.code, "model_provider_mismatch");
  const wrongNativeMethod = await fetch(`${base}/v1/native/firecrawl/v2/scrape`, { method: "DELETE", headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(wrongNativeMethod.status, 405);
  assert.equal((await wrongNativeMethod.json()).error.code, "method_not_allowed");
  const unownedPrediction = await fetch(`${base}/v1/proxy/replicate/prediction?prediction_id=pred_123`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(unownedPrediction.status, 409);
  assert.equal((await unownedPrediction.json()).error.code, "response_owner_unavailable", "unowned managed IDs fail before provider credential lookup");
  // Keep direct-GET parameter parsing independent of managed job ownership.
  // This key cannot use OpenAI; a parsed model_id reaches that policy verdict.
  const directManifestGet = await fetch(`${base}/v1/proxy/openai/models_retrieve?model_id=gpt-6-luna`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(directManifestGet.status, 403);
  assert.equal((await directManifestGet.json()).error.code, "provider_not_allowed", "GET manifest routes parse path params without a JSON envelope");
  const grant = await fetch(`${base}/v1/admin/upstream-grants/policies/migrate/replicate`, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ provider: "replicate", kind: "api_key", credential: "local-e2e-token" }) });
  assert.equal(grant.status, 200);
  const configuredCatalog = await fetch(`${base}/v1/catalog`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(configuredCatalog.status, 200);
  assert.deepEqual((await configuredCatalog.json()).providers.map((provider) => provider.id), ["firecrawl", "replicate"], "adding an account makes its authorized provider visible on the next catalog read");
  const bundledGrantUrl = `${base}/v1/admin/upstream-grants/policies/migrate/aws_bundle`;
  const credentials = Object.fromEntries([["access" + "KeyId", "local"], ["secret" + "AccessKey", "local"]]);
  const bundledGrant = await fetch(bundledGrantUrl, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ provider: "aws-bedrock", kind: "api_key", label: "original", credentials }) });
  assert.equal(bundledGrant.status, 200);
  const bundledGrantBody = await bundledGrant.json();
  const updatedBundledGrant = await fetch(bundledGrantUrl, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ provider: "aws-bedrock", kind: "api_key", label: "updated" }) });
  assert.equal(updatedBundledGrant.status, 200, "upstream grant metadata updates preserve stored credential bundles");
  assert.deepEqual((await updatedBundledGrant.json()).credentialFields, bundledGrantBody.credentialFields);
  const providerStatus = await fetch(`${base}/v1/admin/provider-status`, { headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(providerStatus.status, 200);
  const bedrockStatus = (await providerStatus.json()).providers.find((provider) => provider.id === "aws-bedrock");
  assert.equal(bedrockStatus.executable, true, JSON.stringify(bedrockStatus));
  assert.deepEqual(bedrockStatus.optionalConfig, ["AWS_SESSION_TOKEN"]);
  const invalidCredentials = Object.fromEntries([["access" + "KeyId", "local"], ["secret" + "AccessKey", "   "]]);
  const invalidBundledGrant = await fetch(`${base}/v1/admin/upstream-grants/policies/migrate/invalid_bundle`, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ provider: "aws-bedrock", kind: "api_key", credentials: invalidCredentials }) });
  assert.equal(invalidBundledGrant.status, 400, "partially empty upstream credential fields are rejected");
  assert.equal((await invalidBundledGrant.json()).error.code, "invalid_upstream_grant");
  const unknownProviderGrant = await fetch(`${base}/v1/admin/upstream-grants/policies/migrate/unknown_provider`, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ provider: "missing-provider", kind: "api_key", credential: "local" }) });
  assert.equal(unknownProviderGrant.status, 400, "upstream grants require a catalog provider");
  assert.equal((await unknownProviderGrant.json()).error.code, "unknown_provider");
  const missingPathParam = await fetch(`${base}/v1/proxy/openai/models_retrieve`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(missingPathParam.status, 400);
  assert.equal((await missingPathParam.json()).error.code, "invalid_model_id", "non-managed GET path params fail parsing before provider policy");
  const usageAfterInvalidRequest = await fetch(`${base}/v1/usage`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(usageAfterInvalidRequest.status, 200);
  assert.equal((await usageAfterInvalidRequest.json()).budget.spentMicros, 0, "invalid manifest requests must not reserve budget");
  const combined = await fetch(`${base}/v1/admin/keys/migrate`, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ secretSha256: sha256("different_secret_1234"), providers: ["openai"], enabled: true }) });
  assert.equal(combined.status, 409);
  assert.equal((await combined.json()).error.code, "combined_policy_secret_rotation");
  const policyOnly = await fetch(`${base}/v1/admin/keys/migrate`, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ providers: ["firecrawl", "replicate"], monthlyBudgetMicros: 10_000 }) });
  assert.equal(policyOnly.status, 200, JSON.stringify(await policyOnly.clone().json()));
  const userHeaders = { authorization: `Bearer ${adminToken}`, "content-type": "application/json" };
  assert.equal((await fetch(`${base}/v1/admin/access-users/member%40example.com`, { method: "PUT", headers: userHeaders, body: JSON.stringify({ groups: ["manual", "assignment.stale"] }) })).status, 200);
  const ruleUrl = `${base}/v1/admin/assignment-rules/example_members`;
  const rule = { enabled: true, kind: "email_domain", subject: "example.com", groups: ["members"], policyIds: ["migrate"], priority: 10, revokeOnLoss: true };
  assert.equal((await fetch(ruleUrl, { method: "PUT", headers: userHeaders, body: JSON.stringify(rule) })).status, 200);
  const firstReconcile = await fetch(`${base}/v1/admin/assignment-rules/reconcile`, { method: "POST", headers: userHeaders, body: JSON.stringify({ email: "member@example.com" }) });
  assert.deepEqual((await firstReconcile.json()).results[0].groups, ["assignment.example_members", "manual", "members"]);
  assert.equal((await fetch(ruleUrl, { method: "PUT", headers: userHeaders, body: JSON.stringify({ ...rule, enabled: false }) })).status, 200);
  const secondReconcile = await fetch(`${base}/v1/admin/assignment-rules/reconcile`, { method: "POST", headers: userHeaders, body: JSON.stringify({ email: "member@example.com" }) });
  assert.deepEqual((await secondReconcile.json()).results[0].groups, ["manual"]);
  for (const [ruleId, body] of [
    ["invalid_kind", { ...rule, kind: "unsupported" }],
    ["invalid_groups", { ...rule, groups: "members" }],
    ["invalid_priority", { ...rule, priority: -1 }],
    ["invalid_enabled", { ...rule, enabled: "yes" }],
  ]) {
    const invalidRule = await fetch(`${base}/v1/admin/assignment-rules/${ruleId}`, { method: "PUT", headers: userHeaders, body: JSON.stringify(body) });
    assert.equal(invalidRule.status, 400, `malformed assignment rule ${ruleId} is rejected`);
    assert.equal((await invalidRule.json()).error.code, "invalid_assignment_rule");
  }
  for (const invalidBudget of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const invalidPolicy = await fetch(`${base}/v1/admin/policies/invalid-budget`, { method: "PUT", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: JSON.stringify({ providers: ["openai"], monthlyBudgetMicros: invalidBudget }) });
    assert.equal(invalidPolicy.status, 400);
    assert.equal((await invalidPolicy.json()).error.code, "invalid_policy");
  }
  for (const [policyId, body] of [
    ["invalid_wildcard", { providers: [], allProviders: "true" }],
    ["invalid_null_wildcard", { providers: null, allProviders: true }],
    ["invalid_mixed_scope", { providers: ["openai"], allProviders: true }],
    ["invalid_enabled_policy", { providers: ["openai"], enabled: "false" }],
    ["invalid_null_enabled", { providers: ["openai"], enabled: null }],
    ["invalid_tenant", { providers: ["openai"], tenantId: {} }],
    ["invalid_providers", { providers: {} }],
    ["invalid_routing_strategy", { providers: ["openai"], grantRouting: { ...routingDefaults, strategy: "random" } }],
    ["invalid_routing_stickiness", { providers: ["openai"], grantRouting: { ...routingDefaults, stickiness: "cookie" } }],
    ["invalid_routing_staleness", { providers: ["openai"], grantRouting: { ...routingDefaults, staleAfterSeconds: 1 } }],
    ["invalid_routing_failover", { providers: ["openai"], grantRouting: { ...routingDefaults, failover: "false" } }],
    ["invalid_routing_eligibility", { providers: ["openai"], grantRouting: { ...routingDefaults, eligibleGrants: { openai: ["bad/ref"] } } }],
  ]) {
    const invalidPolicy = await fetch(`${base}/v1/admin/policies/${policyId}`, { method: "PUT", headers: userHeaders, body: JSON.stringify(body) });
    assert.equal(invalidPolicy.status, 400, `malformed policy ${policyId} is rejected`);
    assert.equal((await invalidPolicy.json()).error.code, "invalid_policy");
  }
  const normalizedBinding = await fetch(`${base}/v1/admin/policy-bindings`, { method: "PUT", headers: userHeaders, body: JSON.stringify({ policyId: " migrate ", principalType: "group", principalId: " Members ", priority: 10, ignored: true }) });
  assert.equal(normalizedBinding.status, 200);
  assert.deepEqual(await normalizedBinding.json(), { policyId: "migrate", principalType: "group", principalId: "members", enabled: true, priority: 10 });
  for (const [bindingId, body] of [
    ["invalid_null_body", null],
    ["invalid_array_body", []],
    ["invalid_principal_type", { policyId: "migrate", principalType: "service", principalId: "bot" }],
    ["invalid_principal_id", { policyId: "migrate", principalType: "group", principalId: {} }],
    ["invalid_user_email", { policyId: "migrate", principalType: "user", principalId: "not-an-email" }],
    ["invalid_empty_group", { policyId: "migrate", principalType: "group", principalId: "   " }],
    ["invalid_policy_id", { policyId: {}, principalType: "group", principalId: "members" }],
    ["invalid_enabled", { policyId: "migrate", principalType: "group", principalId: "members", enabled: "false" }],
    ["invalid_null_enabled", { policyId: "migrate", principalType: "group", principalId: "members", enabled: null }],
    ["invalid_priority", { policyId: "migrate", principalType: "group", principalId: "members", priority: -1 }],
    ["invalid_fractional_priority", { policyId: "migrate", principalType: "group", principalId: "members", priority: 1.5 }],
    ["invalid_string_priority", { policyId: "migrate", principalType: "group", principalId: "members", priority: "10" }],
  ]) {
    const invalidBinding = await fetch(`${base}/v1/admin/policy-bindings`, { method: "PUT", headers: userHeaders, body: JSON.stringify(body) });
    assert.equal(invalidBinding.status, 400, `malformed policy binding ${bindingId} is rejected`);
    assert.equal((await invalidBinding.json()).error.code, "invalid_policy_binding");
  }
  const bindingsAfterInvalid = await fetch(`${base}/v1/admin/policy-bindings`, { headers: userHeaders });
  assert.equal(bindingsAfterInvalid.status, 200);
  const retainedBinding = (await bindingsAfterInvalid.json()).bindings.find((binding) => binding.principalType === "group" && binding.principalId === "members" && binding.policyId === "migrate");
  assert.deepEqual(retainedBinding, { policyId: "migrate", principalType: "group", principalId: "members", enabled: true, priority: 10 }, "rejected binding payloads do not overwrite the stored canonical binding");
  const invalidUserUrl = `${base}/v1/admin/access-users/invalid-shape%40example.com`;
  const invalidGrantUrl = `${base}/v1/admin/access-user-grants/invalid-shape%40example.com`;
  for (const [userMutationId, url, body] of [
    ["invalid_null_body", invalidUserUrl, null],
    ["invalid_array_body", invalidUserUrl, []],
    ["invalid_enabled", invalidUserUrl, { enabled: "false" }],
    ["invalid_tenant", invalidUserUrl, { tenantId: {} }],
    ["invalid_groups", invalidUserUrl, { groups: "members" }],
    ["invalid_null_groups", invalidUserUrl, { groups: null }],
    ["invalid_group_entry", invalidUserUrl, { groups: [{}] }],
    ["invalid_retention", invalidUserUrl, { contentRetentionDisabled: "false" }],
    ["invalid_null_retention", invalidUserUrl, { contentRetentionDisabled: null }],
    ["invalid_grant_null_body", invalidGrantUrl, null],
    ["invalid_policy_ids", invalidGrantUrl, { policyIds: "migrate" }],
    ["invalid_policy_ids_object", invalidGrantUrl, { policyIds: {} }],
    ["invalid_policy_id_entry", invalidGrantUrl, { policyIds: [{}] }],
    ["invalid_null_policy_ids", invalidGrantUrl, { policyIds: null }],
  ]) {
    const invalidUserMutation = await fetch(url, { method: "PUT", headers: userHeaders, body: JSON.stringify(body) });
    assert.equal(invalidUserMutation.status, 400, `malformed access-user mutation ${userMutationId} is rejected`);
    assert.equal((await invalidUserMutation.json()).error.code, "invalid_access_user");
  }
  const canonicalUserUrl = `${base}/v1/admin/access-users/shape%40example.com`;
  const canonicalUser = await fetch(canonicalUserUrl, { method: "PUT", headers: userHeaders, body: JSON.stringify({ tenantId: " Team ", enabled: false, groups: [" Members ", "members"], contentRetentionDisabled: true, role: "admin", assignmentState: { injected: true }, ignored: true }) });
  assert.equal(canonicalUser.status, 200);
  assert.deepEqual(await canonicalUser.json(), { email: "shape@example.com", role: "user", tenantId: "Team", enabled: false, groups: ["members"], contentRetentionDisabled: true });
  const canonicalGrantUrl = `${base}/v1/admin/access-user-grants/shape%40example.com`;
  const canonicalGrant = await fetch(canonicalGrantUrl, { method: "PUT", headers: userHeaders, body: JSON.stringify({ enabled: true, policyIds: ["migrate", "migrate"] }) });
  assert.equal(canonicalGrant.status, 200);
  const canonicalGrantBody = await canonicalGrant.json();
  assert.deepEqual(canonicalGrantBody.user, { email: "shape@example.com", role: "user", tenantId: "Team", enabled: true, groups: ["members"], contentRetentionDisabled: true }, "grant updates preserve omitted identity fields");
  assert.deepEqual(canonicalGrantBody.bindings.filter((binding) => binding.enabled).map((binding) => binding.policyId), ["migrate"]);
  const connectionUrl = `${base}/v1/admin/connections/openai`;
  for (const [connectionMutationId, body] of [
    ["invalid_null_body", null],
    ["invalid_array_body", []],
    ["invalid_enabled", { enabled: "false" }],
    ["invalid_null_enabled", { enabled: null }],
    ["invalid_label", { label: {} }],
    ["invalid_array_label", { label: [] }],
  ]) {
    const invalidConnection = await fetch(connectionUrl, { method: "PUT", headers: userHeaders, body: JSON.stringify(body) });
    assert.equal(invalidConnection.status, 400, `malformed provider connection ${connectionMutationId} is rejected`);
    assert.equal((await invalidConnection.json()).error.code, "invalid_provider_connection");
  }
  const canonicalConnection = await fetch(connectionUrl, { method: "PUT", headers: userHeaders, body: JSON.stringify({ providerId: "missing", enabled: false, label: " Ops ", ignored: true }) });
  assert.equal(canonicalConnection.status, 200);
  assert.deepEqual(await canonicalConnection.json(), { providerId: "openai", enabled: false, label: "Ops", monthlyBudgetMicros: null });
  const connectionsAfterMutation = await fetch(`${base}/v1/admin/connections`, { headers: userHeaders });
  assert.equal(connectionsAfterMutation.status, 200);
  assert.deepEqual((await connectionsAfterMutation.json()).connections.find((connection) => connection.providerId === "openai"), { providerId: "openai", enabled: false, label: "Ops", monthlyBudgetMicros: null });
  const invalidCredentialUrl = `${base}/v1/admin/credentials/invalid_shape`;
  const credentialDigest = sha256("credential-shape");
  for (const [credentialMutationId, body] of [
    ["invalid_null_body", null],
    ["invalid_array_body", []],
    ["invalid_policy_id", { policyId: {}, secretSha256: credentialDigest }],
    ["invalid_enabled", { policyId: "migrate", secretSha256: credentialDigest, enabled: "false" }],
    ["invalid_null_enabled", { policyId: "migrate", secretSha256: credentialDigest, enabled: null }],
    ["invalid_digest", { policyId: "migrate", secretSha256: "not-a-digest" }],
    ["invalid_principal", { policyId: "migrate", secretSha256: credentialDigest, principalId: {} }],
    ["invalid_principal_email", { policyId: "migrate", secretSha256: credentialDigest, principalId: "not-an-email" }],
  ]) {
    const invalidCredential = await fetch(invalidCredentialUrl, { method: "PUT", headers: userHeaders, body: JSON.stringify(body) });
    assert.equal(invalidCredential.status, 400, `malformed proxy credential ${credentialMutationId} is rejected`);
    assert.equal((await invalidCredential.json()).error.code, "invalid_credential");
  }
  const canonicalCredential = await fetch(`${base}/v1/admin/credentials/shape_credential`, { method: "PUT", headers: userHeaders, body: JSON.stringify({ policyId: " migrate ", secretSha256: credentialDigest.toUpperCase(), enabled: false, principalId: " Owner@Example.com ", policyGeneration: "injected", ignored: true }) });
  assert.equal(canonicalCredential.status, 200);
  const canonicalCredentialBody = await canonicalCredential.json();
  assert.ok(Date.parse(canonicalCredentialBody.expiresAt) > Date.now(), "new credentials have a finite future expiry");
  const expectedCredential = { credentialId: "shape_credential", name: null, policyId: "migrate", enabled: false, policyEnabled: true, generationMatches: true, principalEnabled: true, active: false, principalId: "owner@example.com", expiresAt: canonicalCredentialBody.expiresAt, expired: false, serviceTiers: null };
  assert.deepEqual(canonicalCredentialBody, expectedCredential);
  const credentialsAfterMutation = await fetch(`${base}/v1/admin/credentials`, { headers: userHeaders });
  assert.equal(credentialsAfterMutation.status, 200);
  assert.deepEqual((await credentialsAfterMutation.json()).credentials.find((credential) => credential.credentialId === "shape_credential"), expectedCredential);
  // Exercise naming through real workerd and its serialized credential authority.
  // Exact response/list assertions also prove rename cannot restore a revoked key.
  for (const [name, expected] of [["  Archived laptop  ", "Archived laptop"], ["   ", null], ["Again", "Again"], [null, null]]) {
    const renamed = await fetch(`${base}/v1/admin/credentials/shape_credential/rename`, { method: "POST", headers: userHeaders, body: JSON.stringify({ name }) });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.headers.get("cache-control"), "no-store");
    assert.deepEqual(await renamed.json(), { ...expectedCredential, name: expected });
    const listed = await fetch(`${base}/v1/admin/credentials`, { headers: userHeaders });
    assert.equal(listed.status, 200);
    assert.deepEqual((await listed.json()).credentials.find((credential) => credential.credentialId === "shape_credential"), { ...expectedCredential, name: expected });
  }
  const namedSecret = "local-named-key-secret";
  const named = await fetch(`${base}/v1/admin/credentials`, { method: "POST", headers: userHeaders, body: JSON.stringify({ credentialId: "named_credential", policyId: "migrate", name: "  Work laptop  ", secretSha256: sha256(namedSecret), serviceTiers: ["default"] }) });
  assert.equal(named.status, 201);
  const namedBody = await named.json();
  assert.deepEqual(namedBody, { ...expectedCredential, credentialId: "named_credential", name: "Work laptop", enabled: true, active: true, principalId: null, serviceTiers: ["default"], expiresAt: namedBody.expiresAt });
  assert.ok(Date.parse(namedBody.expiresAt) > Date.now());
  for (const name of ["Home laptop", null]) {
    const renamed = await fetch(`${base}/v1/admin/credentials/named_credential/rename`, { method: "POST", headers: userHeaders, body: JSON.stringify({ name }) });
    assert.equal(renamed.status, 200);
    assert.deepEqual(await renamed.json(), { ...namedBody, name });
    const inspected = await fetch(`${base}/v1/key/inspect`, { headers: { authorization: `Bearer clawrouter-live-named_credential-${namedSecret}` } });
    assert.equal(inspected.status, 200, "rename and clear preserve the original secret");
    assert.equal((await inspected.json()).verification, "verified");
  }
  const policiesBeforeInvalidRoots = await fetch(`${base}/v1/admin/policies`, { headers: userHeaders });
  assert.equal(policiesBeforeInvalidRoots.status, 200);
  const migratePolicyBeforeInvalidRoots = (await policiesBeforeInvalidRoots.json()).policies.find((policy) => policy.policyId === "migrate");
  for (const [mutationId, url, method, body, errorCode] of [
    ["policy_null", `${base}/v1/admin/policies/invalid_root`, "PUT", null, "invalid_policy"],
    ["assignment_null", `${base}/v1/admin/assignment-rules/invalid_root`, "PUT", null, "invalid_assignment_rule"],
    ["reconcile_null", `${base}/v1/admin/assignment-rules/reconcile`, "POST", null, "invalid_assignment_reconcile"],
    ["reconcile_string_flag", `${base}/v1/admin/assignment-rules/reconcile`, "POST", { all: "false" }, "invalid_assignment_reconcile"],
    ["reconcile_object_email", `${base}/v1/admin/assignment-rules/reconcile`, "POST", { email: {} }, "invalid_assignment_reconcile"],
    ["legacy_null", `${base}/v1/admin/keys/migrate`, "PUT", null, "invalid_policy"],
    ["legacy_object_digest", `${base}/v1/admin/keys/migrate`, "PUT", { providers: ["firecrawl", "replicate"], secretSha256: {} }, "invalid_credential"],
    ["grant_null", `${base}/v1/admin/upstream-grants/policies/migrate/invalid_root`, "PUT", null, "invalid_upstream_grant"],
    ["oauth_authorize_null", `${base}/v1/admin/upstream-grants/policies/migrate/invalid_root/authorize`, "POST", null, "invalid_upstream_grant"],
    ["oauth_authorize_weight", `${base}/v1/admin/upstream-grants/policies/migrate/invalid_root/authorize`, "POST", { provider: "openai", weight: 0 }, "invalid_upstream_grant"],
  ]) {
    const invalidMutation = await fetch(url, { method, headers: userHeaders, body: JSON.stringify(body) });
    assert.equal(invalidMutation.status, 400, `malformed admin mutation ${mutationId} is rejected`);
    assert.equal((await invalidMutation.json()).error.code, errorCode);
  }
  const policiesAfterInvalidRoots = await fetch(`${base}/v1/admin/policies`, { headers: userHeaders });
  assert.equal(policiesAfterInvalidRoots.status, 200);
  assert.deepEqual((await policiesAfterInvalidRoots.json()).policies.find((policy) => policy.policyId === "migrate"), migratePolicyBeforeInvalidRoots, "malformed legacy mutations do not partially update policy state");
  const grantsAfterInvalidRoots = await fetch(`${base}/v1/admin/upstream-grants`, { headers: userHeaders });
  assert.equal(grantsAfterInvalidRoots.status, 200);
  assert.equal((await grantsAfterInvalidRoots.json()).grants.some((grant) => grant.tokenRef === "invalid_root"), false, "malformed grant mutations do not create grant state");
  const proxyHeaders = { authorization: `Bearer ${proxyKey}`, "content-type": "application/json" };
  for (const [proxyMutationId, url, body] of [
    ["openai_null", `${base}/v1/chat/completions`, null],
    ["manifest_null", `${base}/v1/proxy/replicate/prediction`, null],
    ["manifest_method", `${base}/v1/proxy/replicate/prediction`, { method: 1 }],
    ["native_null", `${base}/v1/native/firecrawl/v2/scrape`, null],
  ]) {
    const invalidProxyBody = await fetch(url, { method: "POST", headers: { ...proxyHeaders, "x-request-id": `owned-${proxyMutationId}` }, body: JSON.stringify(body) });
    assert.equal(invalidProxyBody.status, 400, `malformed proxy request ${proxyMutationId} is rejected`);
    assert.equal(invalidProxyBody.headers.get("x-request-id"), `owned-${proxyMutationId}`);
    assert.ok(invalidProxyBody.headers.get("access-control-expose-headers").split(",").map((value) => value.trim()).includes("x-request-id"));
    assert.equal((await invalidProxyBody.json()).error.code, "invalid_request_body");
  }
  const usageAfterInvalidBodies = await fetch(`${base}/v1/usage`, { headers: { authorization: `Bearer ${proxyKey}` } });
  assert.equal(usageAfterInvalidBodies.status, 200);
  assert.equal((await usageAfterInvalidBodies.json()).budget.spentMicros, 0, "invalid JSON body shapes must not reserve budget");
  const callsBeforeRestrictedPool = upstreamCalls.length;
  const restrictedPool = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${restrictedKey}`, "content-type": "application/json" }, body: JSON.stringify({ model: "local/default", messages: [{ role: "user", content: "restricted pool" }] }) });
  assert.equal(restrictedPool.status, 503);
  assert.equal((await restrictedPool.json()).error.code, "upstream_grant_pool_unavailable");
  assert.equal(upstreamCalls.length, callsBeforeRestrictedPool, "an explicit empty eligibility list never falls back to the provider environment credential");
  for (const [tokenRef, credential, weight = 1] of [["rotate-a", "rotate-a", 1], ["rotate-b", "rotate-b", 5]]) {
    const stored = await fetch(`${base}/v1/admin/upstream-grants/policies/rotation/${tokenRef}`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ provider: "local-openai", kind: "api_key", priority: 10, weight, credential }) });
    assert.equal(stored.status, 200, JSON.stringify(await stored.clone().json()));
  }
  const rotationRequest = (correlationHeaders = {}) => fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${rotationKey}`, "content-type": "application/json", ...correlationHeaders }, body: JSON.stringify({ model: "local/default", messages: [{ role: "user", content: "rotate grant" }] }) });
  for (let index = 0; index < 4; index += 1) assert.equal((await rotationRequest()).status, 200);
  assert.deepEqual(rotationCalls, ["Bearer rotate-a", "Bearer rotate-b", "Bearer rotate-a", "Bearer rotate-b"], "round-robin selection is serialized by the authority");
  const submissionTicketResponse = await fetch(`${base}/v1/admin/pool-submission-tickets`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ scope: "policies", scopeId: "rotation", tokenRef: "rotate-ticket", provider: "local-openai", kind: "api_key", contributor: "local-e2e@example.com", priority: 10 }) });
  assert.equal(submissionTicketResponse.status, 201, await submissionTicketResponse.clone().text());
  const submissionTicket = await submissionTicketResponse.json();
  assert.match(submissionTicket.ticket.id, /^pst_/);
  assert.equal("secretSha256" in submissionTicket.ticket, false);
  const submissionUrl = new URL(submissionTicket.submissionUrl, base).toString();
  const wrongSubmission = await fetch(submissionUrl, { method: "POST", headers: { authorization: `Bearer ${rotationKey}`, "content-type": "application/json" }, body: JSON.stringify({ credential: "ticket-secret-sentinel" }) });
  assert.equal(wrongSubmission.status, 401, `normal ClawRouter credentials cannot submit provider secrets: ${submissionUrl} ${await wrongSubmission.clone().text()}`);
  const submittedGrant = await fetch(submissionUrl, { method: "POST", headers: { authorization: `Bearer ${submissionTicket.ticketToken}`, "content-type": "application/json" }, body: JSON.stringify({ credential: "ticket-secret-sentinel" }) });
  assert.equal(submittedGrant.status, 201, await submittedGrant.clone().text());
  const submittedReceipt = (await submittedGrant.json()).receipt;
  assert.equal(submittedReceipt.grantKey, "oauth/rotation/rotate-ticket");
  const repeatedSubmission = await fetch(submissionUrl, { method: "POST", headers: { authorization: `Bearer ${submissionTicket.ticketToken}`, "content-type": "application/json" }, body: JSON.stringify({ credential: "ticket-secret-sentinel" }) });
  assert.equal(repeatedSubmission.status, 200);
  assert.equal((await repeatedSubmission.json()).outcome, "already_consumed");
  const submittedGrantList = await fetch(`${base}/v1/admin/upstream-grants`, { headers: adminHeaders });
  const submittedGrantRow = (await submittedGrantList.json()).grants.find((item) => item.tokenRef === "rotate-ticket");
  assert.equal(submittedGrantRow.hasCredential, true);
  assert.equal(JSON.stringify(submittedGrantRow).includes("ticket-secret-sentinel"), false);
  assert.equal("credential" in submittedGrantRow, false);
  const ticketPolicy = await fetch(`${base}/v1/admin/policies/rotation`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ enabled: true, providers: ["local-openai"], tenantId: "default", tokenRole: "service", requestCostMicros: 1, retainRequestContent: false, grantRouting: { ...routingDefaults, strategy: "priority", eligibleGrants: { "local-openai": ["rotate-ticket"] } } }) });
  assert.equal(ticketPolicy.status, 200);
  assert.equal((await rotationRequest()).status, 200);
  assert.equal(rotationCalls.at(-1), "Bearer ticket-secret-sentinel", "a contributed credential is routable through its bound pool slot");
  const revokedSubmittedGrant = await fetch(`${base}/v1/admin/upstream-grants/policies/rotation/rotate-ticket/revoke`, { method: "POST", headers: adminHeaders });
  assert.equal(revokedSubmittedGrant.status, 200);
  const claudePolicy = await fetch(`${base}/v1/admin/policies/claude_pool`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ enabled: true, providers: ["anthropic"], tenantId: "default", tokenRole: "service", requestCostMicros: 1, retainRequestContent: false, grantRouting: { ...routingDefaults, strategy: "threshold", switchAtUsedPercent: 90, hysteresisPercent: 10 } }) });
  assert.equal(claudePolicy.status, 200, await claudePolicy.clone().text());
  const claudeTicketResponse = await fetch(`${base}/v1/admin/pool-submission-tickets`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ scope: "policies", scopeId: "claude_pool", tokenRef: "claude-maintainer-a", provider: "anthropic", kind: "subscription", contributor: "local-e2e@example.com" }) });
  assert.equal(claudeTicketResponse.status, 201, await claudeTicketResponse.clone().text());
  const claudeTicket = await claudeTicketResponse.json();
  assert.equal(claudeTicket.ticket.keepWarm, true, "Claude subscription tickets default keep-warm on");
  const coldClaudeTicketResponse = await fetch(`${base}/v1/admin/pool-submission-tickets`, { method: "POST", headers: adminHeaders, body: JSON.stringify({ scope: "policies", scopeId: "claude_pool", tokenRef: "claude-maintainer-cold", provider: "anthropic", kind: "subscription", keepWarm: false }) });
  assert.equal(coldClaudeTicketResponse.status, 201, await coldClaudeTicketResponse.clone().text());
  assert.equal((await coldClaudeTicketResponse.json()).ticket.keepWarm, false, "administrators can explicitly opt a Claude subscription out");
  const claudeSubmission = await fetch(new URL(claudeTicket.submissionUrl, base), { method: "POST", headers: { authorization: `Bearer ${claudeTicket.ticketToken}`, "content-type": "application/json" }, body: JSON.stringify({ accessToken: "claude-access-secret-sentinel", refreshToken: "claude-refresh-secret-sentinel", expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() }) });
  assert.equal(claudeSubmission.status, 201, await claudeSubmission.clone().text());
  const claudeGrantList = await fetch(`${base}/v1/admin/upstream-grants`, { headers: adminHeaders });
  const claudeGrant = (await claudeGrantList.json()).grants.find((item) => item.tokenRef === "claude-maintainer-a");
  assert.equal(claudeGrant.provider, "anthropic");
  assert.equal(claudeGrant.kind, "subscription");
  assert.equal(claudeGrant.hasAccessToken, true);
  assert.equal(claudeGrant.hasRefreshToken, true);
  assert.equal(claudeGrant.maintenance.keepWarm, true);
  assert.equal(claudeGrant.refreshConfigured, true);
  assert.equal(JSON.stringify(claudeGrant).includes("claude-access-secret-sentinel"), false);
  assert.equal(JSON.stringify(claudeGrant).includes("claude-refresh-secret-sentinel"), false);
  const revokedClaudeGrant = await fetch(`${base}/v1/admin/upstream-grants/policies/claude_pool/claude-maintainer-a/revoke`, { method: "POST", headers: adminHeaders });
  assert.equal(revokedClaudeGrant.status, 200);
  const directClaudeGrant = await fetch(`${base}/v1/admin/upstream-grants/policies/claude_pool/claude-direct`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ provider: "anthropic", kind: "subscription", accessToken: "claude-direct-secret-sentinel" }) });
  assert.equal(directClaudeGrant.status, 200, await directClaudeGrant.clone().text());
  assert.equal((await directClaudeGrant.json()).maintenance.keepWarm, true, "direct Claude subscription grants default keep-warm on");
  const revokedDirectClaudeGrant = await fetch(`${base}/v1/admin/upstream-grants/policies/claude_pool/claude-direct/revoke`, { method: "POST", headers: adminHeaders });
  assert.equal(revokedDirectClaudeGrant.status, 200);
  await waitUntil(async () => {
    const grants = await fetch(`${base}/v1/admin/upstream-grants`, { headers: adminHeaders });
    const rows = (await grants.json()).grants.filter((item) => item.scopeId === "rotation" && item.enabled);
    return rows.length === 2 && rows.every((item) => item.selectedCount === 2 && item.lastSelectedAt);
  }, "grant selection counters were not visible to administrators");
  const selectedGrantUpdate = await fetch(`${base}/v1/admin/upstream-grants/policies/rotation/rotate-a`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ provider: "local-openai", kind: "api_key", priority: 10, weight: 1, credential: "rotate-a", label: "updated" }) });
  assert.equal(selectedGrantUpdate.status, 200);
  assert.equal((await selectedGrantUpdate.json()).selectedCount, 2, "grant mutation responses preserve authority selection counters");
  const actionNamedGrant = await fetch(`${base}/v1/admin/upstream-grants/policies/migrate/quota-refresh`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ provider: "local-openai", kind: "api_key", credential: "action-named" }) });
  assert.equal(actionNamedGrant.status, 200, "action names remain valid three-segment grant references");
  const updateRotationPolicy = async (grantRouting) => {
    const response = await fetch(`${base}/v1/admin/policies/rotation`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ enabled: true, providers: ["local-openai"], tenantId: "default", tokenRole: "service", requestCostMicros: 1, retainRequestContent: false, grantRouting }) });
    assert.equal(response.status, 200, await response.clone().text());
  };
  await updateRotationPolicy({ ...routingDefaults, strategy: "least_used" });
  assert.equal((await rotationRequest()).status, 200);
  assert.equal((await rotationRequest()).status, 200);
  assert.deepEqual(rotationCalls.slice(-2), ["Bearer rotate-a", "Bearer rotate-b"], "least-used selection balances authority counters");
  await updateRotationPolicy({ ...routingDefaults, strategy: "weighted_random", stickiness: "session" });
  const stickyStart = rotationCalls.length;
  for (let index = 0; index < 3; index += 1) assert.equal((await rotationRequest({ "x-clawrouter-session-id": "session-alpha" })).status, 200);
  assert.equal(new Set(rotationCalls.slice(stickyStart)).size, 1, "canonical OpenClaw session stickiness is deterministic across requests");
  const fallbackStickyStart = rotationCalls.length;
  for (let index = 0; index < 3; index += 1) assert.equal((await rotationRequest({ "session-id": "codex-session-alpha" })).status, 200);
  assert.equal(new Set(rotationCalls.slice(fallbackStickyStart)).size, 1, "documented Codex session fallback remains deterministic");
  const precedenceStart = rotationCalls.length;
  for (let index = 0; index < 3; index += 1) assert.equal((await rotationRequest({ "x-clawrouter-session-id": "canonical-wins", "session-id": `ignored-fallback-${index}` })).status, 200);
  assert.equal(new Set(rotationCalls.slice(precedenceStart)).size, 1, "canonical session id takes precedence over changing native fallbacks");
  for (const [requestId, sessionId] of [["unsafe-session", "bad session"], ["oversized-session", "x".repeat(257)]]) {
    const callsBeforeInvalidSession = rotationCalls.length;
    const invalidSession = await rotationRequest({ "x-request-id": requestId, "x-clawrouter-session-id": sessionId });
    assert.equal(invalidSession.status, 400);
    assert.equal(invalidSession.headers.get("x-request-id"), requestId);
    assert.equal((await invalidSession.json()).error.code, "invalid_attribution_id");
    assert.equal(rotationCalls.length, callsBeforeInvalidSession, "unsafe session metadata is rejected before the upstream call");
  }
  await updateRotationPolicy({ ...routingDefaults, strategy: "priority", eligibleGrants: { "local-openai": ["rotate-b"] } });
  assert.equal((await rotationRequest()).status, 200);
  assert.equal(rotationCalls.at(-1), "Bearer rotate-b", "policy eligibility restricts the grant pool");
  const freshOnly = await fetch(`${base}/v1/admin/upstream-grants/policies/rotation/rotate-c`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ provider: "local-openai", kind: "api_key", priority: 10, credential: "rotate-c" }) });
  assert.equal(freshOnly.status, 200);
  await updateRotationPolicy({ ...routingDefaults, strategy: "priority", staleState: "deny", eligibleGrants: { "local-openai": ["rotate-c"] } });
  const staleClosed = await rotationRequest();
  assert.equal(staleClosed.status, 503);
  assert.equal((await staleClosed.json()).error.code, "upstream_grant_pool_unavailable", "fail-closed stale state rejects an unobserved grant");
  await updateRotationPolicy({ ...routingDefaults, strategy: "priority", eligibleGrants: { "local-openai": ["rotate-b"] } });
  const attributed = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${rotationKey}`,
      "content-type": "application/json",
      "x-request-id": "fakeco-observability-contract",
      traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
      "x-clawrouter-session-id": "session-fakeco",
      "session-id": "ignored-session-fallback",
      "x-clawrouter-agent-id": "openclaw/gateway",
      "x-claude-code-agent-id": "ignored-native-agent",
      "x-clawrouter-parent-agent-id": "crabhelm/tenant",
      "x-claude-code-parent-agent-id": "ignored-native-parent",
      "x-clawrouter-project-id": "fakeco",
      "x-clawrouter-client": "crabhelm",
    },
    body: JSON.stringify({ model: "local/default", messages: [{ role: "user", content: "private prompt sentinel" }], tools: [{ type: "function", function: { name: "lookup", description: "private tool sentinel" } }] }),
  });
  assert.equal(attributed.status, 200);
  assert.equal(attributed.headers.get("x-request-id"), "fakeco-observability-contract");
  assert.ok(attributed.headers.get("access-control-expose-headers").split(",").map((value) => value.trim()).includes("x-request-id"));
  assert.equal(attributed.headers.get("x-clawrouter-content-retention"), "off");
  let attributedEvent;
  await waitUntil(async () => {
    const response = await fetch(`${base}/v1/usage`, { headers: { authorization: `Bearer ${rotationKey}` } });
    attributedEvent = (await response.json()).usage.events.find((event) => event.request_id === "fakeco-observability-contract");
    return Boolean(attributedEvent);
  }, "attributed usage event was not visible");
  assert.deepEqual(
    {
      session: attributedEvent.session_id,
      agent: attributedEvent.agent_id,
      parent: attributedEvent.parent_agent_id,
      project: attributedEvent.project_id,
      client: attributedEvent.client,
      trace: attributedEvent.trace_id,
      span: attributedEvent.span_id,
      retained: attributedEvent.content_retained,
      contentRef: attributedEvent.content_ref,
    },
    {
      session: "session-fakeco",
      agent: "openclaw/gateway",
      parent: "crabhelm/tenant",
      project: "fakeco",
      client: "crabhelm",
      trace: "4bf92f3577b34da6a3ce929d0e0e4736",
      span: "00f067aa0ba902b7",
      retained: false,
      contentRef: null,
    },
  );
  const { request_format: reportedFormat, ...attributedMetadata } = attributedEvent;
  assert.equal(reportedFormat, "openai.chat_completions");
  assert.doesNotMatch(JSON.stringify(attributedMetadata), /private prompt sentinel|private tool sentinel|messages|completion|rotation123|clawrouter-live/i);
  const invalidTrace = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${rotationKey}`,
      "content-type": "application/json",
      traceparent: "00-00000000000000000000000000000000-00f067aa0ba902b7-01",
      "session-id": "codex-fallback-session",
    },
    body: JSON.stringify({ model: "local/default", messages: [{ role: "user", content: "invalid trace private sentinel" }] }),
  });
  assert.equal(invalidTrace.status, 200);
  const invalidTraceRequestId = invalidTrace.headers.get("x-request-id");
  assert.match(invalidTraceRequestId, /^req_[a-f0-9]{32}$/);
  let invalidTraceEvent;
  await waitUntil(async () => {
    const response = await fetch(`${base}/v1/usage`, { headers: { authorization: `Bearer ${rotationKey}` } });
    invalidTraceEvent = (await response.json()).usage.events.find((event) => event.request_id === invalidTraceRequestId);
    return Boolean(invalidTraceEvent);
  }, "invalid trace usage event was not visible");
  assert.deepEqual(
    {
      request: invalidTraceEvent.request_id,
      trace: invalidTraceEvent.trace_id,
      span: invalidTraceEvent.span_id,
      session: invalidTraceEvent.session_id,
      retained: invalidTraceEvent.content_retained,
      contentRef: invalidTraceEvent.content_ref,
    },
    {
      request: invalidTraceRequestId,
      trace: null,
      span: null,
      session: "codex-fallback-session",
      retained: false,
      contentRef: null,
    },
  );
  const { request_format: invalidTraceFormat, ...invalidTraceMetadata } = invalidTraceEvent;
  assert.equal(invalidTraceFormat, "openai.chat_completions");
  assert.doesNotMatch(JSON.stringify(invalidTraceMetadata), /invalid trace private sentinel|messages|completion|rotation123|clawrouter-live/i);
  for (const [tokenRef, credential] of [["no-fail-a", "no-fail-primary"], ["no-fail-b", "no-fail-backup"]]) {
    const stored = await fetch(`${base}/v1/admin/upstream-grants/policies/no_failover/${tokenRef}`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ provider: "local-openai", kind: "api_key", priority: 10, credential }) });
    assert.equal(stored.status, 200);
  }
  const noFailoverResponse = await fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${noFailoverKey}`, "content-type": "application/json" }, body: JSON.stringify({ model: "local/default", messages: [{ role: "user", content: "do not retry" }] }) });
  assert.equal(noFailoverResponse.status, 429);
  assert.deepEqual(noFailoverCalls, ["Bearer no-fail-primary"], "policy-disabled failover performs one upstream attempt");
  for (const [tokenRef, credential] of [["local-a-primary", "rate-limited"], ["local-b-backup", "healthy"]]) {
    const stored = await fetch(`${base}/v1/admin/upstream-grants/policies/failover/${tokenRef}`, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ provider: "local-openai", kind: "api_key", priority: 10, credential }) });
    assert.equal(stored.status, 200, JSON.stringify(await stored.clone().json()));
  }
  const failoverRequest = () => fetch(`${base}/v1/chat/completions`, { method: "POST", headers: { authorization: `Bearer ${failoverKey}`, "content-type": "application/json" }, body: JSON.stringify({ model: "local/default", messages: [{ role: "user", content: "route around quota" }] }) });
  const failedOver = await failoverRequest();
  assert.equal(failedOver.status, 200, JSON.stringify(await failedOver.clone().json()));
  assert.equal(failedOver.headers.get("x-clawrouter-grant-failover"), "1");
  assert.deepEqual(failoverCalls, ["Bearer rate-limited", "Bearer healthy"]);
  await waitUntil(async () => {
    const grants = await fetch(`${base}/v1/admin/upstream-grants`, { headers: adminHeaders });
    const primary = (await grants.json()).grants.find((item) => item.tokenRef === "local-a-primary");
    return primary?.quotaStatus === "cooldown" && primary.lastProviderSignal === "rate_limited" && primary.quotaWindows[0]?.remaining === 0;
  }, "rate-limited grant state was not visible to administrators");
  const routedAround = await failoverRequest();
  assert.equal(routedAround.status, 200);
  assert.equal(routedAround.headers.get("x-clawrouter-grant-failover"), null);
  assert.deepEqual(failoverCalls, ["Bearer rate-limited", "Bearer healthy", "Bearer healthy"], "cooldown state skips the exhausted grant on the next request");
  const callsBeforeUnavailablePool = upstreamCalls.length;
  const revokedBackup = await fetch(`${base}/v1/admin/upstream-grants/policies/failover/local-b-backup/revoke`, { method: "POST", headers: adminHeaders });
  assert.equal(revokedBackup.status, 200);
  // The only remaining grant is cooling from the upstream 429 (retry-after: 120),
  // so the pool answers 429 with ClawRouter's own re-admission time.
  const unavailablePool = await failoverRequest();
  assert.equal(unavailablePool.status, 429);
  const poolRetryAfter = Number(unavailablePool.headers.get("retry-after"));
  assert.ok(Number.isInteger(poolRetryAfter) && poolRetryAfter >= 1 && poolRetryAfter <= 120, `cooling pool Retry-After ${unavailablePool.headers.get("retry-after")}`);
  assert.equal((await unavailablePool.json()).error.code, "upstream_grant_pool_unavailable");
  assert.equal(upstreamCalls.length, callsBeforeUnavailablePool, "cooled scoped grants never fall through to an unscoped provider credential");
  const budgetedConnectionUrl = `${base}/v1/admin/connections/local-openai`;
  const budgetedConnection = await fetch(budgetedConnectionUrl, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ monthlyBudgetMicros: 1 }) });
  assert.equal(budgetedConnection.status, 200);
  assert.deepEqual(await budgetedConnection.json(), { providerId: "local-openai", enabled: true, label: null, monthlyBudgetMicros: 1 });
  assert.equal((await rotationRequest()).status, 200, "a request within the provider budget succeeds");
  const providerBudgetExhausted = await rotationRequest();
  assert.equal(providerBudgetExhausted.status, 402);
  assert.equal((await providerBudgetExhausted.json()).error.code, "provider_budget_exhausted");
  const connectionsAfterProviderSpend = await fetch(`${base}/v1/admin/connections`, { headers: adminHeaders });
  assert.equal(connectionsAfterProviderSpend.status, 200);
  assert.deepEqual((await connectionsAfterProviderSpend.json()).connections.find((connection) => connection.providerId === "local-openai"), { providerId: "local-openai", enabled: true, label: null, monthlyBudgetMicros: 1, spentMicros: 1, remainingMicros: 0 });
  const unmeteredConnection = await fetch(budgetedConnectionUrl, { method: "PUT", headers: adminHeaders, body: JSON.stringify({ monthlyBudgetMicros: null }) });
  assert.equal(unmeteredConnection.status, 200);
  assert.deepEqual(await unmeteredConnection.json(), { providerId: "local-openai", enabled: true, label: null, monthlyBudgetMicros: null });
  assert.equal((await rotationRequest()).status, 200, "clearing the provider budget restores requests");
  assert.doesNotMatch(output, /private prompt sentinel|private tool sentinel|invalid trace private sentinel|secret_1234|rotation123/i, "Worker logs remain metadata-only");
  const binary = await fetch(`${base}/v1/chat/completions`, {
    method: "POST", headers: { authorization: `Bearer ${rotationKey}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "local/default", messages: [{ role: "user", content: "synthetic binary response" }] }),
  });
  assert.equal(binary.status, 200);
  assert.equal(binary.headers.get("content-type"), "application/octet-stream");
  assert.deepEqual(new Uint8Array(await binary.arrayBuffer()), Uint8Array.from({ length: 65536 }, (_, index) => index % 256));
  console.log(`local Worker smoke passed on ${base}`);
  if (process.env.CLAWROUTER_E2E_HOLD_FILE) {
    writeFileSync(process.env.CLAWROUTER_E2E_HOLD_FILE, `${JSON.stringify({ base, adminToken, rotationKey, noFailoverKey })}\n`, { mode: 0o600 });
    console.log("local Worker held for external behavior validation");
    await new Promise((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  }
} catch (error) {
  throw new Error(`${error instanceof Error ? error.message : String(error)}\nwrangler output:\n${output}`, { cause: error });
} finally {
  const exited = waitForChildExit(child);
  child.kill("SIGTERM");
  await exited;
  upstreamServer.closeAllConnections();
  await new Promise((resolve) => upstreamServer.close(resolve));
  rmSync(config, { force: true });
  rmSync(persistence, { recursive: true, force: true });
}

async function json(url) { const response = await fetch(url); assert.equal(response.status, 200, `${url} returned ${response.status}`); return response.json(); }
async function waitUntil(predicate, message) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(message);
}
async function waitUntilReady(url) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`wrangler exited with ${child.exitCode}`);
    try { if ((await fetch(url)).ok) return; } catch { /* startup */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("wrangler local server did not become ready");
}
function availablePort() { return new Promise((resolve, reject) => { const server = createTcpServer(); server.once("error", reject); server.listen(0, "127.0.0.1", () => { const address = server.address(); server.close(() => resolve(address.port)); }); }); }
function sha256(value) { return createHash("sha256").update(value).digest("hex"); }
function putLocalKv(key, value) { seedRecords.push({ key, value: JSON.stringify(value) }); }
function seedLocalKv() {
  const file = `${persistence}/seed.json`;
  try {
    writeFileSync(file, JSON.stringify(seedRecords));
    execFileSync("pnpm", ["exec", "wrangler", "kv", "bulk", "put", file, "--binding", "POLICY_KV", "--local", "--persist-to", persistence, "--config", config], { cwd: process.cwd(), env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdio: "ignore" });
  } catch (error) {
    rmSync(config, { force: true });
    rmSync(persistence, { recursive: true, force: true });
    throw error;
  } finally { rmSync(file, { force: true }); }
}
