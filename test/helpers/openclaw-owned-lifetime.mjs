import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

function assertProof(proof) {
  assert.equal(proof.accepted, true, JSON.stringify(proof));
  assert.equal(proof.settled, proof.operations); assert.equal(proof.readers, proof.unlocked);
  assert.equal(proof.rejected, proof.qualifiedReadRejections ?? 0);
}

// Each consumer phase gets its own observer implementation and retirement proof.
export function ownedLifetime(fixtureText, expectedOwner, adaptations = []) {
  // One implementation, reused as source. No Qianfan runtime evidence transfers.
  const donor = readFileSync(new URL("../fixtures/openclaw-qianfan-contract.test.ts", import.meta.url), "utf8");
  const start = donor.indexOf("type OriginalOperation ="), end = donor.indexOf("// END ORIGINAL LIFETIME OBSERVERS");
  assert.ok(start >= 0 && end > start);
  let observerSource = donor.slice(start, end);
  for (const [before, after] of adaptations) {
    assert.equal(observerSource.split(before).length, 2, "exact observer adaptation preimage");
    observerSource = observerSource.replace(before, after);
  }
  const observerCode = stripTypeScriptTypes(observerSource);
  const { preserveFailures, createLifetimeObserver, createRequestBindings } = new Function(observerCode + "; return { preserveFailures, createLifetimeObserver, createRequestBindings };")();
  const marker = "/* OWNED_LIFETIME_IMPLEMENTATION */";
  assert.equal(fixtureText.split(marker).length, 2);
  const assembledFixture = fixtureText.replace(marker, observerSource);

  async function retire(mf, acceptedConsumer) {
    let upstream;
    await preserveFailures(async () => {
      upstream = await (await (await mf.getWorker("upstream")).fetch("https://fixture.example/retire")).json(); assertProof(upstream);
      assert.deepEqual(upstream.sourceCancellation, { ownerId: expectedOwner, claimed: true, cancelled: true, expired: false, cancelCalls: 1, cancelReturned: 1, pending: 0, failed: 0 });
    }, [async () => {
      const response = await mf.dispatchFetch("https://fixture.example/fixture/retire", { method: "POST", body: JSON.stringify({ sourceCancellation: upstream?.sourceCancellation, acceptedConsumer }) });
      assertProof(await response.json());
    }]);
  }

  return { observerSource, observerCode, marker, assembledFixture, preserveFailures, retire,
    createLifetimeObserver, createRequestBindings };
}

export function chatRouterSource({
  observerCode, cases, nativePath, upstreamUrl, provider, label, invalidToken, fallbackKey, fallbackValue,
}) {
  return `import handler from "./worker/index.ts"; export * from "./worker/index.ts";
import { putGrantCredentials } from "./worker/grant-credentials.ts";
import { HttpOperation } from "./worker/http-operation.ts";
import { qianfanOutcome } from "qianfan-outcome-witness";
${observerCode}
const cases = ${JSON.stringify(cases)}, ingress = createRequestBindings(), outbound = createRequestBindings();
let sourceCancellation, acceptedConsumer = false;
const lifetime = createLifetimeObserver(undefined, { ownerId: "${provider}_cancel", source: () => acceptedConsumer ? sourceCancellation : undefined, outcome: op => qianfanOutcome.current.matches(op) });
qianfanOutcome.current = createWorkerOutcomeWitness(lifetime, ingress.bindings, outbound.bindings, HttpOperation);
for (const row of cases) {
  const id = "${provider}_" + row.id;
  ingress.expect(id, "chat", ${JSON.stringify(nativePath)}, "POST", row.id === "invalid" ? ${JSON.stringify(invalidToken)} : "clawrouter-live-" + id + "-fixture-secret");
  if (!row.denied) outbound.expect(id, "chat", ${JSON.stringify(upstreamUrl)}, "POST", "synthetic-${provider}-" + row.id);
}
const originalFetch = globalThis.fetch;
lifetime.patch(globalThis, "fetch", function (...args) {
  const owner = outbound.claim(args[0], args[1], "chat");
  owner.ingress = ingress.bindings.find(row => row.id === owner.id && row.claimed);
  if (!owner.ingress) throw new Error("unbound ${label} outbound request");
  lifetime.signal(owner, args[1]?.signal ?? (args[0] instanceof Request ? args[0].signal : undefined));
  return lifetime.invoke("fetch", originalFetch, this, args, owner, response => lifetime.response(response, owner));
});
async function retire(request) {
  let accepted = false;
  try { await preserveFailures(async () => {
    const proof = await request.json(); sourceCancellation = proof.sourceCancellation; acceptedConsumer = proof.acceptedConsumer === true;
    await lifetime.join(); ingress.verify(); outbound.verify();
  }, [() => lifetime.restore()]); accepted = true; } catch (error) { lifetime.errors.push(error); }
  return Response.json({ ...lifetime.summary(), accepted, join: lifetime.joinDiagnostic() });
}
export default { ...handler, fetch(request, env, context) {
  const path = new URL(request.url).pathname;
  if (path === "/fixture/grants") return (async () => {
    for (const row of cases) if (row.id !== "invalid") await putGrantCredentials(env, "oauth/${provider}_" + row.id + "/${provider}", { provider: "${provider}", kind: "api_key", enabled: true, credential: "synthetic-${provider}-" + row.id });
    return new Response(null, { status: 204 });
  })();
  if (path === "/fixture/retire") return retire(request);
  if (path !== ${JSON.stringify(nativePath)}) return handler.fetch(request, { ...env, ${fallbackKey}: ${JSON.stringify(fallbackValue)} }, context);
  for (const row of ingress.bindings) if (row.url.startsWith("/")) row.url = new URL(request.url).origin + row.url;
  const owner = ingress.claim(request, undefined, "chat"); lifetime.signal(owner, request.signal);
  const waitUntil = context.waitUntil;
  lifetime.patch(context, "waitUntil", function (...args) { lifetime.watch("waitUntil", args[0], owner); return Reflect.apply(waitUntil, context, args); });
  return lifetime.invoke("handler", handler.fetch, handler, [request, { ...env, ${fallbackKey}: ${JSON.stringify(fallbackValue)} }, context], owner);
} };`;
}

// Complete the upstream serve() after the provider has built its own wire frames.
export function streamAndRetireSource(provider, cancelOwner) {
  return `  const bytes = new TextEncoder().encode(wire); let offset = 0, heartbeat, wake, expiry, controller;
  let resolveProducer, rejectProducer, complete = false;
  const producer = new Promise((resolve, reject) => { resolveProducer = resolve; rejectProducer = reject; });
  lifetime.watch("source.completion", producer, owner); context.waitUntil(producer);
  const finish = (failed, error) => { if (complete) return; complete = true; clearTimeout(expiry); clearTimeout(heartbeat); wake?.(); if (failed) rejectProducer(error); else resolveProducer(); };
  expiry = setTimeout(() => { call.expired = true; const error = new Error("${provider} source deadline"); finish(true, error); controller?.error(error); }, 10000);
  const streamSource = {
    start(value) { controller = value; },
    pull(value) {
      if (offset < bytes.length) { const end = Math.min(offset + 7, bytes.length); value.enqueue(bytes.slice(offset, end)); offset = end; return; }
      if (id !== "cancel") { value.close(); finish(false); return; }
      // A bounded yielding pull is distinct from the retained producer promise.
      const pending = new Promise(resolve => { wake = resolve; heartbeat = setTimeout(() => { if (!complete) value.enqueue(new TextEncoder().encode(": heartbeat\\n\\n")); resolve(); }, 50); });
      return lifetime.watch("source.heartbeat", pending, owner);
    },
    cancel() { call.cancelled = true; finish(false); },
  };
  for (const kind of ["pull", "cancel"]) { const original = streamSource[kind]; lifetime.patch(streamSource, kind, function (...args) { return lifetime.invoke("source." + kind, original, this, args, owner); }); }
  return new Response(new ReadableStream(streamSource, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
}
export default { fetch(request, env, context) {
  if (request.url === "https://fixture.example/state") return Response.json(calls);
  if (request.url === "https://fixture.example/retire") return (async () => {
    let accepted = false;
    try { await preserveFailures(async () => { await lifetime.join(); bindings.verify(); }, [() => lifetime.restore()]); accepted = true; } catch (error) { lifetime.errors.push(error); }
    const owner = bindings.bindings.find(row => row.id === "${cancelOwner}"), call = owners.get(owner), owned = lifetime.operations.filter(op => op.owner === owner), cancels = owned.filter(op => op.kind === "source.cancel");
    const sourceCancellation = { ownerId: owner?.id, claimed: owner?.claimed === true, cancelled: call?.cancelled === true, expired: call?.expired === true,
      cancelCalls: cancels.length, cancelReturned: cancels.filter(op => op.state === "fulfilled").length, pending: owned.filter(op => op.state === "pending").length,
      failed: owned.filter(op => !["pending", "fulfilled"].includes(op.state)).length };
    return Response.json({ ...lifetime.summary(), accepted, sourceCancellation });
  })();
  const owner = bindings.claim(request, undefined, "chat"); lifetime.signal(owner, request.signal);
  const waitUntil = context.waitUntil;
  lifetime.patch(context, "waitUntil", function (...args) { lifetime.watch("waitUntil", args[0], owner); return Reflect.apply(waitUntil, context, args); });
  return lifetime.invoke("handler", serve, undefined, [request, context, owner], owner);
} };`;
}

export function testOwnedLifetime(label, { preserveFailures, createRequestBindings, createLifetimeObserver, retire }, {
  upstreamFixture, upstreamUrl, secret, cancelBody, deadline,
  headers = credential => ({ authorization: "Bearer " + credential }),
}) {
  test(label + " owned cleanup preserves falsey failures and attempts independent retirement", async () => {
    const attempts = [];
    await assert.rejects(preserveFailures(() => { throw undefined; }, [() => { attempts.push(1); throw null; }, () => attempts.push(2)]), error => error.errors[0] === undefined && error.errors[1] === null);
    assert.deepEqual(attempts, [1, 2]);
  });

  test(label + " request bindings reject foreign credentials, duplicate claims and missing original calls", () => {
    const bindings = createRequestBindings(); bindings.expect("card", "chat", upstreamUrl, "POST", "synthetic");
    assert.throws(() => bindings.claim(upstreamUrl, { method: "POST", headers: headers("foreign") }, "chat"));
    assert.throws(() => bindings.verify());
    bindings.claim(upstreamUrl, { method: "POST", headers: headers("synthetic") }, "chat"); bindings.verify();
    assert.throws(() => bindings.claim(upstreamUrl, { method: "POST", headers: headers("synthetic") }, "chat"));
  });

  test(label + " original reader rejection and independent release errors remain fatal", async () => {
    for (const reason of [undefined, new Error("synthetic independent")]) {
      const life = createLifetimeObserver(), owner = {}, response = new Response(new ReadableStream({ start(controller) { controller.error(reason); } }));
      life.response(response, owner); const reader = response.body.getReader();
      await reader.read().catch(() => {}); await reader.closed.catch(() => {}); reader.releaseLock();
      await assert.rejects(life.join(), error => error.errors.includes(reason)); life.restore();
    }
  });

  test(label + " failed upstream proof still joins router retirement and preserves undefined cleanup", async () => {
    for (const failure of [undefined, new Error("synthetic source failure")]) {
      let routerAttempts = 0;
      const mf = { async getWorker() { return { fetch() { return Promise.reject(failure); } }; },
        dispatchFetch() { routerAttempts++; return Promise.reject(undefined); } };
      await assert.rejects(retire(mf, false), error => error instanceof AggregateError && error.errors.length === 2 && error.errors[0] === failure && error.errors[1] === undefined);
      assert.equal(routerAttempts, 1);
    }
  });

  test(label + " acquisition observation preserves detached release and rejects its independent failure", async () => {
    for (const failed of [false, true]) {
      const lifetime = createLifetimeObserver(), owner = {}, receiver = {}, operand = {};
      const release = () => failed ? Promise.reject(undefined) : Promise.resolve();
      const result = { response: new Response("synthetic"), release }, original = Promise.resolve(result);
      assert.equal(lifetime.guard(function (arg) { assert.equal(this, receiver); assert.equal(arg, operand); return original; }, receiver, [operand], owner), original);
      const actual = await original, reader = actual.response.body.getReader();
      assert.equal((await reader.read()).done, false); assert.equal((await reader.read()).done, true); reader.releaseLock();
      const detached = actual.release; await detached().catch(() => {});
      if (failed) await assert.rejects(lifetime.join(), error => error.errors.includes(undefined)); else await lifetime.join();
      lifetime.restore(); assert.equal(actual.release, release);
    }
  });

  test(label + " source proof joins actual early and pending-pull cancellation without manufacturing completion", { timeout: 20_000 }, async () => {
    for (const mode of ["early", "pending", "expiry"]) {
      const source = new Function(upstreamFixture().replace("export default", "return"))(), tails = [];
      const response = await source.fetch(new Request(upstreamUrl, { method: "POST", headers: headers(secret("cancel")),
        body: JSON.stringify(cancelBody) }), {}, { waitUntil(value) { tails.push(value); } });
      assert.equal(tails.length, 1); let settled = false; void tails[0].then(() => { settled = true; }, () => { settled = true; });
      await Promise.resolve(); assert.equal(settled, false, "returning headers does not retire the producer");
      if (mode === "early") await response.body.cancel();
      else {
        const reader = response.body.getReader(); let text = "";
        while (!text.includes("synthetic-answer")) text += new TextDecoder().decode((await reader.read()).value);
        if (mode === "pending") { const reading = reader.read(); await reader.cancel(); await reading; await reader.closed; }
        else await assert.rejects(async () => { for (;;) if ((await reader.read()).done) throw new Error("unexpected EOF instead of expiry"); }, deadline);
        await reader.closed.catch(() => {}); reader.releaseLock();
      }
      const outcomes = await Promise.allSettled(tails);
      const proof = await (await source.fetch(new Request("https://fixture.example/retire"))).json();
      assert.equal(proof.sourceCancellation.pending, 0);
      assert.equal(outcomes[0].status, mode === "expiry" ? "rejected" : "fulfilled");
      assert.equal(proof.sourceCancellation.expired, mode === "expiry");
      assert.equal(proof.sourceCancellation.cancelCalls, mode === "expiry" ? 0 : 1);
      assert.equal(proof.sourceCancellation.cancelReturned, mode === "expiry" ? 0 : 1);
      assert.equal(proof.sourceCancellation.failed > 0, mode === "expiry");
      // Other expected requests are deliberately absent in this negative control.
      assert.equal(proof.accepted, false);
    }
  });
}
