import { perRequestAuthority } from "./typescript-setup.mjs";
perRequestAuthority();
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../../scripts/provider-compiler.mjs";
import { sqlBudgetNamespace } from "./sql-budget-namespace.mjs";
import { proxyKey, usageEnv } from "./usage-budget-fixture.mjs";

const { default: handler } = await import("../index.ts");
const { providerById, routeCatalog } = await import("../provider-catalog.ts");
const { validateMiniMaxH3ImageRequest, miniMaxH3ImageModels, isMiniMaxH3ImageModel, isMiniMaxH3ImageFormat } = await import("../minimax-h3-images.ts");
const { validateSelectedInput } = await import("../proxy-selection.ts");
const { actualModelCost, estimateModelCost, requestPricingGap } = await import("../pricing.ts");
const { estimateCost, accountingReceipt } = await import("../proxy-accounting.ts");
const { validateBudgetReservation } = await import("../accounting.ts");
const { observeUsage } = await import("../proxy-response.ts");
const { HttpOperation } = await import("../http-operation.ts");
const { grantSupports } = await import("../grant-compatibility.ts");
const { shouldFailoverGrant } = await import("../grant-quota.ts");

const manifestYaml = parse(readFileSync(new URL("../../providers/minimax.provider.yaml", import.meta.url), "utf8"));
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9i0AAAAASUVORK5CYII=";
const jpeg = "data:image/jpeg;base64,/9j//gAPTGF2YzYzLjEuMTAyAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAGcAAQEAAAAAAAAAAAAAAAAAAAMHAQEBAQAAAAAAAAAAAAAAAAACBAcQAAICAgIDAQAAAAAAAAAAAAIBAwUGBAARdrQ3BxEAAgICAgEFAQEAAAAAAAAAAwIBBAUGAAcRtXaycyI3NP/AABEIAAIAAgMBEgACEgADEgD/2gAMAwEAAhEDEQA/AKFgFVVz4JiksujpyySUNOckh68RmZlowsiIiBsiJvttvtvj/nfz/EfHqX0IOZD2eYtLsrdqtUj1gA2bPBAALSIIRDyVhUGMaTCIiLEKiLEQsR4iOHtj+p757q2H1Szxrr+ByCxcuYnG27VmIsWbNinXMewYv7IYxSDZyEI8yzu8yzNMzM+eWUf8Vb6BfCOf/9k=";
const webp = "data:image/webp;base64,UklGRmgAAABXRUJQVlA4WAoAAAAQAAAAAQAAAQAAQUxQSAUAAAAA/4D//wBWUDggPAAAAPABAJ0BKgIAAgABQCYlkAJ0ugADCPePcAD+68fy0Z8T/GL/+rQ3mHY2QAs0MmFD/FtI6FMh+1MEkZOQAA==";

const nativeGen = "/v1/native/minimax/v1/images/generations";
const nativeEdit = "/v1/native/minimax/v1/images/edits";
const manifestGen = "/v1/proxy/minimax/images_generations";
const manifestEdit = "/v1/proxy/minimax/images_edits";

const genInput = (model = "MiniMax-H3-Image", extra = {}) => ({
  model,
  prompt: "A minimalist ceramic teapot on linen",
  response_format: "b64_json",
  ...extra,
});
const editInput = (model = "MiniMax-H3-Image", extra = {}) => ({
  model,
  prompt: "Replace the background with warm afternoon light",
  images: [{ image_url: png }],
  response_format: "b64_json",
  ...extra,
});

function fixture(t, options = {}) {
  const env = usageEnv([], { provider: "minimax", limit: 20_000_000, fixedCost: 700, ...options });
  env.BUDGET_LEDGER = sqlBudgetNamespace(t);
  env.MINIMAX_API_KEY = "synthetic-minimax-h3-key";
  const events = [], pending = [], retained = [];
  env.USAGE_QUEUE = { send: async event => events.push(event) };
  env.CONTENT_ARCHIVE = { put: async (_key, value) => retained.push(value) };
  const call = (path, body, extra = {}) => {
    const isManifest = path.includes("/proxy/");
    const payload = isManifest && !extra.rawBody ? { body } : body;
    return handler.fetch(new Request("https://router.example" + path, {
      method: extra.method ?? "POST",
      signal: extra.signal,
      headers: { authorization: "Bearer " + proxyKey(), "content-type": "application/json", ...extra.headers },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), env, { waitUntil: promise => pending.push(promise) });
  };
  return { env, events, pending, retained, call };
}

test("MiniMax H3 image manifest compiles both endpoints and finite unpriced models alongside Chat", () => {
  const compiled = compileProviderSnapshot([manifestYaml]);
  const provider = compiled.providers[0];
  assert.equal(provider.id, "minimax");
  assert.equal(provider.base_urls.default, "https://api.minimax.io");

  const gen = provider.endpoints.find(e => e.id === "images_generations");
  const edit = provider.endpoints.find(e => e.id === "images_edits");
  assert.ok(gen && edit);
  assert.equal(gen.method, "POST");
  assert.equal(gen.path, "/v1/images/generations");
  assert.equal(gen.request_format, "minimax.h3_images_generations");
  assert.equal(gen.response_format, "minimax.h3_images");
  assert.equal(gen.native_proxy, true);
  assert.equal(gen.streaming, null);
  assert.equal(gen.timeout_ms, 600000);

  assert.equal(edit.method, "POST");
  assert.equal(edit.path, "/v1/images/edits");
  assert.equal(edit.request_format, "minimax.h3_images_edits");
  assert.equal(edit.response_format, "minimax.h3_images");
  assert.equal(edit.native_proxy, true);
  assert.equal(edit.streaming, null);
  assert.equal(edit.timeout_ms, 600000);

  for (const upstream of miniMaxH3ImageModels) {
    assert.equal(isMiniMaxH3ImageModel(upstream), true);
    const id = `minimax/${upstream}`;
    const model = provider.models.find(m => m.id === id);
    assert.ok(model);
    assert.equal(model.upstream, upstream);
    assert.deepEqual(model.capabilities, ["image.generate"]);
    assert.equal(model.pricing, null);
    assert.equal(model.pricing_ref, null);
    assert.equal(compiled.model_index[id].provider, "minimax");
    assert.equal(compiled.model_index[id].pricing, null);
  }
  assert.equal(isMiniMaxH3ImageModel("image-01"), false);
  assert.equal(isMiniMaxH3ImageModel("MiniMax-M3"), false);
  assert.equal(isMiniMaxH3ImageFormat("minimax.h3_images_generations"), true);
  assert.equal(isMiniMaxH3ImageFormat("minimax.h3_images_edits"), true);
  assert.equal(isMiniMaxH3ImageFormat("minimax.images"), false);

  const catalog = routeCatalog();
  for (const endpointId of ["images_generations", "images_edits"]) {
    const entry = catalog.manifestProxy.find(row => row.provider === "minimax" && row.endpoint === endpointId);
    assert.ok(entry);
    assert.equal(entry.route, `/v1/proxy/minimax/${endpointId}`);
    assert.deepEqual(entry.models.map(m => m.id), ["minimax/MiniMax-H3-Image", "minimax/MiniMax-H3-Image-Highspeed"]);
    assert.equal(entry.streaming, false);
  }
  const openaiCompat = catalog.openaiCompatible.find(row => row.provider === "minimax");
  assert.deepEqual(openaiCompat.endpoints, ["/v1/chat/completions"]);
});

test("schema and compiler reject malformed MiniMax H3 image declarations", () => {
  const mutations = [
    m => { m.id = "minimax-other"; },
    m => { m.baseUrls.default = "https://api.minimaxi.com"; },
    m => { m.baseUrls.cn = "https://api.minimaxi.com"; },
    m => { m.auth.schemes[0].format = "Token ${secret}"; },
    m => { m.auth.schemes[0].required = false; },
    m => { m.auth.grantTransports = { api_key: { headers: { Authorization: "synthetic" } } }; },
    m => { m.adapter.injectHeaders = { "X-Extra": "1" }; },
    m => { m.adapter.injectQuery = { region: "cn" }; },
    m => { m.adapter.passthroughHeaders = ["X-Custom"]; },
    m => { m.adapter.requestTransforms = { renameFields: [{ from: "a", to: "b" }] }; },
    m => { m.routing.baseUrlParam = "base"; },
    m => { m.endpoints.images_generations.method = "GET"; },
    m => { m.endpoints.images_generations.nativeProxy = false; },
    m => { m.endpoints.images_generations.path = "/v1/images/edits"; },
    m => { m.endpoints.images_edits.path = "/v1/images/generations"; },
    m => { m.endpoints.images_generations.responseFormat = "openai.images_generations"; },
    m => { m.endpoints.images_generations.streaming = "sse"; },
    m => { m.endpoints.images_generations.modelPassthrough = {}; },
    m => { m.endpoints.images_generations.query = { foo: "bar" }; },
    m => { m.endpoints.images_generations.requestHeaders = ["X-Test"]; },
    m => { m.endpoints.images_generations.pathParams = ["model"]; },
    m => { m.endpoints.images_generations.auth = "none"; },
    m => { m.endpoints.images_generations.upstreamPath = "/v1/images/generations"; },
    m => { m.endpoints.images_generations.headers = { Authorization: "Bearer bad" }; },
    m => { m.endpoints.images_extra = { ...m.endpoints.images_generations }; m.capabilities.push({ id: "image.generate", endpoint: "images_extra", methods: ["POST"] }); },
    m => { m.capabilities.find(c => c.endpoint === "images_edits").id = "image.edit"; },
    m => { m.capabilities.find(c => c.endpoint === "images_edits").methods = ["GET"]; },
    m => { m.models.entries.find(e => e.upstream === "MiniMax-H3-Image").upstream = "MiniMax-H3-Image-Pro"; },
    m => { m.models.entries.find(e => e.upstream === "MiniMax-H3-Image").id = "other/MiniMax-H3-Image"; },
    m => { m.models.entries.find(e => e.upstream === "MiniMax-H3-Image").capabilities = ["image.generate", "llm.chat"]; },
    m => { m.models.entries.find(e => e.upstream === "MiniMax-H3-Image").pricingRef = "fake-ref"; },
    m => { m.models.entries.find(e => e.upstream === "MiniMax-H3-Image").pricing = structuredClone(m.models.entries[0].pricing); },
    m => { m.models.entries = m.models.entries.filter(e => !e.capabilities.includes("image.generate")); },
  ];
  for (const mutate of mutations) {
    const copy = structuredClone(manifestYaml);
    mutate(copy);
    assert.throws(() => compileProviderSnapshot([copy]), /MiniMax H3 images|invalid manifest|missing capability|supported endpoint/, String(mutate));
  }
});

test("validateMiniMaxH3ImageRequest enforces generate and edit contracts strictly", () => {
  for (const model of miniMaxH3ImageModels) {
    validateMiniMaxH3ImageRequest("generate", genInput(model), model);
    const paddedPrompt = `  \n${"😀".repeat(32000)}\t  `;
    const paddedGen = genInput(model, {
      prompt: paddedPrompt,
      n: 10,
      size: "auto",
      aspect_ratio: "16:9",
      area: "2K",
      output_format: "webp",
      output_compression: 85,
      disable_prompt_enhanced: true,
      stream: false,
    });
    validateMiniMaxH3ImageRequest("generate", paddedGen, model);
    assert.equal(paddedGen.prompt, paddedPrompt, "outbound prompt must preserve original whitespace");
    validateMiniMaxH3ImageRequest("generate", genInput(model, { n: 4 }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, { n: 1, output_format: "png" }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, { n: 4, area: "2K", output_format: "png" }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, { n: 10, area: "1K", output_format: "png" }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, {
      size: "5000x4000",
      n: 4,
      output_compression: 90,
      disable_prompt_enhanced: true,
    }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, {
      size: "5000x4000",
      n: 1,
      output_format: "png",
      disable_prompt_enhanced: true,
    }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, {
      size: "2000x2000",
      n: 5,
      output_format: "png",
    }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, {
      size: "640x1024",
      output_format: "png",
      disable_prompt_enhanced: false,
    }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, {
      size: "3000x1000",
      output_format: "jpg",
      output_compression: 0,
    }), model);
    validateMiniMaxH3ImageRequest("generate", genInput(model, {
      aspect_ratio: "300:100",
      area: "1K",
      output_format: "jpeg",
      output_compression: 100,
    }), model);

    validateMiniMaxH3ImageRequest("edit", editInput(model), model);
    const paddedEdit = editInput(model, { prompt: paddedPrompt, n: 4 });
    validateMiniMaxH3ImageRequest("edit", paddedEdit, model);
    assert.equal(paddedEdit.prompt, paddedPrompt, "outbound edit prompt must preserve original whitespace");
    validateMiniMaxH3ImageRequest("edit", editInput(model, {
      images: [{ image_url: png }, { image_url: jpeg }, { image_url: webp }],
      n: 10,
      size: "auto",
      aspect_ratio: "auto",
      area: "2K",
      output_format: "webp",
      output_compression: 75,
      stream: false,
    }), model);
    validateMiniMaxH3ImageRequest("edit", editInput(model, { n: 4, area: "2K", output_format: "png" }), model);
    validateMiniMaxH3ImageRequest("edit", editInput(model, { size: "5000x4000", n: 4 }), model);
    validateMiniMaxH3ImageRequest("edit", editInput(model, { size: "2000x2000", n: 5, output_format: "png" }), model);
    validateMiniMaxH3ImageRequest("edit", editInput(model, {
      images: Array(16).fill({ image_url: png }),
      size: "1024x1024",
    }), model);
  }

  const invalidGenerate = [
    { model: "MiniMax-M3" },
    { model: "MiniMax-H3-Image-Highspeed" },
    { prompt: "" },
    { prompt: "   \n\t  " },
    { prompt: "😀".repeat(32001) },
    { prompt: `  ${"😀".repeat(32001)}  ` },
    { prompt: "bad\ud800surrogate" },
    { prompt: "  bad\ud800surrogate  " },
    { prompt: "bad\udc00surrogate" },
    { prompt: 123 },
    { n: 0 },
    { n: 11 },
    { n: 1.5 },
    { n: "1" },
    { n: 5 },
    { n: 5, area: "4K", output_format: "webp" },
    { n: 2, output_format: "png" },
    { n: 5, area: "2K", output_format: "png" },
    { size: "5000x4000", n: 5 },
    { size: "5000x4000", n: 2, output_format: "png" },
    { size: "2000x2000", n: 6, output_format: "png" },
    { response_format: undefined },
    { response_format: "url" },
    { response_format: "base64" },
    { stream: true },
    { stream: null },
    { output_format: "gif" },
    { output_format: "png", output_compression: 80 },
    { output_compression: -1 },
    { output_compression: 101 },
    { output_compression: 50.5 },
    { size: "639x1024" },
    { size: "5001x4000" },
    { size: "3001x1000" },
    { size: "1000x3001" },
    { size: "01024x1024" },
    { size: "1024x0" },
    { size: "1024*1024" },
    { size: "1024x1024", aspect_ratio: "1:1" },
    { size: "1024x1024", aspect_ratio: "auto" },
    { size: "1024x1024", area: "2K" },
    { aspect_ratio: "0:1" },
    { aspect_ratio: "301:150" },
    { aspect_ratio: "4:1" },
    { aspect_ratio: "1:4" },
    { aspect_ratio: "01:1" },
    { aspect_ratio: "16:9:1" },
    { area: "8K" },
    { area: "2k" },
    { disable_prompt_enhanced: "true" },
    { disable_prompt_enhanced: true },
    { disable_prompt_enhanced: true, size: "auto" },
    { disable_prompt_enhanced: true, aspect_ratio: "auto" },
    { disable_prompt_enhanced: true, size: "auto", aspect_ratio: "auto", area: "2K" },
    { images: [{ image_url: png }] },
    { unknown_field: true },
  ];
  for (const patch of invalidGenerate) {
    const body = genInput("MiniMax-H3-Image", patch);
    if (patch.response_format === undefined && "response_format" in patch) delete body.response_format;
    assert.throws(
      () => validateMiniMaxH3ImageRequest("generate", body, "MiniMax-H3-Image"),
      error => error.status === 400 && error.code === "invalid_minimax_h3_image_request",
      JSON.stringify(patch),
    );
  }

  const invalidEdit = [
    { images: undefined },
    { images: [] },
    { images: Array(17).fill({ image_url: png }) },
    { images: [png] },
    { images: [{ image_url: "https://example.com/a.png" }] },
    { images: [{ image_url: "http://127.0.0.1/a.png" }] },
    { images: [{ image_url: "file:///etc/passwd" }] },
    { images: [{ file_id: "file_123" }] },
    { images: [{ image_url: png, detail: "high" }] },
    { images: [{ image_url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" }] },
    { images: [{ image_url: "data:image/jpeg;base64," + png.split(",")[1] }] },
    { images: [{ image_url: "data:image/png;base64,AB==" }] },
    { images: [{ image_url: "data:image/png;base64," + Buffer.alloc(4 * 1024 * 1024 + 1).toString("base64") }] },
    { disable_prompt_enhanced: true },
    { mask: { image_url: png } },
    { prompt: `  ${"😀".repeat(32001)}  ` },
    { prompt: "  bad\ud800surrogate  " },
    { n: 5 },
    { n: 5, area: "4K", output_format: "webp" },
    { n: 2, output_format: "png" },
    { n: 5, area: "2K", output_format: "png" },
    { size: "5000x4000", n: 5 },
    { size: "5000x4000", n: 2, output_format: "png" },
    { size: "2000x2000", n: 6, output_format: "png" },
    { response_format: "url" },
    { stream: true },
    { size: "1024x1024", area: "2K" },
    { unknown_field: 1 },
  ];
  for (const patch of invalidEdit) {
    const body = editInput("MiniMax-H3-Image", patch);
    if (patch.images === undefined && "images" in patch) delete body.images;
    assert.throws(
      () => validateMiniMaxH3ImageRequest("edit", body, "MiniMax-H3-Image"),
      error => error.status === 400 && error.code === "invalid_minimax_h3_image_request",
      JSON.stringify(patch),
    );
  }
});

test("cross-endpoint guard blocks MiniMax H3 image models off their qualified native image routes", async t => {
  const provider = providerById("minimax");
  const chat = provider.endpoints.find(e => e.id === "chat_completions");
  for (const upstream of miniMaxH3ImageModels) {
    const model = provider.models.find(m => m.upstream === upstream);
    assert.throws(
      () => validateSelectedInput({ provider, endpoint: chat, model, capability: "llm.chat", body: { model: upstream, messages: [] }, pathParams: {}, method: "POST" }),
      error => error.status === 400 && error.code === "native_image_route_required",
    );
    assert.throws(
      () => validateSelectedInput({ provider, endpoint: chat, model: null, capability: "llm.chat", body: { model: upstream, messages: [] }, pathParams: {}, method: "POST" }),
      error => error.status === 400 && error.code === "native_image_route_required",
    );
  }

  const f = fixture(t);
  const upstreamFetch = t.mock.method(globalThis, "fetch", async () => { throw Error("unexpected egress"); });
  for (const [path, body] of [
    ["/v1/chat/completions", { model: "minimax/MiniMax-H3-Image", messages: [{ role: "user", content: "hi" }] }],
    ["/v1/native/minimax/v1/chat/completions", { model: "MiniMax-H3-Image", messages: [{ role: "user", content: "hi" }] }],
    ["/v1/proxy/minimax/chat_completions", { model: "minimax/MiniMax-H3-Image-Highspeed", messages: [{ role: "user", content: "hi" }] }],
    [nativeGen, genInput("MiniMax-M3")],
    [nativeEdit, editInput("MiniMax-M3")],
  ]) {
    const response = await f.call(path, body);
    assert.equal(response.status, 400, path);
    await response.text();
  }
  await Promise.all(f.pending);
  assert.equal(upstreamFetch.mock.callCount(), 0);
});

test("MiniMax H3 image formats are unpriced, fail closed on hard budgets, and never bill chat tokens", () => {
  const provider = providerById("minimax");
  const chatPricing = provider.models.find(m => m.upstream === "MiniMax-M2.7").pricing;
  const openaiImagePricing = providerById("openai").models.find(m => m.id === "openai/gpt-image-2.5-sunburst").pricing;
  const tokens = { input: 100, output: 200, total: 300, cached: 0, cacheWrite: 0, cacheWrite5m: 0, cacheWrite1h: 0 };

  for (const format of ["minimax.h3_images_generations", "minimax.h3_images_edits"]) {
    const endpoint = { request_format: format };
    for (const card of [null, chatPricing, openaiImagePricing]) {
      assert.equal(requestPricingGap(card, genInput(), format), "opaque_input_bound");
      if (card) {
        assert.deepEqual(estimateModelCost(card, genInput(), endpoint), { reserveMicros: 0, inputTokens: null, outputTokens: null, pricingAvailable: false });
        assert.equal(actualModelCost(card, tokens, format), null);
      }
      const model = { id: "minimax/MiniMax-H3-Image", upstream: "MiniMax-H3-Image", pricing: card };
      const cost = estimateCost(model, genInput(), null, "image.generate", endpoint, undefined, undefined, "minimax");
      assert.deepEqual(cost, { reserveMicros: 0, basis: "unpriced_request", pricingGap: "opaque_input_bound", inputTokens: null, outputTokens: null });
      for (const [policyLimit, providerLimit, dailyLimit, weeklyLimit] of [
        [10000, null, null, null],
        [null, 10000, null, null],
        [null, null, 10000, null],
        [null, null, null, 10000],
      ]) {
        assert.throws(
          () => validateBudgetReservation("image.generate", cost, policyLimit, { monthlyBudgetMicros: providerLimit }, dailyLimit, null, weeklyLimit),
          error => error.code === "pricing_required",
        );
      }
      assert.equal(validateBudgetReservation("image.generate", cost, null, { monthlyBudgetMicros: null }), false);

      for (const fixed of [0, 700]) {
        const fixedCost = estimateCost(model, genInput(), fixed, "image.generate", endpoint, undefined, undefined, "minimax");
        assert.deepEqual(fixedCost, { reserveMicros: fixed, basis: "policy_fixed", inputTokens: null, outputTokens: null });
        assert.equal(validateBudgetReservation("image.generate", fixedCost, 10000, { monthlyBudgetMicros: 10000 }), true);
      }
    }

    const receipt = accountingReceipt(
      {
        event: { id: "u1", type: "clawrouter.usage.v1", provider: "minimax", capability: "image.generate", request_format: format, model: "minimax/MiniMax-H3-Image" },
        model: { pricing: chatPricing, upstream: "MiniMax-H3-Image" },
        fixed: null,
        cost: { reserveMicros: 0, basis: "unpriced_request", pricingGap: "opaque_input_bound", inputTokens: null, outputTokens: null },
        requestFormat: format,
        startedAtMs: 1000,
      },
      { occurredAtMs: 1200, statusCode: 200, status: "success", billable: true, tokens, reservation: { reservations: [], reservedMicros: 0 }, contentRef: null },
    );
    assert.equal(receipt.actual_cost_micros, 0);
    assert.equal(receipt.cost_basis, "unpriced_usage");
    assert.equal(receipt.input_tokens, null);
    assert.equal(receipt.output_tokens, null);
    assert.equal(receipt.total_tokens, null);
  }
});

test("MiniMax H3 grant compatibility and non-replay failover guards", () => {
  const provider = providerById("minimax");
  for (const endpointId of ["images_generations", "images_edits"]) {
    const endpoint = provider.endpoints.find(e => e.id === endpointId);
    assert.equal(grantSupports({ provider, endpoint, mode: "http" }, { kind: "api_key" }), true);
    assert.equal(grantSupports({ provider, endpoint, mode: "http" }, { kind: "oauth" }), false);
    assert.equal(grantSupports({ provider, endpoint, mode: "websocket" }, { kind: "api_key" }), false);
  }
  for (const status of [401, 403, 429, 500, 503]) {
    assert.equal(shouldFailoverGrant(status, "POST", "image.generate", "grant-key", true, true), false);
  }
});

for (const [label, path, isEdit, model, fixedCost] of [
  ["native generate standard", nativeGen, false, "MiniMax-H3-Image", 700],
  ["native generate highspeed fixed-0", nativeGen, false, "MiniMax-H3-Image-Highspeed", 0],
  ["manifest generate standard", manifestGen, false, "minimax/MiniMax-H3-Image", 700],
  ["native edit highspeed", nativeEdit, true, "MiniMax-H3-Image-Highspeed", 700],
  ["manifest edit standard", manifestEdit, true, "minimax/MiniMax-H3-Image", 700],
]) test("MiniMax H3 dispatch " + label, async t => {
  const f = fixture(t, { fixedCost });
  const upstreamModel = model.replace(/^minimax\//, "");
  const input = isEdit ? editInput(model) : genInput(model);
  const expectedBody = { ...input, model: upstreamModel };
  const expectedUrl = "https://api.minimax.io/v1/images/" + (isEdit ? "edits" : "generations");

  const upstream = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), expectedUrl);
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.get("authorization"), "Bearer synthetic-minimax-h3-key");
    assert.deepEqual(JSON.parse(init.body), expectedBody);
    return Response.json({
      created: 1700000000,
      data: [{ b64_json: "iVBORw0KGgo=" }],
      usage: { prompt_tokens: 99, completion_tokens: 999, total_tokens: 1098 },
    });
  });

  const response = await f.call(path, input);
  assert.equal(response.status, 200, await response.clone().text());
  const payload = await response.json();
  assert.equal(payload.data[0].b64_json, "iVBORw0KGgo=");
  await Promise.all(f.pending);
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].provider, "minimax");
  assert.equal(f.events[0].model, `minimax/${upstreamModel}`);
  assert.equal(f.events[0].actual_cost_micros, fixedCost);
  assert.equal(f.events[0].cost_basis, "policy_fixed");
  assert.equal(f.events[0].input_tokens, null);
  assert.equal(f.events[0].output_tokens, null);
  assert.equal(f.retained.length, 0);
});

for (const scope of ["policy", "provider", "daily", "weekly"]) test("MiniMax H3 hard " + scope + " budget fails closed without fixed tariff", async t => {
  const f = fixture(t, {
    fixedCost: null,
    limit: null,
    providerLimit: null,
    ...(scope === "policy" ? { limit: 20_000_000 }
      : scope === "provider" ? { providerLimit: 20_000_000 }
      : scope === "daily" ? { dailyLimit: 20_000_000 }
      : { weeklyLimit: 20_000_000 }),
  });
  const upstream = t.mock.method(globalThis, "fetch", async () => { throw Error("must not dispatch"); });
  for (const [path, body] of [[nativeGen, genInput()], [nativeEdit, editInput()]]) {
    const response = await f.call(path, body);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "pricing_required");
  }
  await Promise.all(f.pending);
  assert.equal(upstream.mock.callCount(), 0);
});

for (const mode of ["soft", "unmetered"]) test("MiniMax H3 " + mode + " accounting records unpriced_usage on success and none on rejection", async t => {
  const f = fixture(t, {
    fixedCost: null,
    ...(mode === "soft" ? { budgetMode: "soft", limit: 20_000_000 } : { limit: null, providerLimit: null }),
  });
  let callIndex = 0;
  const upstream = t.mock.method(globalThis, "fetch", async () => {
    if (callIndex++ === 0) return Response.json({ created: 1, data: [{ b64_json: "AQID" }], usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } });
    return Response.json({ error: { message: "bad prompt" } }, { status: 400 });
  });

  const ok = await f.call(nativeGen, genInput());
  assert.equal(ok.status, 200);
  await ok.text();

  const rejected = await f.call(nativeEdit, editInput());
  assert.equal(rejected.status, 400);
  await rejected.text();

  await Promise.all(f.pending);
  assert.equal(upstream.mock.callCount(), 2);
  assert.equal(f.events.length, 2);
  assert.equal(f.events[0].actual_cost_micros, 0);
  assert.equal(f.events[0].cost_basis, "unpriced_usage");
  assert.equal(f.events[0].status, "success");
  assert.equal(f.events[0].input_tokens, null);
  assert.equal(f.events[1].actual_cost_micros, 0);
  assert.equal(f.events[1].cost_basis, "none");
  assert.equal(f.events[1].status, "client_error");
});

test("MiniMax H3 rejects caller query parameters on native and manifest routes", async t => {
  const f = fixture(t);
  const upstream = t.mock.method(globalThis, "fetch", async () => { throw Error("query must not dispatch"); });
  for (const [path, body, rawBody] of [
    [nativeGen + "?n=2", genInput(), false],
    [nativeEdit + "?area=4K", editInput(), false],
    [manifestGen + "?n=2", genInput("minimax/MiniMax-H3-Image"), false],
    [manifestEdit, { query: { n: 2 }, body: editInput("minimax/MiniMax-H3-Image") }, true],
  ]) {
    const response = await f.call(path, body, { rawBody });
    assert.equal(response.status, 400, path);
    assert.equal((await response.json()).error.code, "invalid_minimax_h3_image_request");
  }
  await Promise.all(f.pending);
  assert.equal(upstream.mock.callCount(), 0);
});

test("MiniMax H3 large (>4 MiB) base64 JSON streams without buffering failure and keeps edit deadline active", async t => {
  const largeB64 = "A".repeat(4 * 1024 * 1024 + 128);
  const bytes = new TextEncoder().encode(JSON.stringify({ created: 1, data: [{ b64_json: largeB64 }] }));
  let offset = 0, pulls = 0;
  const upstreamStream = new Response(new ReadableStream({
    pull(controller) {
      pulls++;
      if (offset >= bytes.length) return controller.close();
      const end = Math.min(bytes.length, offset + 16384);
      controller.enqueue(bytes.subarray(offset, end));
      offset = end;
    },
  }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });

  const observed = observeUsage(upstreamStream, new HttpOperation(), undefined, "minimax.h3_images");
  assert.equal(pulls, 0, "no eager drain before caller reads");
  const delivered = new Uint8Array(await observed.response.arrayBuffer());
  assert.deepEqual(delivered, bytes);
  const result = await observed.result;
  assert.equal(result.delivery, "complete");
  assert.equal(result.outcome, null);
  assert.equal(result.tokens, null);

  // Verify edit route retains its 600s operation deadline through response body delivery.
  const f = fixture(t);
  let canceled = 0;
  const realSetTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, delay, ...args) => realSetTimeout(fn, delay === 600000 ? 20 : delay, ...args));
  t.mock.method(globalThis, "fetch", async () => {
    let sent = false;
    return new Response(new ReadableStream({
      pull(controller) {
        if (!sent) { sent = true; controller.enqueue(new TextEncoder().encode('{"data":[{"b64_json":"')); }
      },
      cancel() { canceled++; },
    }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
  });
  const editResponse = await f.call(nativeEdit, editInput());
  assert.equal(editResponse.status, 200);
  const reader = editResponse.body.getReader();
  await reader.read();
  await assert.rejects(reader.read());
  await Promise.all(f.pending);
  assert.equal(canceled, 1);
  assert.equal(f.events[0].actual_cost_micros, 700);
});
