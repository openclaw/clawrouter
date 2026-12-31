import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { nativeCodexClient } from "../scripts/native-codex-client.mjs";
import { patchSucceeded } from "./helpers/codex-task-upstream.mjs";
import { cleanupFixture } from "./helpers/fixture-cleanup.mjs";

const binary = process.env.CLAWROUTER_CODEX_BINARY;
assert.ok(binary, "CLAWROUTER_CODEX_BINARY must point to an official Codex installation");
const router = 'export { default } from "./worker/index.ts"; export * from "./worker/index.ts";';
const upstream = await readFile(new URL("./helpers/codex-task-upstream.mjs", import.meta.url), "utf8");
const model = "gpt-5.5";
const secret = "synthetic-task-secret";
const key = `clawrouter-live-fixture-${secret}`;
const developer = "fixture-developer-marker";

async function startServer(root, route) {
  if (route === "direct") {
    const require = createRequire(import.meta.resolve("wrangler/package.json"));
    const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
    return new Miniflare(convertV4MiniflareOptions({
      host: "127.0.0.1", port: 0, resourceTmpPath: root,
      workers: [{ name: "upstream", modules: true, script: upstream, compatibilityDate: "2026-06-05" }],
    }));
  }
  const { startWorkerdFixture } = await import("./helpers/workerd.mjs");
  return startWorkerdFixture(root, router, upstream, { preventEviction: true });
}

async function routeConfig(mf, route, bundled) {
  const { origin } = await mf.ready;
  if (route === "direct") return { catalog: bundled, base: origin + "/v1" };
  const { buildCodexCatalog } = await import("../scripts/codex-catalog.mjs");
  const kv = await mf.getKVNamespace("POLICY_KV", "router");
  await kv.put("policies/fixture", JSON.stringify({
    enabled: true, generation: "g1", providers: ["openai"], tenantId: "default",
    monthlyBudgetMicros: null, requestCostMicros: 1, retainRequestContent: false,
    grantRouting: { strategy: "round_robin", stickiness: "none", failover: true },
  }));
  await kv.put("credentials/fixture", JSON.stringify({
    enabled: true, secretSha256: createHash("sha256").update(secret).digest("hex"), policyId: "fixture", policyGeneration: "g1",
  }));
  await kv.put("connections/openai", JSON.stringify({ providerId: "openai", enabled: true, monthlyBudgetMicros: null }));
  if (route === "pool") {
    const grants = await mf.getDurableObjectNamespace("GRANT_CREDENTIALS", "router");
    for (const account of ["a", "b"]) {
      const id = `oauth/fixture/account-${account}`;
      const grant = { provider: "openai", kind: "api_key", enabled: true, credential: `fixture-account-${account}` };
      const saved = await grants.get(grants.idFromName(id)).fetch("https://example.test/put", {
        method: "POST", body: JSON.stringify({ key: id, grant, preserveUnspecifiedSecrets: false }),
      });
      assert.equal(saved.status, 200);
    }
  }
  const response = await fetch(origin + "/v1/catalog", { headers: { authorization: `Bearer ${key}` } });
  assert.equal(response.status, 200);
  const { catalog, nativeBasePath } = buildCodexCatalog(await response.json(), bundled, "openai");
  return { catalog, base: origin + nativeBasePath };
}

function script(marker, negative) {
  return { model, marker, developer, items: [
    {
      id: "fc_read", type: "function_call", call_id: "call_read", name: negative ? "fixture_unknown_shell" : "exec_command",
      arguments: JSON.stringify({ cmd: "cat marker.txt", login: false }),
    },
    {
      id: "ct_patch", type: "custom_tool_call", call_id: "call_patch", name: "apply_patch",
      input: "*** Begin Patch\n*** Add File: result.txt\n+patched-738\n*** End Patch\n",
    },
    { id: "msg_done", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Fixture finished.", annotations: [] }] },
  ] };
}

async function runTurn(client, cwd, signal) {
  const rpc = (method, params) => client.rpc(method, params).catch(() => {
    throw new Error(`Codex RPC failed: ${method}`);
  });
  await rpc("initialize", { clientInfo: { name: "task_fixture", version: "1.0.0" }, capabilities: { experimentalApi: true } });
  client.child.stdin.write('{"method":"initialized"}\n');
  const { thread } = await rpc("thread/start", {
    model, modelProvider: "fixture", cwd, ephemeral: true, approvalPolicy: "never", sandbox: "workspace-write",
  });
  const { turn } = await rpc("turn/start", {
    threadId: thread.id, input: [{ type: "text", text: "Read marker.txt. Create result.txt with patched-738." }],
  });
  while (!client.errors.length && client.child.exitCode === null) {
    const done = client.notifications.find(event => event.method === "turn/completed" && event.params.turn.id === turn.id);
    if (done) return done.params.turn.status;
    await delay(40, undefined, { signal });
  }
  throw new Error("Codex stopped before turn completion");
}

function checkTask({ status, requests, patched }, route) {
  assert.equal(status, "completed");
  assert.deepEqual(requests.map(r => r.account), route === "pool" ? ["a", "b", "a"] : ["single", "single", "single"]);
  assert.ok(requests.every(r => r.developer), "missing developer instructions");
  assert.ok(requests[2].patch, "patch did not report success");
  assert.ok(patched, "wrong result.txt contents");
  assert.ok(requests[1].read, "missing marker in read result");
}

async function runTask(t, route, negative) {
  const root = await mkdtemp(join(tmpdir(), "codex-task-"));
  const home = join(root, "home"), cwd = join(root, "work"), marker = randomUUID();
  let mf, client;
  t.after(() => cleanupFixture([
    () => client?.close(), () => mf?.dispose(),
    () => rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 }),
  ]));
  await mkdir(home);
  await mkdir(cwd);
  const scratch = join(root, "scratch");
  await mkdir(scratch);
  await writeFile(join(cwd, "marker.txt"), marker);
  const env = {
    HOME: home, CODEX_HOME: home, PATH: "/usr/bin:/bin", TMPDIR: scratch,
    FIXTURE_KEY: route === "direct" ? "fixture-upstream-key" : key,
  };
  const modelsResult = spawnSync(binary, ["-c", "features.plugins=false", "debug", "models", "--bundled"], {
    cwd: home, env, encoding: "utf8", timeout: 20_000, maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
  });
  assert.equal(modelsResult.status, 0, "could not read bundled Codex models");
  const bundled = JSON.parse(modelsResult.stdout);
  mf = await startServer(root, route);
  const server = await mf.getWorker("upstream");
  const setup = await server.fetch("https://example.test/plan", { method: "POST", body: JSON.stringify(script(marker, negative)) });
  assert.equal(setup.status, 204);
  const { catalog, base } = await routeConfig(mf, route, bundled);
  assert.ok(catalog.models.some(entry => entry.slug === model), "missing model descriptor");
  const models = join(home, "models.json");
  await writeFile(models, JSON.stringify(catalog));
  await writeFile(join(home, "config.toml"), `model = "${model}"
model_provider = "fixture"
model_catalog_json = ${JSON.stringify(models)}
developer_instructions = "${developer}"
web_search = "disabled"
approval_policy = "never"
sandbox_mode = "workspace-write"
cli_auth_credentials_store = "file"
chatgpt_base_url = "${new URL(base).origin}/control"
[model_providers.fixture]
name = "Fixture"
base_url = "${base}"
wire_api = "responses"
env_key = "FIXTURE_KEY"
requires_openai_auth = false
supports_websockets = false
request_max_retries = 0
stream_max_retries = 0
stream_idle_timeout_ms = 8000
`);
  client = nativeCodexClient(t, binary, home, env);
  const status = await runTurn(client, cwd, t.signal);
  const requests = await (await server.fetch("https://example.test/observations")).json();
  const result = await readFile(join(cwd, "result.txt"), "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  return { status, requests, patched: result === "patched-738\n" };
}

test("Codex HTTP direct: read marker then apply patch", { timeout: 60_000 }, async t => {
  const result = await runTask(t, "direct", false);
  checkTask(result, "direct");
  await t.test("reject a reported patch failure even after the file was written", () => {
    const output = "Exit code: 1\nWall time: 0 seconds\nOutput:\nSuccess. Updated the following files:\nA result.txt\n";
    const failed = { type: "custom_tool_call_output", call_id: "call_patch", output };
    const unrelated = { ...failed, call_id: "other", output: output.replace("code: 1", "code: 0") };
    result.requests[2].patch = patchSucceeded([unrelated, failed]);
    assert.throws(() => checkTask(result, "direct"), /patch did not report success/);
  });
});

test("Codex HTTP direct: reject an unsupported read despite the completed turn and patch", { timeout: 60_000 }, async t => {
  const result = await runTask(t, "direct", true);
  assert.ok(result.requests[1]?.unsupported, "control did not report an unsupported tool");
  assert.throws(() => checkTask(result, "direct"), /missing marker in read result/);
});

for (const route of ["single", "pool"]) {
  test(`Codex HTTP ${route}: read marker then apply patch`, { timeout: 60_000 }, async t => {
    checkTask(await runTask(t, route, false), route);
  });
}
