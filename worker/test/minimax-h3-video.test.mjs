import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../../scripts/provider-compiler.mjs";
import { fixture, grantKey } from "./managed-runtime-fixture.mjs";
const { miniMaxH3VideoManagedAdapter: adapter, miniMaxH3VideoModels, validateMiniMaxH3TaskId } = await import("../managed-minimax-h3-video.ts");
const { managedCreateAdapter, managedLifecycleAdapter } = await import("../managed-lifecycle-adapters.ts");
const { putGrantCredentials } = await import("../grant-credentials.ts");
const { concreteOpenAiSelection, isSelectionFailure, prepareManifestRequest } = await import("../proxy-selection.ts");
const { predictionResponse, collectManagedPrediction } = await import("../managed-predictions.ts");
const { authorizeResponseControl } = await import("../response-control-authorization.ts");
const { BackgroundStore } = await import("../background-store.ts");
const { backgroundObservationMs, backgroundReplayMs } = await import("../background-record.ts");
const { continuationScope } = await import("../http-continuation.ts");
const { sha256Hex } = await import("../utils.ts");

const manifest = parse(readFileSync(new URL("../../providers/minimax.provider.yaml", import.meta.url), "utf8"));
const compiled = compileProviderSnapshot([manifest]);
const provider = compiled.providers[0];
const prefix = "/v1/native/minimax";
const createPath = "/v2/video_generation";
const taskId = "h3_task_20261201_abc";
const getPath = `/v2/query/video_generation/${taskId}`;
const deletePath = `/v2/video_generation/${taskId}`;
const tinyPngDataUri = "data:image/png;base64,AAAA";
const tinyMp4DataUri = "data:video/mp4;base64,AAAA";
const tinyMp3DataUri = "data:audio/mpeg;base64,AAAA";

const textBody = (overrides = {}) => ({
  model: "MiniMax-H3",
  content: [{ type: "text", text: "A cinematic drone shot over snowy mountains at sunrise" }],
  resolution: "768P",
  duration: 6,
  ratio: "16:9",
  ...overrides,
});

const createdPayload = (id = taskId) => ({
  task_id: id,
  base_resp: { status_code: 0, status_msg: "success" },
});

const taskPayload = (status, extra = {}, id = taskId) => ({
  task: { id, status, ...extra },
  base_resp: { status_code: 0, status_msg: "success" },
});

async function setup(t, options = {}) {
  const f = await fixture(t, { ...options, providerId: "minimax", compiledProvider: true });
  f.env.MINIMAX_API_KEY = "synthetic-environment-key";
  f.upstream = request => {
    if (request.method === "DELETE") return Response.json({ base_resp: { status_code: 0, status_msg: "success" } });
    if (request.method === "POST") return Response.json(createdPayload());
    return Response.json(taskPayload("processing"));
  };
  f.create = (useManifest = false, body = textBody(), extra = {}) => f.call(
    useManifest ? "/v1/proxy/minimax/h3_video_create" : prefix + createPath,
    useManifest ? { body } : body,
    { ...extra, headers: { "Idempotency-Key": "one-h3-job", ...extra.headers } },
  );
  f.read = (useManifest = false, extra = {}) => f.call(
    useManifest ? `/v1/proxy/minimax/h3_video_get?task_id=${taskId}` : prefix + getPath,
    null,
    extra,
  );
  f.cancel = (useManifest = false) => useManifest
    ? f.call("/v1/proxy/minimax/h3_video_cancel", { method: "DELETE", pathParams: { task_id: taskId }, body: {} })
    : f.call(prefix + deletePath, null, { method: "DELETE" });
  t.after(f.drain);
  return f;
}

async function readJson(response, status = 200) {
  const text = await response.text();
  assert.equal(response.status, status, text);
  return JSON.parse(text);
}

test("MiniMax H3 manifest compiles cleanly alongside Chat without altering existing Chat routes or V1 video adapter", () => {
  assert.equal(managedLifecycleAdapter("minimax.h3_video"), adapter);
  assert.equal(managedCreateAdapter("minimax.h3_video", "minimax.h3_video_create"), adapter);
  assert.equal(managedCreateAdapter("minimax.h3_video", "minimax.h3_video_get"), undefined);
  assert.equal(managedCreateAdapter("minimax.h3_video", "minimax.video_create"), undefined);
  assert.equal(managedLifecycleAdapter("minimax.video")?.protocol, "minimax.video");

  const chat = provider.endpoints.find(ep => ep.id === "chat_completions");
  const create = provider.endpoints.find(ep => ep.id === "h3_video_create");
  const get = provider.endpoints.find(ep => ep.id === "h3_video_get");
  const cancel = provider.endpoints.find(ep => ep.id === "h3_video_cancel");
  assert.ok(chat && create && get && cancel);
  assert.equal(chat.path, "/v1/chat/completions");
  assert.deepEqual(create.lifecycle, { protocol: "minimax.h3_video", retrieve: "h3_video_get", cancel: "h3_video_cancel" });
  assert.equal(create.method, "POST");
  assert.equal(create.path, "/v2/video_generation");
  assert.equal(create.request_format, "minimax.h3_video_create");
  assert.equal(create.response_format, "minimax.h3_video");
  assert.equal(create.timeout_ms, 120000);
  assert.equal(get.method, "GET");
  assert.equal(get.path, "/v2/query/video_generation/${task_id}");
  assert.deepEqual(get.path_params, ["task_id"]);
  assert.equal(cancel.method, "DELETE");
  assert.equal(cancel.path, "/v2/video_generation/${task_id}");
  assert.deepEqual(cancel.path_params, ["task_id"]);

  for (const upstream of miniMaxH3VideoModels) {
    const model = provider.models.find(entry => entry.upstream === upstream);
    assert.ok(model, upstream);
    assert.equal(model.id, `minimax/${upstream}`);
    assert.deepEqual(model.capabilities, ["media.predict"]);
    assert.equal(model.pricing, null);
    assert.equal(model.pricing_ref, null);
    assert.deepEqual(compiled.model_index[model.id].capabilities, ["media.predict"]);
  }
});

test("MiniMax H3 lifecycle compiler rejects malformed links, raw controls, pricing and auth overrides", () => {
  const mutations = [
    m => { m.id = "other"; },
    m => { delete m.endpoints.h3_video_create.lifecycle; },
    m => { delete m.endpoints.h3_video_create.lifecycle.cancel; },
    m => { m.endpoints.h3_video_create.lifecycle.result = "h3_video_get"; },
    m => { m.endpoints.h3_video_create.lifecycle.retrieve = "constructor"; },
    m => { m.endpoints.h3_video_create.path = "/v1/video_generation"; },
    m => { m.endpoints.h3_video_create.requestFormat = "minimax.video_create"; },
    m => { m.endpoints.h3_video_create.responseFormat = "minimax.video"; },
    m => { m.endpoints.h3_video_get.method = "POST"; },
    m => { m.endpoints.h3_video_get.path = "/v2/query/video_generation"; m.endpoints.h3_video_get.pathParams = []; },
    m => { m.endpoints.h3_video_cancel.method = "POST"; },
    m => { m.endpoints.h3_video_cancel.responseFormat = "minimax.h3_video"; },
    m => { m.endpoints.orphan = { path: "/v2/video_generation/raw", requestFormat: "minimax.h3_video_raw", responseFormat: "other" }; },
    m => { m.capabilities.push({ id: "media.prediction.read", endpoint: "h3_video_get", methods: ["GET"] }); },
    m => { m.baseUrls.default = "https://api.minimaxi.com"; },
    m => { m.auth.schemes[0].format = "Token ${secret}"; },
    m => { m.models.entries.find(e => e.upstream === "MiniMax-H3").capabilities.push("llm.chat"); },
    m => { m.models.entries.find(e => e.upstream === "MiniMax-H3").pricingRef = "invented-price"; },
  ];
  for (const id of ["h3_video_create", "h3_video_get", "h3_video_cancel"]) {
    mutations.push(
      m => { m.endpoints[id].headers = { Authorization: "Bearer synthetic" }; },
      m => { m.endpoints[id].requestHeaders = ["Authorization"]; },
      m => { m.endpoints[id].query = { task_id: "foreign" }; },
      m => { m.endpoints[id].auth = "none"; },
      m => { m.endpoints[id].streaming = "sse"; },
      m => { m.endpoints[id].nativeProxy = false; },
      m => { m.endpoints[id].modelPassthrough = {}; },
    );
  }
  // Isolate the video validator: shared provider/auth mutations also fail image qualification.
  const videoManifest = structuredClone(manifest);
  for (const capability of videoManifest.capabilities) {
    if (capability.id === "image.generate") delete videoManifest.endpoints[capability.endpoint];
  }
  videoManifest.capabilities = videoManifest.capabilities.filter(capability => capability.id !== "image.generate");
  videoManifest.models.entries = videoManifest.models.entries.filter(model => !model.capabilities.includes("image.generate"));
  assert.doesNotThrow(() => compileProviderSnapshot([videoManifest]));
  for (const mutate of mutations) {
    const candidate = structuredClone(videoManifest);
    mutate(candidate);
    assert.throws(() => compileProviderSnapshot([candidate]), /lifecycle|invalid manifest/, String(mutate));
  }
});

test("MiniMax H3 models cannot route through Chat completions", () => {
  const chatEndpoint = provider.endpoints.find(ep => ep.id === "chat_completions");
  for (const upstream of miniMaxH3VideoModels) {
    const id = `minimax/${upstream}`;
    const unified = concreteOpenAiSelection("/v1/chat/completions", {
      model: id,
      messages: [{ role: "user", content: "hello" }],
    }, {});
    assert.equal(isSelectionFailure(unified), true, id);
    assert.equal(unified.response.status, 400);
    assert.throws(
      () => prepareManifestRequest(provider, chatEndpoint, { model: id, messages: [{ role: "user", content: "hello" }] }, {}, {}),
      error => error.code === "model_capability_unsupported",
    );
    assert.throws(
      () => prepareManifestRequest(provider, chatEndpoint, { model: upstream, messages: [{ role: "user", content: "hello" }] }, {}, {}, true),
      error => error.code === "model_capability_unsupported",
    );
  }
});

test("MiniMax H3 prepare validates all 4 models, resolutions, durations, ratios and text/frame/reference modes", () => {
  // All 4 models with valid model-specific resolutions & durations
  for (const [model, resolution, duration] of [
    ["MiniMax-H3", "768P", 4],
    ["MiniMax-H3", "2K", 15],
    ["MiniMax-H3-Highspeed", "480P", 4],
    ["MiniMax-H3-Highspeed", "768P", 15],
    ["MiniMax-H3-Lite", "480P", 4],
    ["MiniMax-H3-Lite", "768P", 15],
    ["MiniMax-H3-Max", "480P", 5],
    ["MiniMax-H3-Max", "768P", 15],
  ]) {
    const body = textBody({ model, resolution, duration });
    const prepared = adapter.prepare(body, new Headers({ authorization: "Bearer caller" }), {}, new URLSearchParams());
    assert.deepEqual(prepared.body, body);
    assert.equal(prepared.requestedVersion, model);
    assert.equal(prepared.headers.get("content-type"), "application/json");
    assert.equal(prepared.headers.has("authorization"), false);
    assert.deepEqual(prepared.pathParams, {});
    // Caller mutation cannot affect prepared copy
    body.content[0].text = "mutated";
    assert.notEqual(prepared.body.content[0].text, "mutated");
  }

  // Model-specific resolution, duration, and mandatory field rejections
  for (const bad of [
    textBody({ model: "MiniMax-H3", resolution: "480P" }),
    textBody({ model: "MiniMax-H3-Highspeed", resolution: "2K" }),
    textBody({ model: "MiniMax-H3-Lite", resolution: "2K" }),
    textBody({ model: "MiniMax-H3-Max", resolution: "2K" }),
    textBody({ resolution: undefined }),
    textBody({ duration: undefined }),
    textBody({ model: "MiniMax-H3", duration: 3 }),
    textBody({ model: "MiniMax-H3", duration: 16 }),
    textBody({ model: "MiniMax-H3", duration: 5.5 }),
    textBody({ model: "MiniMax-H3", duration: "6" }),
    textBody({ model: "MiniMax-H3-Max", duration: 4 }),
    textBody({ model: "MiniMax-Hailuo-2.3" }),
    textBody({ webhook: "https://callback.example" }),
    textBody({ ratio: "adaptive" }),
    textBody({ ratio: undefined }),
    textBody({ ratio: "3:2" }),
    // Image-only / missing text prompt rejected before durable admission
    {
      model: "MiniMax-H3",
      content: [{ type: "image_url", image_url: { url: "https://media.example/first.png" }, role: "first_frame" }],
      resolution: "768P",
      duration: 6,
    },
    // MiniMax-H3-Lite reference mode requires a concrete ratio (rejects omitted and adaptive)
    {
      model: "MiniMax-H3-Lite",
      content: [
        { type: "text", text: "Animate character" },
        { type: "image_url", image_url: { url: "https://media.example/char.png" }, role: "reference_image" },
      ],
      resolution: "768P",
      duration: 6,
    },
    {
      model: "MiniMax-H3-Lite",
      content: [
        { type: "text", text: "Animate character" },
        { type: "image_url", image_url: { url: "https://media.example/char.png" }, role: "reference_image" },
      ],
      resolution: "768P",
      duration: 6,
      ratio: "adaptive",
    },
  ]) {
    assert.throws(() => adapter.prepare(bad, new Headers(), {}, new URLSearchParams()), /invalid_minimax_h3_video_/);
  }

  // Text prompt bounds (2000 emoji code points valid; 2001 or lone surrogate rejected)
  adapter.prepare(textBody({ content: [{ type: "text", text: "😀".repeat(2000) }] }), new Headers(), {}, new URLSearchParams());
  for (const badContent of [
    [],
    [{ type: "text", text: "   " }],
    [{ type: "text", text: "😀".repeat(2001) }],
    [{ type: "text", text: "\ud800" }],
    [{ type: "text", text: "\udc00" }],
    [{ type: "text", text: "one" }, { type: "text", text: "two" }],
  ]) {
    assert.throws(() => adapter.prepare(textBody({ content: badContent }), new Headers(), {}, new URLSearchParams()), /invalid_minimax_h3_video_/);
  }

  // First/last frame mode (explicit, omitted default role, lone last_frame, adaptive/omitted ratio allowed)
  adapter.prepare({
    model: "MiniMax-H3",
    content: [
      { type: "text", text: "Zoom out smoothly" },
      { type: "image_url", image_url: { url: "https://media.example/first.png" } },
      { type: "image_url", image_url: { url: tinyPngDataUri }, role: "last_frame" },
    ],
    resolution: "768P",
    duration: 6,
    ratio: "adaptive",
  }, new Headers(), {}, new URLSearchParams());

  adapter.prepare({
    model: "MiniMax-H3-Lite",
    content: [
      { type: "text", text: "Start from this frame" },
      { type: "image_url", image_url: { url: "https://media.example/first.png" }, role: "first_frame" },
    ],
    resolution: "768P",
    duration: 6,
  }, new Headers(), {}, new URLSearchParams());

  // Lone last_frame with text prompt is supported by V2 contract
  adapter.prepare({
    model: "MiniMax-H3",
    content: [
      { type: "text", text: "Lead into the ending frame" },
      { type: "image_url", image_url: { url: "https://media.example/last.png" }, role: "last_frame" },
    ],
    resolution: "768P",
    duration: 6,
  }, new Headers(), {}, new URLSearchParams());

  // MiniMax-H3-Lite reference mode with explicit concrete ratio succeeds
  adapter.prepare({
    model: "MiniMax-H3-Lite",
    content: [
      { type: "text", text: "Animate character" },
      { type: "image_url", image_url: { url: "https://media.example/char.png" }, role: "reference_image" },
    ],
    resolution: "768P",
    duration: 6,
    ratio: "16:9",
  }, new Headers(), {}, new URLSearchParams());

  // Multimodal reference mode up to limits (9 images + 3 videos = 12, or 6+3+3 = 12)
  const twelveRefs = [
    { type: "text", text: "Combine these subjects" },
    ...Array.from({ length: 6 }, (_, i) => ({ type: "image_url", image_url: { url: `https://media.example/img${i}.png` }, role: "reference_image" })),
    ...Array.from({ length: 3 }, (_, i) => ({ type: "video_url", video_url: { url: i === 0 ? tinyMp4DataUri : `https://media.example/vid${i}.mp4` }, role: "reference_video" })),
    ...Array.from({ length: 3 }, (_, i) => ({ type: "audio_url", audio_url: { url: i === 0 ? tinyMp3DataUri : `https://media.example/aud${i}.mp3` }, role: "reference_audio" })),
  ];
  adapter.prepare({ model: "MiniMax-H3-Max", content: twelveRefs, resolution: "768P", duration: 8, ratio: "adaptive" }, new Headers(), {}, new URLSearchParams());

  // Role mixing, frame limits, reference limits, and unsafe URLs rejected
  const promptItem = { type: "text", text: "Prompt" };
  for (const badContent of [
    // Duplicate first_frame
    [
      promptItem,
      { type: "image_url", image_url: { url: "https://media.example/a.png" }, role: "first_frame" },
      { type: "image_url", image_url: { url: "https://media.example/b.png" }, role: "first_frame" },
    ],
    // Duplicate last_frame
    [
      promptItem,
      { type: "image_url", image_url: { url: "https://media.example/a.png" }, role: "last_frame" },
      { type: "image_url", image_url: { url: "https://media.example/b.png" }, role: "last_frame" },
    ],
    // Mixing first_frame and reference_image
    [
      promptItem,
      { type: "image_url", image_url: { url: "https://media.example/a.png" }, role: "first_frame" },
      { type: "image_url", image_url: { url: "https://media.example/b.png" }, role: "reference_image" },
    ],
    // Mixing omitted-role first_frame and reference_video
    [
      promptItem,
      { type: "image_url", image_url: { url: "https://media.example/a.png" } },
      { type: "video_url", video_url: { url: "https://media.example/v.mp4" }, role: "reference_video" },
    ],
    // > 9 reference images
    [promptItem, ...Array.from({ length: 10 }, (_, i) => ({ type: "image_url", image_url: { url: `https://media.example/i${i}.png` }, role: "reference_image" }))],
    // > 3 reference videos
    [promptItem, ...Array.from({ length: 4 }, (_, i) => ({ type: "video_url", video_url: { url: `https://media.example/v${i}.mp4` }, role: "reference_video" }))],
    // > 3 reference audios
    [promptItem, ...Array.from({ length: 4 }, (_, i) => ({ type: "audio_url", audio_url: { url: `https://media.example/a${i}.mp3` }, role: "reference_audio" }))],
    // > 12 total references (9 images + 2 videos + 2 audios = 13)
    [
      promptItem,
      ...Array.from({ length: 9 }, (_, i) => ({ type: "image_url", image_url: { url: `https://media.example/i${i}.png` }, role: "reference_image" })),
      ...Array.from({ length: 2 }, (_, i) => ({ type: "video_url", video_url: { url: `https://media.example/v${i}.mp4` }, role: "reference_video" })),
      ...Array.from({ length: 2 }, (_, i) => ({ type: "audio_url", audio_url: { url: `https://media.example/a${i}.mp3` }, role: "reference_audio" })),
    ],
    // Disallowed URL schemes / malformed data URIs / wrong MIME kinds
    [promptItem, { type: "image_url", image_url: { url: "mm_file://12345" }, role: "first_frame" }],
    [promptItem, { type: "image_url", image_url: { url: "http://media.example/a.png" }, role: "first_frame" }],
    [promptItem, { type: "image_url", image_url: { url: "file:///etc/passwd" }, role: "first_frame" }],
    [promptItem, { type: "image_url", image_url: { url: Object.assign(new URL("https://media.example/a.png"), { username: "user", password: "pass" }).href }, role: "first_frame" }],
    [promptItem, { type: "image_url", image_url: { url: "https://media.example/a.png#frag" }, role: "first_frame" }],
    [promptItem, { type: "image_url", image_url: { url: "https://media.example/" + "a".repeat(8200) }, role: "first_frame" }],
    [promptItem, { type: "image_url", image_url: { url: tinyMp4DataUri }, role: "first_frame" }],
    [promptItem, { type: "video_url", video_url: { url: tinyPngDataUri }, role: "reference_video" }],
    [promptItem, { type: "audio_url", audio_url: { url: tinyPngDataUri }, role: "reference_audio" }],
    [promptItem, { type: "image_url", image_url: { url: "data:image/png;base64,AAA" }, role: "first_frame" }],
    [promptItem, { type: "image_url", image_url: { url: "data:image/png;base64,AB==" }, role: "first_frame" }], // non-zero unused pad bits
    [promptItem, { type: "image_url", image_url: { url: "data:image/png;base64," + "A".repeat(Math.ceil((5 * 1024 * 1024 + 3) / 3) * 4) }, role: "first_frame" }],
  ]) {
    assert.throws(() => adapter.prepare({ model: "MiniMax-H3", content: badContent, resolution: "768P", duration: 6, ratio: "16:9" }, new Headers(), {}, new URLSearchParams()), /invalid_minimax_h3_video_/);
  }

  // Rejects query params and path params on create
  assert.throws(() => adapter.prepare(textBody(), new Headers(), { task_id: taskId }, new URLSearchParams()));
  assert.throws(() => adapter.prepare(textBody(), new Headers(), {}, new URLSearchParams("foo=bar")));
});

test("MiniMax H3 assertDispatch, identify, control, read and rewrite enforce strict V2 contract", async () => {
  // assertDispatch
  adapter.assertDispatch(new Request(`https://api.minimax.io${createPath}`, { method: "POST" }));
  adapter.assertDispatch(new Request(`https://api.minimax.io${getPath}`, { method: "GET" }));
  adapter.assertDispatch(new Request(`https://api.minimax.io${deletePath}`, { method: "DELETE" }));
  for (const [url, method] of [
    [`https://api.minimaxi.com${createPath}`, "POST"],
    [`http://api.minimax.io${createPath}`, "POST"],
    [`https://api.minimax.io${createPath}?foo=1`, "POST"],
    [`https://api.minimax.io${createPath}#frag`, "POST"],
    [`https://api.minimax.io/v1/video_generation`, "POST"],
    [`https://api.minimax.io${getPath}`, "POST"],
    [`https://api.minimax.io${deletePath}`, "GET"],
    [`https://api.minimax.io/v2/query/video_generation/bad%2Fid`, "GET"],
    [`https://api.minimax.io/v2/video_generation/`, "DELETE"],
  ]) {
    assert.throws(() => adapter.assertDispatch(new Request(url, { method })));
  }

  // identify & control
  assert.equal(validateMiniMaxH3TaskId(taskId), taskId);
  for (const badId of ["", "../x", "a/b", "a".repeat(129), "bad id", 123]) {
    assert.throws(() => validateMiniMaxH3TaskId(badId), /invalid_minimax_h3_task_id/);
  }
  const getEndpoint = { method: "GET", path: "/v2/query/video_generation/${task_id}" };
  const cancelEndpoint = { method: "DELETE", path: "/v2/video_generation/${task_id}" };
  assert.equal(adapter.identify("retrieve", { task_id: taskId }, new URLSearchParams()), taskId);
  assert.equal(adapter.identify("cancel", { task_id: taskId }, new URLSearchParams()), taskId);
  assert.throws(() => adapter.identify("result", { task_id: taskId }, new URLSearchParams()));
  assert.throws(() => adapter.identify("retrieve", { task_id: taskId }, new URLSearchParams("extra=1")));
  assert.equal(adapter.control("retrieve", getEndpoint, taskId, {}).path, getPath);
  assert.equal(adapter.control("cancel", cancelEndpoint, taskId, {}).path, deletePath);
  assert.throws(() => adapter.control("result", getEndpoint, taskId, {}));
  assert.throws(() => adapter.control("cancel", getEndpoint, taskId, {}));
  assert.throws(() => adapter.control("retrieve", cancelEndpoint, taskId, {}));

  // read: create
  const created = await adapter.read(Response.json(createdPayload()), { action: "create", requestedVersion: "MiniMax-H3", pathParams: {} });
  assert.equal(created.id, taskId);
  assert.equal(created.terminal, null);
  assert.equal(created.followUp, "retrieve");

  // read: retrieve statuses & rewrite preserving task.content.url
  const ctx = { action: "retrieve", expectedId: taskId, requestedVersion: "MiniMax-H3", pathParams: {} };
  for (const status of ["queued", "preparing", "processing", "running", "pending"]) {
    const obs = await adapter.read(Response.json(taskPayload(status)), ctx);
    assert.equal(obs.terminal, null);
    assert.equal(obs.nativeStatus, status);
  }
  const videoUrl = "https://cdn.minimax.example/output/video.mp4?sig=abc";
  const succeeded = await adapter.read(Response.json({
    ...taskPayload("succeeded", { content: { url: videoUrl } }),
    urls: { cancel: "https://untrusted.example/cancel" },
    status_url: "https://untrusted.example/status",
  }), ctx);
  assert.equal(succeeded.terminal, "succeeded");
  const rewritten = adapter.rewrite(succeeded, { retrieve: prefix + getPath, cancel: prefix + deletePath });
  assert.equal(rewritten.urls, undefined);
  assert.equal(rewritten.status_url, undefined);
  assert.equal(rewritten.task.content.url, videoUrl);

  assert.equal((await adapter.read(Response.json(taskPayload("failed")), ctx)).terminal, "failed");
  assert.equal((await adapter.read(Response.json(taskPayload("canceled")), ctx)).terminal, "canceled");
  assert.equal((await adapter.read(Response.json(taskPayload("cancelled")), ctx)).terminal, "canceled");

  // read: reject malformed retrieve / create payloads
  for (const bad of [
    { task_id: taskId, base_resp: { status_code: 1004, status_msg: "auth failed" } },
    { task_id: taskId, error: { message: "boom" } },
  ]) {
    await assert.rejects(() => adapter.read(Response.json(bad), { action: "create", requestedVersion: "MiniMax-H3", pathParams: {} }));
  }
  for (const bad of [
    { id: taskId, status: "succeeded" }, // flat envelope missing body.task
    taskPayload("succeeded", {}, "different_task"),
    taskPayload("unknown_state"),
    { ...taskPayload("succeeded"), base_resp: { status_code: 2013 } },
    { ...taskPayload("succeeded"), error: "err" },
  ]) {
    await assert.rejects(() => adapter.read(Response.json(bad), ctx));
  }

  // read: cancel accepts 200 JSON (preserving task_id/action/status while stripping control URLs) and bodyless 204
  const cancelCtx = { action: "cancel", expectedId: taskId, requestedVersion: "MiniMax-H3", pathParams: {} };
  const ack200 = await adapter.read(Response.json({
    task_id: taskId,
    action: "cancel",
    status: "canceled",
    base_resp: { status_code: 0, status_msg: "success" },
    urls: { cancel: "https://untrusted.example/cancel" },
  }), cancelCtx);
  assert.equal(ack200.id, taskId);
  assert.equal(ack200.terminal, null);
  assert.equal(ack200.observationUnavailable, "canceled_or_deleted");
  assert.deepEqual(ack200.body, {
    task_id: taskId,
    action: "cancel",
    status: "canceled",
    base_resp: { status_code: 0, status_msg: "success" },
  });
  const ack204 = await adapter.read(new Response(null, { status: 204 }), cancelCtx);
  assert.equal(ack204.observationUnavailable, "canceled_or_deleted");
  const createEp = provider.endpoints.find(ep => ep.id === "h3_video_create");
  const resp200 = predictionResponse(ack200, provider, createEp, {}, 200);
  assert.equal(resp200.status, 200);
  assert.deepEqual(await resp200.json(), {
    task_id: taskId,
    action: "cancel",
    status: "canceled",
    base_resp: { status_code: 0, status_msg: "success" },
  });
  const resp204 = predictionResponse(ack204, provider, createEp, {}, 204);
  assert.equal(resp204.status, 204);
  assert.equal(resp204.body, null);

  for (const badCancel of [
    Response.json({ base_resp: { status_code: 1004 } }, { status: 200 }),
    Response.json({ task_id: "different_task", action: "cancel", status: "canceled" }, { status: 200 }),
    Response.json({ task_id: taskId, action: 123, status: "canceled" }, { status: 200 }),
    new Response(null, { status: 404 }),
    new Response(null, { status: 500 }),
    new Response("not-json", { status: 200, headers: { "content-type": "text/plain" } }),
  ]) {
    await assert.rejects(() => adapter.read(badCancel, cancelCtx));
  }
});

for (const useManifest of [false, true]) {
  test(`compiled MiniMax H3 ${useManifest ? "manifest" : "native"}: full create -> retrieve -> settle lifecycle`, { timeout: 10_000 }, async t => {
    const f = await setup(t, { pooled: true });
    const body = textBody({ model: "MiniMax-H3", resolution: "2K", duration: 6, ratio: "16:9" });
    const created = await f.create(useManifest, body);
    const createdJson = await readJson(created);
    assert.equal(createdJson.task_id, taskId);
    const state = f.state(created);
    assert.equal(f.sent[0].url, "https://api.minimax.io/v2/video_generation");
    assert.equal(f.sent[0].headers.get("authorization"), "Bearer synthetic-original-key");
    assert.deepEqual(await f.sent[0].clone().json(), body);
    assert.equal(state.job().managed.protocol, "minimax.h3_video");
    assert.equal(state.job().managed.requestedVersion, "MiniMax-H3");
    assert.equal(state.job().event, null);

    // Idempotency conflict rejected before upstream
    await readJson(await f.create(!useManifest, textBody({ duration: 10 })), 409);
    assert.equal(f.sent.length, 1);

    // Retrieve while processing
    f.restart();
    const pending = await readJson(await f.read(!useManifest));
    assert.equal(pending.task.status, "processing");
    assert.equal(state.job().managed.terminal, null);

    // Retrieve succeeded preserves video URL and settles once
    const videoUrl = "https://cdn.minimax.example/h3-output.mp4";
    f.upstream = () => Response.json(taskPayload("succeeded", { content: { url: videoUrl } }));
    const done = await readJson(await f.read(useManifest));
    assert.equal(done.task.status, "succeeded");
    assert.equal(done.task.content.url, videoUrl);
    assert.equal(state.job().managed.terminal, "succeeded");
    assert.equal(state.job().amount, 700);
    assert.equal(f.sent[1].url, `https://api.minimax.io${getPath}`);
    assert.equal(f.sent[2].url, `https://api.minimax.io${getPath}`);

    f.loseUsageAck();
    await state.alarm();
    f.restart();
    f.advance(30_000);
    await state.alarm();
    await f.drain();
    const events = await f.events();
    assert.equal(events.length, 1);
    assert.equal(events[0].provider, "minimax");
    assert.equal(events[0].actual_cost_micros, 700);
    assert.equal(events[0].cost_basis, "policy_fixed");
    assert.equal(state.job().phase, "complete");

    // Idempotent create replay redirects to scoped retrieve path
    const replay = await f.create(!useManifest, body);
    assert.equal(replay.status, 303);
    assert.equal(replay.headers.get("location"), prefix + getPath);
    assert.equal(f.sent.filter(req => req.method === "POST").length, 1);
  });
}

test("compiled MiniMax H3: unknown dollar tariff fails closed with zero egress", { timeout: 10_000 }, async t => {
  const f = await setup(t, { fixed: null });
  for (const useManifest of [false, true]) {
    const denied = await readJson(await f.create(useManifest), 400);
    assert.equal(denied.error.code, "pricing_required");
  }
  assert.equal(f.sent.length, 0);
  assert.equal(f.budgetCalls.length, 0);
  assert.deepEqual(await f.events(), []);
});

for (const useManifest of [false, true]) {
  for (const cancelStatus of [200, 204]) {
    test(`compiled MiniMax H3 ${useManifest ? "manifest" : "native"}: DELETE ${cancelStatus} freezes observation loss without refund or polling`, { timeout: 10_000 }, async t => {
      const f = await setup(t, { pooled: true });
      const cancelAck = { task_id: taskId, action: "cancel", status: "canceled", base_resp: { status_code: 0, status_msg: "success" } };
      f.upstream = request => {
        if (request.method === "DELETE") {
          return cancelStatus === 204
            ? new Response(null, { status: 204 })
            : Response.json(cancelAck);
        }
        if (request.method === "POST") return Response.json(createdPayload());
        return Response.json(taskPayload("processing"));
      };
      const created = await f.create(useManifest);
      await readJson(created);
      const state = f.state(created);

      const canceled = await f.cancel(useManifest);
      assert.equal(canceled.status, cancelStatus);
      if (cancelStatus === 200) {
        assert.deepEqual(await canceled.json(), cancelAck);
      } else {
        assert.equal(await canceled.text(), "");
      }
      assert.deepEqual(f.sent.map(req => req.method), ["POST", "GET", "DELETE"]);
      assert.equal(f.sent[1].url, `https://api.minimax.io${getPath}`);
      assert.equal(f.sent[2].url, `https://api.minimax.io${deletePath}`);
      assert.equal(state.job().managed.terminal, null);
      assert.equal(state.job().managed.observationUnavailable, "canceled_or_deleted");
      assert.equal(state.job().amount, 700);

      await state.alarm();
      await f.drain();
      assert.equal((await f.events()).length, 1);
      assert.equal((await f.read(useManifest)).status, 410);
      assert.equal((await f.create(useManifest)).status, 410);
      f.advance(60 * 60_000);
      await state.alarm();
      assert.equal(f.sent.length, 3);
    });
  }
}

for (const manifest of [false, true]) {
  test(`compiled MiniMax H3 ${manifest ? "manifest" : "native"}: rejected DELETE keeps the running task observable`, async t => {
    const f = await setup(t, { pooled: true });
    f.upstream = request => {
      if (request.method === "POST") return Response.json(createdPayload());
      if (request.method === "DELETE") return Response.json({ error: { code: 2013 } }, { status: 400 });
      return Response.json(taskPayload("running"));
    };
    const created = await f.create(manifest);
    await readJson(created);
    const state = f.state(created);

    const rejected = await readJson(await f.cancel(manifest), 409);
    assert.equal(rejected.error.code, "minimax_h3_video_cancel_rejected");
    assert.equal(state.job().managed.observationUnavailable, undefined);
    assert.equal((await readJson(await f.read(manifest))).task.status, "running");
    assert.deepEqual(f.sent.map(request => request.method), ["POST", "GET", "DELETE", "GET"]);
    assert.equal(state.job().event, null);
    f.upstream = () => Response.json(taskPayload("succeeded"));
    assert.equal((await readJson(await f.read(manifest))).task.status, "succeeded");
    await state.alarm();
    await f.drain();
    assert.deepEqual((await f.events()).map(event => event.actual_cost_micros), [700]);
  });
}

test("compiled MiniMax H3: collector reauthorizes original caller and blocks polls after revocation or principal disablement", { timeout: 10_000 }, async t => {
  for (const revocation of ["credential_revoked", "principal_disabled"]) {
    const f = await setup(t, { pooled: true });
    const principalEmail = "h3-caller@example.com";
    await f.authority("/users/put", { email: principalEmail, record: { enabled: true, role: "user", tenantId: "default", groups: [] } });
    f.env.ACCESS_CONTROL.objects.get("policy-bindings").db.prepare("UPDATE proxy_credentials SET credential_json=? WHERE credential_id=?")
      .run(JSON.stringify({ ...f.credential, principalId: principalEmail }), "fixture");

    const created = await f.create(false);
    await readJson(created);
    const state = f.state(created);
    const originalJob = state.job();
    assert.equal(f.sent.length, 1);

    // Active caller: collector poll succeeds and advances job state
    let observed = 0;
    await collectManagedPrediction(f.env, originalJob, async () => { observed++; });
    assert.equal(observed, 1);
    assert.equal(f.sent.length, 2);

    // Bare collection authorization without h3Video context is rejected for minimax.h3_video
    await assert.rejects(
      authorizeResponseControl(f.env, { kind: "collection" }, originalJob.owner, new AbortController().signal, undefined, undefined, undefined, undefined, false, undefined, true),
    );

    // Revoke caller credential or disable principal, then verify collector poll is denied with zero upstream GET
    if (revocation === "credential_revoked") {
      await f.authority("/credentials/mutate", {
        scope: "admin",
        actor: { auth: "admin_token", email: "admin@example.com", role: "admin" },
        operation: "revoke",
        credentialId: "fixture",
      });
    } else {
      await f.authority("/users/put", { email: principalEmail, record: { enabled: false, role: "user", tenantId: "default", groups: [] } });
    }

    let deniedObserved = 0;
    await assert.rejects(collectManagedPrediction(f.env, originalJob, async () => { deniedObserved++; }));
    assert.equal(deniedObserved, 0);
    assert.equal(f.sent.length, 2, `${revocation} must prevent upstream collector GET`);
  }
});

test("compiled MiniMax H3: raw IDs, foreign callers and rotated credentials cannot access a job", { timeout: 10_000 }, async t => {
  const f = await setup(t, { pooled: true });
  await readJson(await f.read(), 409);
  assert.equal(f.sent.length, 0);
  await readJson(await f.create());
  f.restart();
  await f.authority("/credentials/mutate", {
    scope: "admin",
    actor: { auth: "admin_token", email: "fixture@example.com", role: "admin" },
    operation: "create",
    credentialId: "second",
    credential: f.credential,
  });
  await readJson(await f.read(true, { headers: { authorization: "Bearer clawrouter-live-second-fixture-secret" } }), 409);
  await putGrantCredentials(f.env, grantKey, { provider: "minimax", kind: "api_key", enabled: true, credential: "synthetic-replacement" });
  assert.equal((await readJson(await f.read(), 503)).error.code, "response_owner_unavailable");
  assert.equal(f.sent.length, 1);
});

test("upgrade and rollback compatibility: pre-change SQLite rows settle and coexist with minimax.h3_video", { timeout: 10_000 }, async t => {
  const f = await setup(t, { pooled: true });
  const now = Date.now();
  const scope = await continuationScope({
    authType: "proxy_key",
    policyId: "fixture",
    credentialId: "fixture",
    principalId: null,
    policy: f.policy,
  });
  const scopeObj = f.env.ACCESS_CONTROL.get(scope);
  const scopeFixture = f.env.ACCESS_CONTROL.objects.get(scope);
  // Seed pre-change responses_background table schema and persisted rows from
  // origin/main (cae337c1c47f) BEFORE candidate code opens the scope DO.
  scopeFixture.db.exec(`
    CREATE TABLE IF NOT EXISTS responses_background (
      job_id TEXT PRIMARY KEY,
      phase TEXT NOT NULL,
      admitted_at_ms INTEGER NOT NULL,
      next_action_ms INTEGER,
      job_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS responses_background_due ON responses_background(next_action_ms);
  `);

  const preOutboxId = "bg_11111111111111111111111111111111";
  const preTombstoneId = "bg_22222222222222222222222222222222";
  const preReplicateId = "bg_33333333333333333333333333333333";
  const preTombstoneKey = await sha256Hex("pre-change-v1-idempotency");
  const preTombstoneDigest = await sha256Hex("pre-change-v1-request");
  const preOutboxEventId = "usage_pre_change_v1_outbox";

  const preOutboxRow = {
    id: preOutboxId,
    phase: "outbox",
    admittedAt: now - 5_000,
    observeUntil: now + backgroundObservationMs,
    autoRetryUntil: now + backgroundReplayMs,
    replayUntil: now + backgroundReplayMs,
    eventId: preOutboxEventId,
    requestId: "req_pre_change_v1_outbox",
    amount: 700,
    basis: "policy_fixed",
    usage: "pending",
    settlements: [],
    lastError: null,
    managed: {
      protocol: "minimax.video",
      providerId: "minimax",
      requestedVersion: "MiniMax-Hailuo-2.3",
      idempotencyKey: await sha256Hex("pre-change-v1-outbox"),
      requestDigest: await sha256Hex("pre-change-v1-outbox-req"),
      route: { pathParams: {}, organization: null, project: null },
      policyGeneration: "g1",
      submission: "bound",
      upstreamId: "v1_task_pre_upgrade",
      terminal: "succeeded",
    },
    owner: {
      providerId: "minimax",
      endpointId: "video_create",
      grantKey,
      lineage: "pre-upgrade-lineage",
      routeSha256: "a".repeat(64),
      policyGeneration: "g1",
    },
    facts: null,
    legs: [],
    reservedMicros: 700,
    route: { pathParams: {}, organization: null, project: null },
    stream: false,
    responseId: "v1_task_pre_upgrade",
    egress: true,
    dispatchClaimed: true,
    event: {
      id: preOutboxEventId,
      type: "clawrouter.usage.v1",
      occurred_at_ms: now - 2_000,
      tenant_id: "tenant",
      grant_key: grantKey,
      grant_lane: "api_key",
      policy_id: "fixture",
      credential_id: "fixture",
      principal_id: null,
      auth_type: "proxy_key",
      session_id: null,
      agent_id: null,
      parent_agent_id: null,
      project_id: null,
      client: null,
      key_id: "fixture",
      request_id: "req_pre_change_v1_outbox",
      trace_id: null,
      span_id: null,
      compound_request_id: null,
      compound_request_stage: null,
      compound_request_index: null,
      compound_request_size: null,
      compound_request_started_at_ms: null,
      provider: "minimax",
      capability: "media.predict",
      request_format: "minimax.video_create",
      model: "minimax/MiniMax-Hailuo-2.3",
      input_tokens: null,
      output_tokens: null,
      total_tokens: null,
      cached_input_tokens: null,
      cache_write_input_tokens: null,
      reserved_cost_micros: 700,
      actual_cost_micros: 700,
      reserved_input_tokens: null,
      reserved_output_tokens: null,
      pricing_ref: null,
      pricing_effective_at: null,
      cost_basis: "policy_fixed",
      status_code: 200,
      requested_service_tier: null,
      served_service_tier: null,
      duration_ms: 3_000,
      content_retained: false,
      content_ref: null,
      status: "success",
    },
    nextAttemptAt: now - 1_000,
    attempts: 1,
    contentRef: null,
  };

  const preTombstoneRow = {
    id: preTombstoneId,
    phase: "complete",
    admittedAt: now - 10_000,
    observeUntil: now + backgroundObservationMs,
    autoRetryUntil: now + backgroundReplayMs,
    replayUntil: now + backgroundReplayMs,
    eventId: "usage_pre_change_v1_done",
    requestId: "req_pre_change_v1_done",
    amount: 700,
    basis: "policy_fixed",
    usage: "stored",
    settlements: ["settled"],
    lastError: null,
    managed: {
      protocol: "minimax.video",
      providerId: "minimax",
      requestedVersion: "MiniMax-Hailuo-2.3",
      idempotencyKey: preTombstoneKey,
      requestDigest: preTombstoneDigest,
      route: { pathParams: {}, organization: null, project: null },
      policyGeneration: "g1",
      submission: "bound",
      upstreamId: "v1_task_done",
      terminal: "succeeded",
    },
  };

  const preReplicateRow = {
    id: preReplicateId,
    phase: "complete",
    admittedAt: now - 4_000,
    observeUntil: now + backgroundObservationMs,
    autoRetryUntil: now + backgroundReplayMs,
    replayUntil: now + backgroundReplayMs,
    eventId: "usage_pre_change_replicate",
    requestId: "req_pre_change_replicate",
    amount: 700,
    basis: "policy_fixed",
    usage: "stored",
    settlements: ["settled"],
    lastError: null,
    managed: {
      protocol: "replicate.predictions",
      requestedVersion: "d".repeat(64),
      idempotencyKey: await sha256Hex("pre-change-rep-key"),
      requestDigest: await sha256Hex("pre-change-rep-req"),
      route: { pathParams: {}, organization: null, project: null },
      policyGeneration: "g1",
      submission: "bound",
      upstreamId: "pred_pre_upgrade",
      terminal: "succeeded",
    },
  };

  const insert = scopeFixture.db.prepare(
    "INSERT INTO responses_background (job_id, phase, admitted_at_ms, next_action_ms, job_json) VALUES (?, ?, ?, ?, ?)",
  );
  insert.run(preOutboxRow.id, preOutboxRow.phase, preOutboxRow.admittedAt, preOutboxRow.nextAttemptAt, JSON.stringify(preOutboxRow));
  insert.run(preTombstoneRow.id, preTombstoneRow.phase, preTombstoneRow.admittedAt, null, JSON.stringify(preTombstoneRow));
  insert.run(preReplicateRow.id, preReplicateRow.phase, preReplicateRow.admittedAt, null, JSON.stringify(preReplicateRow));

  // Upgrade transition: candidate DO opens pre-change SQLite state cleanly.
  f.restart();
  const store = new BackgroundStore({
    exec(query, ...bindings) {
      const stmt = scopeFixture.db.prepare(query);
      if (stmt.columns().length) return stmt.all(...bindings);
      stmt.run(...bindings);
      return [];
    },
  });
  assert.equal(store.get(preOutboxId)?.managed?.protocol, "minimax.video");
  assert.equal(store.get(preTombstoneId)?.phase, "complete");
  assert.equal(store.get(preReplicateId)?.managed?.protocol, "replicate.predictions");
  assert.equal(store.get(preReplicateId)?.managed?.providerId, undefined);

  // Pre-change tombstone replay guard stays enforced after upgrade.
  const replayed = store.managedRetry({
    protocol: "minimax.video",
    providerId: "minimax",
    requestedVersion: "MiniMax-Hailuo-2.3",
    idempotencyKey: preTombstoneKey,
    requestDigest: preTombstoneDigest,
  }, "g1");
  assert.equal(replayed?.id, preTombstoneId);
  assert.throws(() => store.managedRetry({
    protocol: "minimax.video",
    providerId: "minimax",
    requestedVersion: "MiniMax-Hailuo-2.3",
    idempotencyKey: preTombstoneKey,
    requestDigest: "f".repeat(64),
  }, "g1"), error => error.code === "idempotency_conflict");

  // Candidate alarm settles the pre-change outbox job once at its original tariff.
  await scopeFixture.object.alarm();
  await f.drain();
  const afterUpgradeEvents = await f.events();
  assert.equal(afterUpgradeEvents.length, 1);
  assert.equal(afterUpgradeEvents[0].id, preOutboxEventId);
  assert.equal(afterUpgradeEvents[0].actual_cost_micros, 700);
  assert.equal(afterUpgradeEvents[0].cost_basis, "policy_fixed");
  assert.equal(store.get(preOutboxId)?.phase, "complete");

  // Follow-up session in the upgraded DB admits, polls, and settles a new minimax.h3_video job.
  const created = await f.create(false, textBody({ model: "MiniMax-H3", resolution: "768P", duration: 6, ratio: "16:9" }));
  await readJson(created);
  const h3State = f.state(created);
  assert.equal(h3State.job().managed.protocol, "minimax.h3_video");
  f.upstream = () => Response.json(taskPayload("succeeded", { content: { url: "https://cdn.minimax.example/upgraded.mp4" } }));
  await readJson(await f.read(false));
  await h3State.alarm();
  await f.drain();
  const afterH3Events = await f.events();
  assert.equal(afterH3Events.length, 2);
  assert.equal(afterH3Events[1].actual_cost_micros, 700);
  assert.equal(h3State.job().phase, "complete");

  // Rollback compatibility: simulate rolling back the provider catalog so
  // h3_video_create is no longer declared while an observing minimax.h3_video
  // job remains in SQLite. Existing rows stay readable, collection fails closed
  // without replaying POST or corrupting sibling jobs, and expiry settles once.
  f.upstream = request => request.method === "POST"
    ? Response.json(createdPayload("h3_rollback_task"))
    : Response.json(taskPayload("processing"));
  const rollbackCreated = await f.create(
    false,
    textBody({ model: "MiniMax-H3", resolution: "768P", duration: 8, ratio: "16:9" }),
    { headers: { "Idempotency-Key": "h3-rollback-job" } },
  );
  await readJson(rollbackCreated);
  const rollbackState = f.state(rollbackCreated);
  const postCountBeforeRollback = f.sent.filter(req => req.method === "POST").length;

  const savedEndpoints = f.provider.endpoints.slice();
  f.provider.endpoints = f.provider.endpoints.filter(ep => !ep.id.startsWith("h3_video_"));
  try {
    f.restart();
    // Row remains readable via BackgroundStore and scope lookup without crash.
    assert.equal(store.get(rollbackState.id)?.managed?.protocol, "minimax.h3_video");
    const statusResp = await scopeObj.fetch("https://scope/responses-background", {
      method: "POST",
      body: JSON.stringify({ action: "get", id: rollbackState.id }),
    });
    assert.equal(statusResp.status, 200);
    assert.equal((await statusResp.json()).managed.protocol, "minimax.h3_video");

    // Pre-change tombstone replay still succeeds alongside persisted H3 rows.
    assert.equal(store.managedRetry({
      protocol: "minimax.video",
      providerId: "minimax",
      requestedVersion: "MiniMax-Hailuo-2.3",
      idempotencyKey: preTombstoneKey,
      requestDigest: preTombstoneDigest,
    }, "g1")?.id, preTombstoneId);

    // Rolled-back alarm cannot dispatch a new POST and settles once on expiry.
    await rollbackState.alarm();
    await f.drain();
    assert.equal(f.sent.filter(req => req.method === "POST").length, postCountBeforeRollback);
    f.advance(backgroundObservationMs + 1_000);
    await rollbackState.alarm();
    await f.drain();
    const afterRollbackEvents = await f.events();
    assert.equal(afterRollbackEvents.length, 3);
    assert.equal(afterRollbackEvents[2].actual_cost_micros, 700);
    assert.equal(rollbackState.job().phase, "complete");
  } finally {
    f.provider.endpoints = savedEndpoints;
  }
});
