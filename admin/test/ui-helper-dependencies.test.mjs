import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "vite";

async function loadHeadlessModule(name) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const bundle = await build({
    root, configFile: false, publicDir: false, logLevel: "error",
    build: { write: false, ssr: true, minify: false, rollupOptions: {
      input: root + "src/" + name + ".ts",
    } },
  });
  const chunk = bundle.output.find((entry) => entry.type === "chunk" && entry.isEntry);
  assert.ok(chunk);
  for (const id of Object.keys(chunk.modules)) {
    assert.doesNotMatch(id, /\/(?:components\.tsx|ui-config\.ts|dashboard-fetch\.ts|shared\/fetch-timeout\.ts|node_modules\/react\/)/);
  }
  assert.ok(!chunk.imports.some((id) => id === "react" || id.startsWith("react/")));
  return import("data:text/javascript;base64," + Buffer.from(chunk.code).toString("base64"));
}

test("plain UI helpers load without React components or browser initialization", async () => {
  const helpers = await loadHeadlessModule("ui-helpers");
  assert.equal(helpers.formatCount(1234), "1,234");
  const providers = [
    { id: "search", display_name: "Search", service_kind: "search", capabilities: [] },
    { id: "model", display_name: "Model", service_kind: "model_provider", capabilities: [] },
    { id: "gateway", display_name: "Gateway", service_kind: "gateway_platform", capabilities: [] },
  ];
  assert.deepEqual(helpers.groupedProviders(providers, "").map((group) => group.kind), ["gateway_platform", "model_provider", "search"]);
});

test("Catalog only hands off an exact proxy model the Playground preset can represent", async () => {
  const { catalogPlaygroundTarget } = await loadHeadlessModule("ui-helpers");
  const id = "fixture/embedding", service = { provider: "fixture", modelIds: [] };
  const route = { provider: "fixture", route: "/v1/proxy/fixture/embed", endpoint: "embed", methods: ["POST"], models: [{ id }] };
  const target = catalogPlaygroundTarget(service, id, [], [{ ...route, requestFormat: "openai.embeddings" }]);
  assert.equal(target.matchedModel, id);
  assert.equal(target.preset.mode, "service");
  assert.equal(JSON.parse(target.preset.servicePayload).model, id);
  assert.equal(catalogPlaygroundTarget(service, id, [], [route]).preset, null);
});

test("Catalog never resumes a service body for a different model on the same route", async () => {
  const { applyCatalogPlaygroundPreset, catalogPlaygroundTarget } = await loadHeadlessModule("ui-helpers");
  const models = [{ id: "fixture/a" }, { id: "fixture/b" }];
  const route = { provider: "fixture", route: "/v1/proxy/fixture/embed", endpoint: "embed", methods: ["POST"], requestFormat: "openai.embeddings", models };
  const target = id => catalogPlaygroundTarget({ provider: "fixture", modelIds: [] }, id, [], [route]).preset;
  const a = target(models[0].id), b = target(models[1].id);
  const edited = { ...a, servicePayload: JSON.stringify({ model: models[0].id, input: "Field notes" }) };
  assert.deepEqual(applyCatalogPlaygroundPreset(edited, a, route), edited);
  assert.deepEqual(applyCatalogPlaygroundPreset(edited, b, route), b);
});

test("Catalog conversation paths select a capable model from the inspected provider only", async () => {
  const { catalogPlaygroundTarget } = await loadHeadlessModule("ui-helpers");
  const chat = "/v1/chat/completions", responses = "/v1/responses";
  const service = { provider: "studio", modelIds: [], surfaces: [chat, responses] };
  const models = [
    { id: "other/respond", provider: "other", capabilities: ["llm.responses"] },
    { id: "studio/chat", provider: "studio", capabilities: ["llm.chat"] },
    { id: "studio/respond", provider: "studio", capabilities: ["llm.responses"] },
  ];
  const preset = (query, inventory = models, inspected = service) => catalogPlaygroundTarget(inspected, query, inventory, []).preset;
  assert.deepEqual(preset(responses), { mode: "model", model: "studio/respond", endpoint: responses });
  assert.deepEqual(preset(chat), { mode: "model", model: "studio/chat", endpoint: chat });
  assert.equal(preset(responses, models.slice(0, 2)), null);
  // A fragment or a path belonging only to another service does not override the normal handoff.
  const normal = { mode: "model", model: "studio/chat" };
  assert.deepEqual(preset("/v1/resp"), normal);
  assert.deepEqual(preset(responses, models.slice(0, 2), { ...service, surfaces: [chat] }), normal);
});

test("demo data owns its configuration without importing browser initialization", async () => {
  const { demoData } = await loadHeadlessModule("demo-data");
  const data = demoData();
  assert.deepEqual(data.connections.filter((connection) => !connection.enabled).map((connection) => connection.providerId).sort(), ["aws-bedrock", "cloudflare-ai-gateway"]);
  assert.equal(data.entitlements.providers.find((provider) => provider.provider === "azure-openai").readiness.status, "missing_config");
});

test("user demo projection keeps the selected user's presentation separate", async () => {
  const { demoData, projectUserDemo } = await loadHeadlessModule("demo-data");
  const data = demoData(), original = JSON.stringify(data);
  const user = data.users.find((candidate) => candidate.email === "research@example.com");
  const personal = projectUserDemo(data, user);
  assert.equal(personal.entitlements.session.email, user.email);
  assert.deepEqual(personal.policyIds, ["user_research"]);
  assert.deepEqual(personal.credentials.map((credential) => credential.credentialId), ["research_notebook"]);
  assert.deepEqual(personal.entitlements.providers.filter((provider) => provider.allowed).map((provider) => provider.provider).sort(), ["google-gemini", "openai", "tavily"]);
  assert.equal(JSON.stringify(data), original);
});

test("demo timelines preserve scoped totals and UTC days", async (t) => {
  const now = Date.UTC(2026, 5, 24, 18), dayMs = 86_400_000;
  t.mock.method(Date, "now", () => now);
  const { demoData, projectUserDemo } = await loadHeadlessModule("demo-data");
  const data = demoData();
  const sparse = structuredClone(data);
  for (const provider of sparse.usage.providers) {
    Object.assign(provider, { requestCount: 10, successCount: 9, errorCount: 1, totalTokens: 100, actualCostMicros: 500, unpricedRequestCount: 3 });
  }
  const empty = structuredClone(data);
  for (const provider of empty.usage.providers) {
    Object.assign(provider, { requestCount: 0, successCount: 0, errorCount: 0, totalTokens: 0, actualCostMicros: 0, unpricedRequestCount: 0 });
  }
  const snapshots = [data.usage, ...[data, sparse, empty].flatMap((source) => source.users.map((user) => projectUserDemo(source, user).usage))];
  for (const { summary, daily } of snapshots) {
    assert.equal(daily.length, 30);
    assert.deepEqual(daily.map((point) => point.dayStartMs), Array.from({ length: 30 }, (_, index) => Math.floor(now / dayMs) * dayMs - (29 - index) * dayMs));
    for (const field of ["requestCount", "successCount", "errorCount", "totalTokens", "actualCostMicros", "unpricedRequestCount"]) {
      assert.equal(daily.reduce((total, point) => total + point[field], 0), summary[field] ?? 0, field);
    }
  }
});

test("default configuration loads without browser globals or theme initialization", async () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const modules = new Set();
  const bundle = await build({
    root, configFile: false, publicDir: false, logLevel: "error",
    plugins: [{ name: "headless-config", moduleParsed(info) { modules.add(info.id); } }],
    build: { write: false, ssr: true, minify: false, rollupOptions: { input: root + "src/ui-config.ts" } },
  });
  assert.ok(!modules.has(root + "src/theme.ts"));
  const entry = bundle.output.find(value => value.type === "chunk" && value.isEntry);
  const config = await import("data:text/javascript;base64," + Buffer.from(entry.code).toString("base64"));
  assert.equal(config.emptySession.authenticated, false);
  assert.ok(config.demo.providers.length > 0);
  assert.equal(config.viewPaths.home, "/dashboard/home");
});

test("Catalog finds declared manifest model IDs without making them unified models or changing handoff", async () => {
  const { serviceItems, matchesServiceQuery, catalogPlaygroundTarget } = await loadHeadlessModule("ui-helpers");
  const model = (id) => ({ id, capabilities: ["llm.chat"], endpoints: ["/v1/chat/completions"] });
  const proxy = (provider, endpoint, models) => ({ provider, endpoint, route: "/v1/proxy/" + provider + "/" + endpoint, methods: ["POST"], models });
  const late = "media/speech-21", chat = model("mixed/chat");
  const routes = {
    openaiCompatible: [{ provider: "mixed", endpoints: ["/v1/chat/completions"], models: [chat] }],
    manifestProxy: [proxy("speech", "list"), proxy("speech", "voice", [model(late)]), proxy("speech", "stream", [model(late)]),
      { ...proxy("mixed", "speak", [model("mixed/voice")]), sampleModel: "invented/example" }],
  };
  const access = new Map([["speech", { provider: "speech", allowed: false, policies: ["policy-only-reference"] }],
    ["entitlement-only", { provider: "entitlement-only", allowed: true, policies: [] }]]);
  const services = serviceItems([], routes, {}, access);
  const matching = (query) => services.filter(service => matchesServiceQuery(service, query)).map(service => service.provider);
  assert.deepEqual(matching("  MEDIA/SPEECH-21  "), ["speech"]);
  assert.deepEqual(matching("mixed/voice"), ["mixed"]);
  assert.deepEqual(matching("mixed/chat"), ["mixed"]);
  for (const absent of ["speech/default", "invented/example", "entitlement-only", "policy-only-reference"]) assert.deepEqual(matching(absent), []);
  const speech = services.find(service => service.provider === "speech");
  assert.equal(speech.access.allowed, false);
  assert.equal(speech.models, 0);
  assert.deepEqual(speech.modelIds, []);
  const mixed = services.find(service => service.provider === "mixed");
  assert.deepEqual(mixed.modelIds, [chat.id]);
  // Search can identify a mixed provider's proxy model; the conversation picker still defaults to its chat model.
  assert.deepEqual(catalogPlaygroundTarget(mixed, "mixed/voice", [{ ...chat, provider: "mixed" }], routes.manifestProxy),
    { matchedModel: undefined, preset: { mode: "model", model: "mixed/chat" } });
});

test("service search matches only published route paths", async () => {
  const { serviceItems, matchesServiceQuery } = await loadHeadlessModule("ui-helpers");
  const providers = ["first", "second", "unrouted"].map((id) => ({ id, display_name: id, capabilities: [] }));
  const services = serviceItems(providers, {
    openaiCompatible: [{ provider: "first", endpoints: ["/v1/embeddings"], models: [] }],
    manifestProxy: ["first", "second"].map((id) => ({ provider: id, route: `/v1/proxy/${id}/extract`, methods: ["POST"] })),
  });
  const matches = (query) => services.filter((service) => matchesServiceQuery(service, query)).map((service) => service.provider);
  assert.equal(services.find((service) => service.provider === "unrouted").route, "");
  assert.deepEqual(matches("  /V1/PROXY/SECOND/EXTRACT  "), ["second"]);
  assert.deepEqual(matches("/v1/embeddings"), ["first"]);
  assert.deepEqual(matches("/v1/proxy"), ["first", "second"]);
  assert.deepEqual(matches("/v1/proxy/unrouted/extract"), []);
});
