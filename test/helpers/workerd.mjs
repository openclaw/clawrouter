import { readFileSync } from "node:fs";
import { getStaticTOMLValue, parseTOML } from "toml-eslint-parser";
import { createRequire } from "node:module";

// Reuse Wrangler's locked workerd and bundler; all outbound traffic stays in the fixture.
const require = createRequire(import.meta.resolve("wrangler/package.json"));
const deploymentRuntime = getStaticTOMLValue(parseTOML(readFileSync(new URL("../../wrangler.toml", import.meta.url), "utf8")));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const { build } = require("esbuild");

export function workerdRequestContext(requestContext = false, flags = []) {
  if (typeof requestContext !== "boolean") throw new TypeError("requestContext must be boolean");
  return { external: requestContext ? ["node:async_hooks"] : [], flags: requestContext ? [...new Set([...flags, "nodejs_als"])] : [...flags] };
}

export async function startWorkerdFixture(temporary, routerScript, upstreamScript, options) {
  const context = workerdRequestContext(options?.requestContext, deploymentRuntime.compatibility_flags);
  const bundle = await build({ ...(context.external.length ? { external: context.external } : {}), stdin: { contents: routerScript, resolveDir: process.cwd(), sourcefile: "websocket-fixture.ts", loader: "ts" }, write: false, bundle: true, format: "esm", platform: "browser", target: "es2022", logLevel: "silent" });
  return startBundledWorkerdFixture(temporary, bundle.outputFiles[0].text, upstreamScript, options);
}

// preventEviction: local workerd runs every Durable Object on the router's thread;
// idle eviction (~10s) closes SQLite synchronously and stalls the whole runtime.
// Wall-clock cadence fixtures opt out; production objects are not co-scheduled.
// hotCache: fixtures exercise per-request authority semantics unless they opt in
// to the production isolate hot cache (load harness, hot-path smoke).
// bindings: fixture-only overrides (e.g. synthetic provider keys); never source
// production environment changes or real credentials for native tests.
export async function startBundledWorkerdFixture(temporary, routerScript, upstreamScript, { persistencePath, upstreamDurableObjects, queueConsumer, preventEviction, log, r2Buckets, hotCache = false, bindings = {}, directRouter = false, directUpstream = false, requestContext = false } = {}) {
  const routerContext = workerdRequestContext(requestContext, deploymentRuntime.compatibility_flags);
  const mf = new Miniflare(convertV4MiniflareOptions({ ...(log ? { log } : {}), resourceTmpPath: temporary, ...(persistencePath ? { resourcePersistencePath: persistencePath } : {}), workers: [{
    name: "router", modules: true, script: routerScript, compatibilityDate: deploymentRuntime.compatibility_date, compatibilityFlags: routerContext.flags,
    // Opt in only when testing real client-disconnect signals at this Worker.
    ...(directRouter === true ? { unsafeDirectSockets: [{ host: "127.0.0.1", port: 0 }] } : {}),
    bindings: { OPENAI_API_KEY: "fixture-upstream-key", ...(hotCache ? {} : { CLAWROUTER_HOT_CACHE_MAX_AGE_SECONDS: "0" }), ...bindings },
    kvNamespaces: ["POLICY_KV"], r2Buckets,
    durableObjects: Object.fromEntries([["ACCESS_CONTROL", "PolicyBindingIndexObject"], ["BUDGET_LEDGER", "BudgetLedgerObject"], ["USAGE_LEDGER", "UsageLedgerObject"], ["GRANT_CREDENTIALS", "GrantCredentialObject"]].map(([binding, className]) => [binding, { className, useSQLite: true, ...(preventEviction ? { unsafePreventEviction: true } : {}) }])),
    queueProducers: { USAGE_QUEUE: "usage" }, queueConsumers: { usage: queueConsumer ?? { maxBatchSize: 1, maxBatchTimeout: 0 } },
    outboundService: "upstream",
  }, { name: "upstream", modules: true, script: upstreamScript, durableObjects: upstreamDurableObjects, compatibilityDate: "2026-06-05", compatibilityFlags: ["enable_request_signal"],
    ...(directUpstream ? { unsafeDirectSockets: [{ host: "127.0.0.1", port: 0 }] } : {}),
  }] }));
  return awaitWorkerdFixtureReady(mf);
}

export async function awaitWorkerdFixtureReady(mf) {
  try {
    await mf.ready;
    return mf;
  } catch (error) {
    try {
      await mf.dispose();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Worker fixture readiness and disposal failed");
    }
    throw error;
  }
}
