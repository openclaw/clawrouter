import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { startWorkerdFixture } from "../../test/helpers/workerd.mjs";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9i0AAAAASUVORK5CYII=";
const largePayloadSize = 3 * 1024 * 1024 + 512 * 1024;

const router = soft => [
  "const soft = " + JSON.stringify(soft) + ";",
  'import worker from "./worker/index.ts";',
  'export * from "./worker/index.ts";',
  'import { BudgetLedgerObject as Budget, ingestUsage } from "./worker/ledgers.ts";',
  'import { usageStub } from "./worker/usage-ledger-client.ts";',
  'import { sha256Hex } from "./worker/utils.ts";',
  'export class BudgetLedgerObject extends Budget { constructor(state) { super(state); this.sql = state.storage.sql; } async fetch(request) { if (new URL(request.url).pathname === "/rows") return Response.json([...this.sql.exec("SELECT * FROM budget_reservations")]); return super.fetch(request); } }',
  "export default { ...worker, async fetch(request, env, context) {",
  " const path = new URL(request.url).pathname;",
  ' if (path === "/fixture/setup") {',
  '  const stub = env.ACCESS_CONTROL.get(env.ACCESS_CONTROL.idFromName("policy-bindings"));',
  '  const policy = { enabled: true, generation: "g1", providers: ["minimax"], tenantId: "tenant", monthlyBudgetMicros: 20000000, ...(soft ? { budgetMode: "soft" } : { requestCostMicros: 700 }), retainRequestContent: false };',
  '  for (const [p, body] of [["/policies/initialize-all", [{ policyId: "fixture", policy }]], ["/credentials/initialize-all", [{ credentialId: "fixture", credential: { enabled: true, secretSha256: await sha256Hex("fixture-key"), policyId: "fixture", policyGeneration: "g1" } }]], ["/connections/initialize-all", [{ providerId: "minimax", enabled: true, monthlyBudgetMicros: 20000000 }]]]) {',
  '   const r = await stub.fetch("https://owner" + p, { method: "POST", body: JSON.stringify(body) }); if (!r.ok) return r;',
  "  }",
  "  return Response.json({ ok: true });",
  " }",
  ' if (path === "/fixture/rows") return env.BUDGET_LEDGER.get(env.BUDGET_LEDGER.idFromName(new URL(request.url).searchParams.get("name"))).fetch("https://budget/rows");',
  ' if (path === "/fixture/usage") return usageStub(env, "tenant", "fixture").fetch("https://usage/snapshot?events=admin");',
  ' return worker.fetch(request, { ...env, MINIMAX_API_KEY: "synthetic-workerd-minimax-key", USAGE_QUEUE: { send: event => ingestUsage(env, event) } }, context);',
  "}};",
].join("\n");

const upstream = [
  "const largeSize = " + largePayloadSize + ";",
  "export default { async fetch(request) {",
  ' if (request.headers.get("authorization") !== "Bearer synthetic-workerd-minimax-key") throw Error("unexpected auth");',
  " const url = new URL(request.url);",
  ' if (url.origin !== "https://api.minimax.io" || !["/v1/images/generations", "/v1/images/edits"].includes(url.pathname)) throw Error("unexpected fixture upstream " + request.url);',
  " const body = await request.json();",
  ' if (!["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"].includes(body.model) || body.response_format !== "b64_json" || body.stream === true) throw Error("unexpected H3 image contract");',
  ' if (url.pathname === "/v1/images/edits" && (!Array.isArray(body.images) || body.images.length < 1)) throw Error("missing edit images");',
  ' const payload = JSON.stringify({ created: 1700000000, data: [{ b64_json: "B".repeat(largeSize) }], usage: { prompt_tokens: 42, completion_tokens: 1000, total_tokens: 1042 } });',
  " const bytes = new TextEncoder().encode(payload); let offset = 0;",
  ' return new Response(new ReadableStream({ pull(c) { if (offset === bytes.length) return c.close(); const end = Math.min(bytes.length, offset + 8192); c.enqueue(bytes.subarray(offset, end)); offset = end; } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });',
  "}};",
].join("\n");

for (const [mode, soft, expectedCost, expectedBasis] of [
  ["policy_fixed", false, 700, "policy_fixed"],
  ["soft_unpriced", true, 0, "unpriced_usage"],
]) test("real workerd MiniMax H3 image runtime (" + mode + ") advertises catalog, streams >3.5 MiB base64, and settles SQLite ledgers", { timeout: 60000 }, async () => {
  const scratch = join(process.cwd(), ".artifacts");
  await mkdir(scratch, { recursive: true });
  const temporary = await mkdtemp(join(scratch, "minimax-h3-runtime-"));
  let worker;
  try {
    worker = await startWorkerdFixture(temporary, router(soft), upstream);
    assert.equal((await worker.dispatchFetch("https://router.example/fixture/setup")).status, 200);

    const authHeaders = { authorization: "Bearer clawrouter-live-fixture-fixture-key" };
    const catalogRes = await worker.dispatchFetch("https://router.example/v1/catalog", { headers: authHeaders });
    assert.equal(catalogRes.status, 200, await errorBody(catalogRes));
    const catalog = await catalogRes.json();
    const minimax = catalog.providers.find(p => p.id === "minimax");
    assert.ok(minimax);
    for (const modelId of ["minimax/MiniMax-H3-Image", "minimax/MiniMax-H3-Image-Highspeed"]) {
      assert.ok(minimax.models.some(m => m.id === modelId && m.capabilities.includes("image.generate")), modelId);
      for (const [endpoint, route] of [
        ["images_generations", "/v1/native/minimax/v1/images/generations"],
        ["images_edits", "/v1/native/minimax/v1/images/edits"],
      ]) {
        const offer = minimax.offers.find(o => o.endpoint === endpoint && o.modelId === modelId);
        assert.ok(offer, `${endpoint} ${modelId}`);
        assert.equal(offer.routeKind, "native");
        assert.equal(offer.route, route);
        assert.equal(offer.eligible, true);
      }
    }
    assert.ok(minimax.routes.some(r => r.endpoint === "images_generations" && r.requestFormat === "minimax.h3_images_generations" && r.responseFormat === "minimax.h3_images"));
    assert.ok(minimax.routes.some(r => r.endpoint === "images_edits" && r.requestFormat === "minimax.h3_images_edits" && r.responseFormat === "minimax.h3_images"));

    const calls = [
      { path: "/v1/native/minimax/v1/images/generations", manifest: false, body: { model: "MiniMax-H3-Image", prompt: "synthetic workerd gen", response_format: "b64_json", area: "4K", aspect_ratio: "16:9" } },
      { path: "/v1/proxy/minimax/images_generations", manifest: true, body: { model: "minimax/MiniMax-H3-Image-Highspeed", prompt: "synthetic workerd manifest gen", response_format: "b64_json", size: "1024x1024" } },
      { path: "/v1/native/minimax/v1/images/edits", manifest: false, body: { model: "MiniMax-H3-Image", prompt: "synthetic workerd edit", images: [{ image_url: png }], response_format: "b64_json", output_format: "webp", output_compression: 85 } },
      { path: "/v1/proxy/minimax/images_edits", manifest: true, body: { model: "minimax/MiniMax-H3-Image-Highspeed", prompt: "synthetic workerd manifest edit", images: [{ image_url: png }], response_format: "b64_json" } },
    ];
    for (const item of calls) {
      const response = await worker.dispatchFetch("https://router.example" + item.path, {
        method: "POST",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify(item.manifest ? { body: item.body } : item.body),
      });
      assert.equal(response.status, 200, item.path + ": " + await errorBody(response));
      const payload = await response.json();
      assert.equal(payload.data[0].b64_json.length, largePayloadSize);
      assert.equal(payload.data[0].b64_json[0], "B");
    }

    const snapshot = await (await worker.dispatchFetch("https://router.example/fixture/usage")).json();
    assert.equal(snapshot.summary.requestCount, calls.length);
    assert.equal(snapshot.summary.actualCostMicros, calls.length * expectedCost);
    for (const event of snapshot.events) {
      assert.equal(event.provider, "minimax");
      assert.equal(event.actual_cost_micros, expectedCost);
      assert.equal(event.cost_basis, expectedBasis);
      assert.equal(event.input_tokens, null);
      assert.equal(event.output_tokens, null);
      assert.equal(event.total_tokens, null);
      assert.equal(event.content_ref, null);
    }

    for (const name of ["tenant:fixture", "provider:minimax"]) {
      const rows = await (await worker.dispatchFetch("https://router.example/fixture/rows?name=" + name)).json();
      assert.equal(rows.length, calls.length);
      for (const row of rows) {
        assert.equal(row.settled, 1);
        assert.equal(row.reserved_micros, expectedCost);
      }
    }
  } finally {
    await worker?.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
});

async function errorBody(response) {
  return response.ok ? "" : await response.clone().text();
}
