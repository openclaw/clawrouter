import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";


const { normalizePreStreamError, observeUsage } = await import("../proxy-response.ts");
const { HttpOperation, InternalHttpAbort } = await import("../http-operation.ts");
const encoder = new TextEncoder();

function chunkedSse(chunks, headers = {}) {
  let index = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (index === chunks.length) controller.close();
      else controller.enqueue(encoder.encode(chunks[index++]));
    },
  }), { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8", ...headers } });
}

test("streaming pre-stream upstream errors preserve HTTP status in a JSON envelope", async () => {
  const response = await normalizePreStreamError(new Response('event: error\ndata: {"error":{"message":"invalid request","type":"invalid_request","code":400}}\n\n', {
    status: 400,
    headers: { "content-type": "text/event-stream", "retry-after": "17", "x-ratelimit-remaining": "0", "content-length": "999" },
  }), true);
  assert.equal(response.status, 400);
  assert.match(response.headers.get("content-type"), /application\/json/);
  assert.equal(response.headers.get("retry-after"), "17");
  assert.equal(response.headers.get("x-ratelimit-remaining"), "0");
  assert.equal(response.headers.get("content-length"), null);
  assert.deepEqual(await response.json(), { error: { message: "invalid request", type: "invalid_request", code: 400 } });
});

test("HTTP 200 first-event SSE errors become mapped JSON failures", async () => {
  const response = await normalizePreStreamError(chunkedSse([
    'event: error\ndata: {"error":{"message":"invalid request","type":"invalid_request","code":400}}\n\n',
  ]), true);
  assert.equal(response.status, 400);
  assert.match(response.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await response.json(), { error: { message: "invalid request", type: "invalid_request", code: 400 } });
});

test("unreadable known HTTP error details keep their generic envelope through the same operation observer", async () => {
  for (const status of [400, 429, 503]) for (const contentType of ["application/json", "text/event-stream"]) {
    const operation = new HttpOperation();
    operation.acceptRejection(status);
    const source = new Response(new ReadableStream({ pull() { throw new Error("fixture unreadable error details"); } }, { highWaterMark: 0 }), {
      status, headers: { "content-type": contentType, "retry-after": "17", "content-length": "999" },
    });
    const observed = observeUsage(await normalizePreStreamError(source, true, operation), operation, undefined, "openai.responses");
    const { response } = observed;
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: { message: "upstream request failed", type: "upstream_error", code: status } });
    assert.equal(response.headers.get("retry-after"), "17");
    assert.equal(response.headers.get("content-length"), null);
    assert.equal(source.body.locked, false);
    assert.equal((await observed.result).delivery, "complete");
    assert.equal(operation.status, status < 500 ? "client_error" : "provider_error");
    assert.equal(operation.signal.aborted, false);
  }
});

test("HTTP 200 first-event read failure remains exceptional", async () => {
  const operation = new HttpOperation();
  const failure = new Error("fixture first-event read failure");
  const source = new Response(new ReadableStream({ pull() { throw failure; } }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
  await assert.rejects(normalizePreStreamError(source, true, operation), error => error === failure);
  assert.equal(source.body.locked, false);
  assert.equal(operation.signal.reason, failure);
  assert.equal(operation.status, "provider_error");
});

test("leading SSE comments and empty blocks do not hide a first error event", async () => {
  const response = await normalizePreStreamError(chunkedSse([
    ': ping\r\n\r\n\n\nevent: error\n\n: still here\n\ndata: {"error":{"message":"bad model","type":"invalid_request","code":422}}\n\n',
  ]), true);
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { error: { message: "bad model", type: "invalid_request", code: 422 } });
});

test("CR-only and mixed SSE line endings still expose first-event errors", async () => {
  const crOnly = await normalizePreStreamError(chunkedSse([
    'event: error\rdata: {"error":{"message":"CR error","code":400}}\r\r',
  ]), true);
  assert.equal(crOnly.status, 400);
  assert.deepEqual(await crOnly.json(), { error: { message: "CR error", type: "upstream_error", code: 400 } });

  const mixed = await normalizePreStreamError(chunkedSse([
    ': ping\r\n\revent: error\ndata: {"error":{"message":"mixed error","code":409}}\r\n\r',
  ]), true);
  assert.equal(mixed.status, 409);
  assert.deepEqual(await mixed.json(), { error: { message: "mixed error", type: "upstream_error", code: 409 } });
});

test("non-2xx SSE skips comment heartbeats and preserves multiline structured errors", async () => {
  const response = await normalizePreStreamError(new Response(': ping\n\nevent: error\r\ndata: {"error":\r\ndata: {"message":"quota","type":"rate_limit","code":"insufficient_quota"}}\r\n\r\n', {
    status: 429,
    headers: { "content-type": "text/event-stream" },
  }), true);
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { error: { message: "quota", type: "rate_limit", code: "insufficient_quota" } });
});

test("non-2xx SSE maps its first error event without waiting for stream close", async () => {
  let cancelled = false;
  const source = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('event: error\ndata: {"error":{"message":"quota now","type":"rate_limit","code":"insufficient_quota"}}\n\n'));
    },
    cancel() { cancelled = true; },
  }), { status: 429, headers: { "content-type": "text/event-stream" } });
  let timeout;
  const response = await Promise.race([
    normalizePreStreamError(source, true),
    new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("normalization waited for SSE close")), 250); }),
  ]).finally(() => clearTimeout(timeout));
  assert.equal(response.status, 429);
  assert.equal(cancelled, true);
  assert.deepEqual(await response.json(), { error: { message: "quota now", type: "rate_limit", code: "insufficient_quota" } });
});

test("an empty data message makes a later SSE error mid-stream", async () => {
  const body = 'data:\n\nevent: error\ndata: {"error":{"message":"later","code":400}}\n\n';
  const response = await normalizePreStreamError(chunkedSse([body]), true);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), body);
});

test("healthy SSE streams pass through byte-identically across split first-event chunks", async () => {
  const chunks = [
    'data: {"choices":[{"del',
    'ta":{"content":"hi"}}]}\r',
    '\n\r\n',
    'event: error\ndata: {"error":{"message":"later","code":502}}\n\n',
  ];
  const expected = Buffer.from(chunks.join(""));
  const response = await normalizePreStreamError(chunkedSse(chunks), true);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
});

test("mid-stream SSE error events remain HTTP 200 event streams", async () => {
  const body = 'data: {"choices":[{"delta":{"content":"hi"}}]}\n\nevent: error\ndata: {"error":{"message":"provider disconnected","code":502}}\n\n';
  const source = new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
  const response = await normalizePreStreamError(source, true);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  assert.equal(await response.text(), body);
});

test("first-event error codes outside HTTP error range map to 502", async () => {
  const response = await normalizePreStreamError(chunkedSse([
    'data: {"error":{"message":"invalid status","type":"upstream_error","code":200}}\n\n',
  ]), true);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: { message: "invalid status", type: "upstream_error", code: 200 } });
});

test("oversized first SSE events pass through byte-identically", async () => {
  const body = `data: ${"x".repeat(8 * 1024)}\n\nevent: error\ndata: {"error":{"message":"later","code":400}}\n\n`;
  const source = chunkedSse([body.slice(0, 3_000), body.slice(3_000, 7_000), body.slice(7_000)]);
  const response = await normalizePreStreamError(source, true);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(body));
});

test("non-stream upstream errors pass through unchanged", async () => {
  const source = Response.json({ error: { message: "invalid request", type: "invalid_request", code: 400 } }, { status: 400 });
  const response = await normalizePreStreamError(source, false);
  assert.equal(response, source);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: { message: "invalid request", type: "invalid_request", code: 400 } });
});

test("OpenAI non-stream rejections have a fallback even with no upstream body", async () => {
  const source = new Response(null, { status: 429, headers: { "x-request-id": "upstream-fixture", "retry-after": "17" } });
  const response = await normalizePreStreamError(source, false, new HttpOperation(), { format: "openai", requestId: "router-fixture" }, true);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("x-request-id"), "upstream-fixture");
  assert.equal(response.headers.get("retry-after"), "17");
  assert.match(response.headers.get("content-type"), /application\/json/);
  const error = (await response.json()).error;
  assert.equal(error.code, "rate_limit_exceeded");
  assert.match(error.message, /wait.*Retry-After/i);
});

test("OpenAI native HTTP rejections fill unusable codes without losing native fields", async () => {
  for (const status of [429, 503, 504]) for (const code of [null, "", "   "]) {
    const body = { error: { message: "Too many requests", type: "rate_limit_error", param: "model", code, detail: "provider detail" }, request_id: "upstream-fixture", extra: true };
    const source = new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "retry-after": "17", "x-request-id": "upstream-fixture" } });
    const response = await normalizePreStreamError(source, false, new HttpOperation(), { format: "openai", requestId: "router-fixture" }, true);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("retry-after"), "17");
    assert.equal(response.headers.get("x-request-id"), "upstream-fixture");
    assert.deepEqual(await response.json(), { ...body, error: { ...body.error, code: status === 429 ? "rate_limit_exceeded" : status === 504 ? "upstream_timeout" : "upstream_error" } });
  }
});

test("OpenAI native HTTP sanitation retains structured provider error fields", async () => {
  for (const streaming of [false, true]) for (const code of ["context_length_exceeded", null]) {
    const body = { error: { message: "Context\nlength\texceeded: Bearer fixture-key", type: "invalid_request_error", param: "input", code, details: { limit: 8192, received: 9000 }, provider_extension: ["context", 400] }, request_id: "upstream-fixture", extension: { retryable: false } };
    const source = new Response(JSON.stringify(body), { status: 400, headers: { "content-type": "application/json", "retry-after": "17", "x-request-id": "upstream-fixture", "content-length": "999" } });
    const response = await normalizePreStreamError(source, streaming, new HttpOperation(), { format: "openai", requestId: "router-fixture" }, true);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("x-request-id"), "upstream-fixture");
    assert.equal(response.headers.get("retry-after"), "17");
    assert.equal(response.headers.get("content-length"), null);
    assert.deepEqual(await response.json(), { ...body, error: { ...body.error, message: "Context length exceeded: [redacted]", code: code ?? "upstream_error" } });
  }
});

test("OpenAI clean native HTTP error envelopes retain their exact bytes", async () => {
  const body = ' { "error": { "message": "Context length exceeded", "type": "invalid_request_error", "param": null, "code": "context_length_exceeded", "details": { "limit": 8192 } }, "extension": true }\n';
  for (const streaming of [false, true]) {
    const source = new Response(body, { status: 400, headers: { "content-type": "application/json", "x-request-id": "upstream-fixture" } });
    const response = await normalizePreStreamError(source, streaming, new HttpOperation(), { format: "openai", requestId: "router-fixture" }, true);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("x-request-id"), "upstream-fixture");
    assert.equal(await response.text(), body);
  }
});

test("OpenAI rejection details arriving after 250 ms retain their real message", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const streaming of [false, true]) for (const sse of [false, true]) {
    const value = { error: { message: "This model's context length was exceeded.", type: "invalid_request_error", code: "context_length_exceeded", param: null } };
    const body = sse ? `event: error\ndata: ${JSON.stringify(value)}\n\n` : JSON.stringify(value);
    let canceled = 0;
    const source = new Response(new ReadableStream({ start(controller) {
      setTimeout(() => { controller.enqueue(encoder.encode(body)); controller.close(); }, 400);
    }, cancel() { canceled++; } }), { status: 400, headers: { "content-type": sse ? "text/event-stream" : "application/json", "x-request-id": "upstream-fixture" } });
    const operation = new HttpOperation(undefined, 2000);
    const pending = normalizePreStreamError(source, streaming, operation, { format: "openai", requestId: "router-fixture" }, true);
    t.mock.timers.tick(400);
    const response = await pending;
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("x-request-id"), "upstream-fixture");
    assert.deepEqual((await response.json()).error, value.error);
    assert.equal(canceled, 0);
    assert.equal(operation.signal.aborted, false);
    operation.stop("complete");
  }
});

test("OpenAI oversized HTTP rejections truncate the real message instead of discarding it", async () => {
  for (const streaming of [false, true]) for (const split of [false, true]) for (const paddingFirst of [false, true]) {
    const message = "Context length exceeded: Bearer fixture-key\n" + "detail ".repeat(12_000);
    const value = { ...(paddingFirst ? { padding: "p".repeat(70_000) } : {}), error: { message, type: "invalid_request_error", code: "context_length_exceeded", param: "input" } };
    const body = JSON.stringify(value), chunks = split ? body.match(/.{1,4096}/gs) : [body];
    let index = 0;
    const source = new Response(new ReadableStream({ pull(controller) {
      if (index === chunks.length) controller.close();
      else controller.enqueue(encoder.encode(chunks[index++]));
    } }), { status: 400, headers: { "content-type": "application/json", "x-request-id": "upstream-fixture" } });
    const response = await normalizePreStreamError(source, streaming, new HttpOperation(), { format: "openai", requestId: "router-fixture" }, true);
    const error = (await response.json()).error;
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("x-request-id"), "upstream-fixture");
    assert.equal(error.code, "context_length_exceeded");
    assert.equal(error.type, "invalid_request_error");
    assert.equal(error.message, ("Context length exceeded: [redacted] " + "detail ".repeat(12_000)).slice(0, 1024));
    assert.doesNotMatch(error.message, /fixture-key/);
  }
});

test("OpenAI oversized HTTP errors preserve nested and duplicate-field JSON semantics", async () => {
  const padding = '"padding":"' + "p".repeat(1024 * 1024 + 1) + '"';
  for (const error of [
    `{"error":{"message":"stale"},${padding},"error":{"message":"Real \\"quoted\\" error \\u263a","code":"context_length_exceeded"}}`,
    `{${padding},"error":null,"response":{"error":{"message":"Nested provider error","code":"context_length_exceeded"}}}`,
  ]) {
    const expected = JSON.parse(error), details = expected.error ?? expected.response.error;
    const response = await normalizePreStreamError(new Response(error, { status: 400 }), false, new HttpOperation(), { format: "openai", requestId: "router-fixture" }, true);
    const actual = (await response.json()).error;
    assert.equal(actual.message, details.message);
    assert.equal(actual.code, details.code);
  }
});

test("OpenAI oversized rejection details stop at a complete JSON body without another read", async () => {
  const message = "Context length exceeded: " + "x".repeat(70 * 1024);
  let reads = 0, canceled = 0;
  const source = new Response(new ReadableStream({ pull(controller) {
    if (reads++ === 0) controller.enqueue(encoder.encode(JSON.stringify({ error: { message, code: "context_length_exceeded" } })));
    else throw new Error("independent trailing read must not be consumed");
  }, cancel() { canceled++; } }, { highWaterMark: 0 }), { status: 400 });
  const response = await normalizePreStreamError(source, false, new HttpOperation(), { format: "openai", requestId: "router-fixture" }, true);
  assert.equal(response.status, 400);
  const error = (await response.json()).error;
  assert.equal(error.message, message.slice(0, 1024));
  assert.equal(error.code, "context_length_exceeded");
  assert.equal(reads, 1);
  assert.equal(canceled, 1);
});

test("OpenAI known rejections keep status and headers if error details stall", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const contentType of ["application/json", "text/event-stream"]) {
    let canceled = 0, begin;
    const entered = new Promise(resolve => { begin = resolve; });
    const source = new Response(new ReadableStream({ pull() { begin(); }, cancel() { canceled++; } }, { highWaterMark: 0 }), {
      status: 429, headers: { "content-type": contentType, "retry-after": "17", "x-request-id": "upstream-fixture" },
    });
    const operation = new HttpOperation();
    operation.acceptRejection(429);
    const pending = normalizePreStreamError(source, false, operation, { format: "openai", requestId: "router-fixture" }, true);
    await entered;
    t.mock.timers.tick(5000);
    const response = await pending;
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "17");
    assert.equal(response.headers.get("x-request-id"), "upstream-fixture");
    assert.equal((await response.json()).error.code, "rate_limit_exceeded");
    assert.equal(operation.signal.aborted, false);
    assert.equal(canceled, 1);
  }
});

test("OpenAI rejection inspection cannot outlive the owning operation deadline", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const sse of [false, true]) {
    let begin, canceled = 0;
    const entered = new Promise(resolve => { begin = resolve; });
    const source = new Response(new ReadableStream({ pull() { begin(); }, cancel() { canceled++; } }, { highWaterMark: 0 }), { status: 400, headers: { "content-type": sse ? "text/event-stream" : "application/json" } });
    const operation = new HttpOperation(undefined, 700);
    operation.acceptRejection(400);
    const pending = normalizePreStreamError(source, false, operation, { format: "openai", requestId: "router-fixture" }, true);
    await entered;
    t.mock.timers.tick(700);
    const observed = observeUsage(await pending, operation, undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    assert.equal(observed.response.status, 400);
    assert.equal((await observed.response.json()).error.code, "upstream_error");
    assert.equal(operation.status, "client_error");
    assert.equal(operation.signal.aborted, true);
    assert.equal(canceled, 1);
    await observed.retired;
  }
});

test("OpenAI SSE EOF or reset without a terminal sends a correlated error", async () => {
  for (const reset of [false, true]) {
    const prefix = 'event: response.created\ndata: {"type":"response.created"}\n\n';
    let pulls = 0;
    const source = new Response(new ReadableStream({ pull(controller) {
      if (pulls++ === 0) controller.enqueue(encoder.encode(prefix));
      else if (pulls === 2) controller.enqueue(encoder.encode('data: {"type":"response.output_text.delta","delta":"partial JSON'));
      else if (reset) controller.error(new Error("private transport detail"));
      else controller.close();
    } }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
    const observed = observeUsage(source, new HttpOperation(), undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const body = await observed.response.text();
    assert.ok(body.startsWith(prefix));
    const event = JSON.parse(body.split("event: error\ndata: ")[1]);
    assert.equal(event.type, "error");
    assert.equal(event.code, "upstream_error");
    assert.equal(event.error.code, "upstream_error");
    assert.equal(event.request_id, "router-fixture");
    assert.doesNotMatch(body, /partial JSON|private transport detail/);
    assert.equal((await observed.result).delivery, "failed");
    await observed.retired;
  }
});

test("OpenAI SSE empty or malformed error blocks produce a correlated terminal", async () => {
  for (const format of ["openai.responses", "openai.chat_completions"]) for (const error of ["event: error\n\n", "event: error\ndata: malformed provider text\n\n", 'data: {"error": }\n\n']) {
    const source = chunkedSse(['data: {"type":"response.created"}\n\n', error]);
    const observed = observeUsage(source, new HttpOperation(), undefined, format, undefined, undefined, undefined, "router-fixture");
    const body = await observed.response.text();
    const first = body.split("\n\n").find(frame => frame.startsWith("event: error"));
    assert.ok(first?.startsWith("event: error\ndata: "), format + " must begin with a dispatchable error");
    const payload = first.slice("event: error\ndata: ".length);
    assert.equal(JSON.parse(payload).request_id, "router-fixture");
    assert.doesNotMatch(body, /malformed provider text|"error": }/);
    assert.equal((await observed.result).delivery, "complete");
    await observed.retired;
  }
});

test("OpenAI content-free SSE error objects get readable errors on delivery only", async () => {
  const values = [
    'event: error\ndata: {}',
    'event: error\ndata: {"error":{}}',
    'event: error\ndata: {"message":"   "}',
    'data: {"error":{}}',
    'data: {"type":"error"}',
  ];
  const prefixes = ["", 'data: {"type":"response.created"}\n\n', 'data: {"type":"response.completed"}\n\n'];
  for (const format of ["openai.responses", "openai.chat_completions"]) for (const prefix of prefixes) for (const value of values) for (const ending of ["", "\n\n"]) {
    const wire = prefix + value + ending;
    const operation = new HttpOperation(), inspected = [];
    const source = await normalizePreStreamError(chunkedSse([wire]), true, operation, { format: "openai", requestId: "router-fixture" }, true);
    assert.equal(source.status, 200);
    const inspection = { async push(bytes) { inspected.push(new TextDecoder().decode(bytes)); }, async end() {} };
    const observed = observeUsage(source, operation, inspection, format, undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    assert.ok(delivered.startsWith(prefix));
    const frame = delivered.slice(prefix.length);
    assert.ok(frame.startsWith("event: error\ndata: "));
    const error = JSON.parse(frame.slice("event: error\ndata: ".length));
    assert.equal(error.request_id, "router-fixture");
    assert.equal(error.error.code, "upstream_error");
    assert.match(error.error.message, /unreadable SSE event/i);
    assert.ok(error.error.message.trim());
    await observed.retired;
    assert.equal(inspected.join(""), wire);
  }
});

test("OpenAI first empty SSE error reaches delivery repair while upstream stays open", async t => {
  for (const prefix of ["", ": keep-alive\n\n"]) {
    const operation = new HttpOperation();
    t.after(() => operation.cancel());
    const source = new Response(new ReadableStream({ start(controller) {
      controller.enqueue(encoder.encode(prefix + "event: error\n\n"));
    } }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
    let timer;
    const response = await Promise.race([
      normalizePreStreamError(source, true, operation, { format: "openai", requestId: "router-fixture" }, true),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("first error waited for another upstream event")), 500); }),
    ]).finally(() => clearTimeout(timer));
    assert.equal(response.status, 200);
    const observed = observeUsage(response, operation, undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const reader = observed.response.body.getReader();
    let first = "";
    while (!first.includes("event: error\ndata: ")) first += new TextDecoder().decode((await reader.read()).value);
    assert.ok(first.startsWith(prefix + "event: error\ndata: "));
    const error = JSON.parse(first.slice(first.indexOf("data: ") + 6));
    assert.equal(error.request_id, "router-fixture");
    assert.equal(error.error.code, "upstream_error");
    assert.match(error.error.message, /unreadable SSE event/i);
    assert.doesNotMatch(error.error.message, /stream ended/i);
    await reader.cancel();
    await observed.retired;
  }
});

test("OpenAI repairs each malformed SSE block independent of chunking", async () => {
  const bad = 'event: error\ndata: not-json\n\n';
  const middle = 'data: {"type":"response.created"}\n\n';
  for (const chunks of [[bad + middle + bad], [bad, middle, bad]]) {
    const observed = observeUsage(chunkedSse(chunks), new HttpOperation(), undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const wire = await observed.response.text();
    assert.equal((wire.match(/"request_id":"router-fixture"/g) ?? []).length, 2);
    assert.match(wire, /\n\ndata: \{"type":"response.created"\}\n\nevent: error/);
    assert.doesNotMatch(wire, /not-json/);
    await observed.retired;
  }
});

test("OpenAI unreadable SSE errors retain known upstream status and code", async () => {
  const prefix = 'data: {"type":"response.created"}\n\n';
  for (const status of [429, 503]) for (const ending of ["", "\n\n"]) for (const nested of [false, true]) {
    const code = status === 429 ? "insufficient_quota" : "overloaded";
    const details = { message: "   ", code };
    const frame = 'event: error\ndata: ' + JSON.stringify(nested ? { type: "response.failed", status, response: { error: details } } : { status, error: details }) + ending;
    const observed = observeUsage(chunkedSse([prefix, frame]), new HttpOperation(), undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    const error = JSON.parse(delivered.slice(prefix.length + "event: error\ndata: ".length));
    assert.equal(error.status, status);
    assert.equal(error.error.code, code);
    assert.equal(error.request_id, "router-fixture");
    assert.match(error.error.message, /unreadable SSE event/i);
    assert.doesNotMatch(error.error.message, /stream ended/i);
    await observed.retired;
  }
});

test("OpenAI native Responses failures repair missing messages only on the client wire", async () => {
  const prefix = 'data: {"type":"response.created"}\n\n';
  for (const event of ["event: response.failed\n", ""]) for (const ending of ["", "\n\n"]) for (const details of [{ code: "server_error", message: "   " }, { code: "server_error" }, {}]) {
    const value = { type: "response.failed", response: { status: "failed", error: details } };
    const wire = prefix + event + "data: " + JSON.stringify(value) + ending;
    const operation = new HttpOperation(), inspected = [];
    const source = await normalizePreStreamError(chunkedSse([wire]), true, operation, { format: "openai", requestId: "router-fixture" }, true);
    const inspection = { async push(bytes) { inspected.push(new TextDecoder().decode(bytes)); }, async end() {} };
    const observed = observeUsage(source, operation, inspection, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    assert.ok(delivered.startsWith(prefix + "event: error\ndata: "));
    const error = JSON.parse(delivered.slice(prefix.length + "event: error\ndata: ".length));
    assert.equal(error.request_id, "router-fixture");
    assert.equal(error.error.code, details.code ?? "upstream_error");
    assert.match(error.error.message, /unreadable SSE event/i);
    await observed.retired;
    assert.equal(inspected.join(""), wire);
  }
});

test("OpenAI native SSE error messages use the HTTP sanitizer and size bound", async () => {
  const prefix = 'data: {"type":"response.created"}\n\n';
  for (const native of [false, true]) for (const ending of ["", "\n\n"]) for (const status of [undefined, 429]) for (const message of ["Quota check failed: Bearer fixture-key", "Provider detail: " + "x".repeat(2048), "Line one\nLine two\tRetry later", "Credential sk-fixture rejected", "Clean native provider error"]) {
    const details = { message, code: "rate_limit_exceeded", type: "rate_limit_error" };
    const value = native ? { type: "response.failed", ...(status ? { status } : {}), response: { id: "response-fixture", status: "failed", usage: { input_tokens: 4, output_tokens: 2 }, error: details }, sequence_number: 7 } : { type: "error", ...(status ? { status } : {}), error: details, provider_detail: "retain" };
    const event = native ? "event: response.failed\n" : "event: error\n";
    const fields = "id: event-fixture\nretry: 123\n: provider comment\n" + event;
    const frame = fields + "data: " + JSON.stringify(value) + ending;
    const inspected = [];
    const inspection = { async push(bytes) { inspected.push(new TextDecoder().decode(bytes)); }, async end() {} };
    const observed = observeUsage(chunkedSse([prefix, frame]), new HttpOperation(), inspection, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    assert.ok(delivered.startsWith(prefix + fields));
    const error = JSON.parse(delivered.slice(prefix.length + fields.length + "data: ".length));
    const expectedMessage = message.replace(/Bearer fixture-key|sk-fixture/g, "[redacted]").replace(/[\n\t]/g, " ").slice(0, 1024);
    assert.deepEqual(error, native ? { ...value, response: { ...value.response, error: { ...details, message: expectedMessage } } } : { ...value, error: { ...details, message: expectedMessage } });
    assert.equal(delivered, prefix + fields + "data: " + JSON.stringify(error) + "\n\n");
    assert.doesNotMatch(delivered, /fixture-key/);
    await observed.retired;
    assert.equal(inspected.join(""), prefix + frame);
  }
});

test("OpenAI sanitizes multiline native SSE messages without replacing provider fields", async () => {
  for (const newline of ["\n", "\r\n", "\r"]) for (const ending of ["", newline + newline]) for (const split of [false, true]) {
    const fields = "event: response.failed" + newline + "id: event-fixture" + newline;
    const value = { type: "response.failed", response: { id: "response-fixture", status: "failed", error: { message: "Rejected Bearer fixture-key\nTry later", code: "provider_busy" } } };
    const body = JSON.stringify(value), at = body.indexOf('"response":');
    const wire = fields + "data: " + body.slice(0, at) + newline + "data: " + body.slice(at) + ending;
    const inspected = [], inspection = { async push(bytes) { inspected.push(Buffer.from(bytes)); }, async end() {} };
    const observed = observeUsage(chunkedSse(split ? [...wire] : [wire]), new HttpOperation(), inspection, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    assert.ok(delivered.startsWith(fields));
    const actual = JSON.parse(delivered.slice(fields.length + 6));
    assert.deepEqual(actual, { ...value, response: { ...value.response, error: { ...value.response.error, message: "Rejected [redacted] Try later" } } });
    assert.equal(Object.hasOwn(actual, "status"), false);
    await observed.retired;
    assert.equal(Buffer.concat(inspected).toString(), wire);
  }
});

test("OpenAI repairs malformed frames after a native error and resumed work", async () => {
  const first = 'event: error\ndata: {"error":{"message":"initial rejection","code":"upstream_error"}}\n\n';
  const created = 'data: {"type":"response.created"}\n\n';
  const bad = 'data: not-json\n\n';
  const completed = 'data: {"type":"response.completed","response":{"status":"completed"}}\n\n';
  for (const format of ["openai.responses", "openai.chat_completions"]) for (const split of [false, true]) {
    const wire = first + created + bad + completed;
    const operation = new HttpOperation();
    const source = chunkedSse(split ? [...wire] : [wire]);
    const response = await normalizePreStreamError(source, true, operation, { format: "openai", requestId: "router-fixture" }, true);
    const observed = observeUsage(response, operation, undefined, format, undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    assert.ok(delivered.startsWith(first + created));
    assert.ok(delivered.endsWith(completed));
    assert.doesNotMatch(delivered, /not-json/);
    const events = delivered.trimEnd().split("\n\n").map(frame => JSON.parse(frame.split("data: ")[1]));
    assert.equal(events[2].request_id, "router-fixture");
    assert.equal(events[2].error.code, "upstream_error");
    assert.equal(operation.receivedRejection, false);
    await observed.retired;
  }
});

test("OpenAI resumed work gets a fresh terminal on EOF, reset or deadline after an error", async () => {
  const first = 'event: error\ndata: {"error":{"message":"initial rejection","code":"upstream_error"}}\n\n';
  const created = 'data: {"type":"response.created"}\n\n';
  const delta = 'data: {"type":"response.output_text.delta","delta":"later output"}\n\n';
  for (const format of ["openai.responses", "openai.chat_completions"]) for (const ending of ["eof", "reset", "deadline"]) for (const split of [false, true]) {
    const operation = new HttpOperation();
    const chunks = split ? [first, created, delta] : [first + created + delta];
    const source = new Response(new ReadableStream({ pull(controller) {
      if (chunks.length) controller.enqueue(encoder.encode(chunks.shift()));
      else if (ending === "reset") controller.error(new Error("private reset detail"));
      else if (ending === "deadline") operation.stop("deadline", new InternalHttpAbort("deadline", "fixture deadline"));
      else controller.close();
    } }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
    const response = await normalizePreStreamError(source, true, operation, { format: "openai", requestId: "router-fixture" }, true);
    const observed = observeUsage(response, operation, undefined, format, undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    assert.ok(delivered.startsWith(first + created + delta));
    const errors = delivered.split("\n\n").filter(frame => frame.startsWith("event: error\n"));
    assert.equal(errors.length, 2, `${format}/${ending}/${split}`);
    const error = JSON.parse(errors[1].split("data: ")[1]);
    assert.equal(error.request_id, "router-fixture");
    assert.equal(error.status, ending === "deadline" ? 504 : 502);
    assert.equal(error.error.code, ending === "deadline" ? "upstream_timeout" : "upstream_error");
    assert.doesNotMatch(delivered, /private reset detail|fixture deadline/);
    assert.equal((await observed.result).delivery, "failed");
    assert.equal(operation.receivedRejection, false);
    await observed.retired;
  }
});

test("OpenAI oversized resumed work gets a correlated failure at a safe SSE boundary", async () => {
  const first = 'event: error\ndata: {"error":{"message":"initial rejection","code":"upstream_error"}}\n\n';
  for (const format of ["openai.responses", "openai.chat_completions"]) for (const ending of ["eof", "reset", "deadline"]) for (const split of ["whole", "delimiter", 32 * 1024, 64 * 1024]) {
    const work = "data: " + JSON.stringify(format === "openai.responses"
      ? { type: "response.output_text.delta", delta: "x".repeat(96 * 1024) }
      : { object: "chat.completion.chunk", choices: [{ delta: { content: "x".repeat(96 * 1024) }, finish_reason: null }] }) + "\n\n";
    const operation = new HttpOperation();
    const chunks = split === "whole" ? [first + work] : split === "delimiter" ? [first, work.slice(0, -2), "\n\n"] : [first, work.slice(0, split), work.slice(split)];
    const source = new Response(new ReadableStream({ pull(controller) {
      if (chunks.length) controller.enqueue(encoder.encode(chunks.shift()));
      else if (ending === "reset") controller.error(new Error("private reset detail"));
      else if (ending === "deadline") operation.stop("deadline", new InternalHttpAbort("deadline", "fixture deadline"));
      else controller.close();
    } }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
    const response = await normalizePreStreamError(source, true, operation, { format: "openai", requestId: "router-fixture" }, true);
    const observed = observeUsage(response, operation, undefined, format, undefined, undefined, undefined, "router-fixture");
    const delivered = await observed.response.text();
    assert.ok(delivered.startsWith(first + work));
    const notice = delivered.slice(first.length + work.length);
    assert.ok(notice.startsWith("event: error\ndata: "), `${format}/${ending}/${split}`);
    const error = JSON.parse(notice.slice("event: error\ndata: ".length));
    assert.equal(error.request_id, "router-fixture");
    assert.equal(error.status, ending === "deadline" ? 504 : 502);
    assert.equal(error.error.code, ending === "deadline" ? "upstream_timeout" : "upstream_error");
    assert.equal((await observed.result).delivery, "failed");
    assert.equal(operation.receivedRejection, false);
    await observed.retired;
  }
});

test("OpenAI SSE preserves a complete terminal payload at EOF without a blank line", async () => {
  const prefix = 'data: {"type":"response.created"}\n\n';
  const terminal = 'data: {"type":"response.completed","response":{"status":"completed"}}';
  const observed = observeUsage(chunkedSse([prefix, terminal]), new HttpOperation(), undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
  assert.equal(await observed.response.text(), prefix + terminal + "\n\n");
  assert.equal((await observed.result).delivery, "complete");
  await observed.retired;
});

test("OpenAI first-event sniff preserves a complete error at EOF without a blank line", async () => {
  const error = { message: "Quota exhausted", type: "insufficient_quota", code: "insufficient_quota" };
  const wire = 'event: error\ndata: ' + JSON.stringify({ type: "error", error });
  const native = { format: "openai", requestId: "router-fixture" };
  const operation = new HttpOperation();
  const response = await normalizePreStreamError(chunkedSse([wire]), true, operation, native, true);
  assert.equal(response.status, 200);
  const observed = observeUsage(response, operation, undefined, "openai.responses", undefined, undefined, undefined, native.requestId);
  assert.equal(await observed.response.text(), wire + "\n\n");
  await observed.retired;
  const rejected = await normalizePreStreamError(new Response(wire, { status: 429, headers: { "content-type": "text/event-stream" } }), true, new HttpOperation(), native, true);
  assert.equal(rejected.status, 429);
  assert.equal((await rejected.json()).error.code, error.code);
  await assert.rejects(normalizePreStreamError(chunkedSse([wire.slice(0, -1)]), true, new HttpOperation(), native, true), { code: "upstream_error" });
});

test("OpenAI SSE forwards a standalone heartbeat before the next event", async () => {
  const created = 'data: {"type":"response.created"}\n\n';
  const heartbeat = ': keep-alive\n';
  const terminal = 'data: {"type":"response.completed"}\n\n';
  for (const comments of [[heartbeat], [heartbeat.slice(0, 7), heartbeat.slice(7)]]) {
    const observed = observeUsage(chunkedSse([created, ...comments, terminal]), new HttpOperation(), undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const reader = observed.response.body.getReader(), decoder = new TextDecoder();
    for (const expected of [created, ...comments, terminal]) assert.equal(decoder.decode((await reader.read()).value), expected);
    assert.equal((await reader.read()).done, true);
    await observed.retired;
  }
});

test("OpenAI SSE forwards a large split image event before its delimiter", async () => {
  const created = 'data: {"type":"response.created"}\n\n';
  const image = 'event: response.image_generation_call.partial_image\ndata: {"partial_image_b64":"' + 'A'.repeat(96 * 1024);
  const end = '"}\n\ndata: {"type":"response.completed"}\n\n';
  const observed = observeUsage(chunkedSse([created, image, end]), new HttpOperation(), undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
  const reader = observed.response.body.getReader(), decode = new TextDecoder();
  assert.equal(decode.decode((await reader.read()).value), created);
  assert.equal(decode.decode((await reader.read()).value), image);
  let rest = "";
  for (;;) { const next = await reader.read(); if (next.done) break; rest += decode.decode(next.value); }
  assert.equal(rest, end);
  await observed.retired;
});

test("OpenAI oversized multiline SSE preserves carried boundaries across split line endings", async () => {
  for (const format of ["openai.responses", "openai.chat_completions"]) for (const newline of ["\n", "\r\n", "\r"]) for (let cut = 0; cut <= newline.length; cut++) {
    const responses = format === "openai.responses";
    const created = 'data: ' + JSON.stringify(responses ? { type: "response.created" } : { object: "chat.completion.chunk", choices: [] }) + newline + newline;
    const value = responses ? { type: "response.output_text.delta", delta: "x".repeat(96 * 1024) } : { object: "chat.completion.chunk", choices: [{ delta: { content: "x".repeat(96 * 1024) } }] };
    const first = (responses ? "event: response.output_text.delta" + newline : "") + "data: " + JSON.stringify(value).slice(0, -1) + "," + newline.slice(0, cut);
    const remainder = newline.slice(cut) + 'data: "sequence_number":1}' + newline + newline;
    const terminal = "data: " + (responses ? '{"type":"response.completed"}' : "[DONE]") + newline + newline;
    const observed = observeUsage(chunkedSse([created, first, remainder + terminal]), new HttpOperation(), undefined, format, undefined, undefined, undefined, "router-fixture");
    const reader = observed.response.body.getReader(), decoder = new TextDecoder();
    assert.equal(decoder.decode((await reader.read()).value), created);
    assert.equal(decoder.decode((await reader.read()).value), first);
    let rest = "";
    for (;;) { const next = await reader.read(); if (next.done) break; rest += decoder.decode(next.value); }
    assert.equal(rest, remainder + terminal, `${format}/${JSON.stringify(newline)}/${cut}`);
    assert.equal((await observed.result).delivery, "complete");
    await observed.retired;
  }
});

test("OpenAI SSE terminals survive a bad tail in the same or a later chunk", async () => {
  for (const type of ["response.completed", "response.cancelled"]) for (const split of [false, true]) {
    const frame = encoder.encode('data: ' + JSON.stringify({ type }) + '\n\n');
    const bad = Uint8Array.of(0xff);
    const chunks = split ? [frame, bad] : [Uint8Array.from([...frame, ...bad])];
    const source = new Response(new ReadableStream({ pull(controller) {
      if (chunks.length) controller.enqueue(chunks.shift()); else controller.close();
    } }), { headers: { "content-type": "text/event-stream" } });
    const observed = observeUsage(source, new HttpOperation(), undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    assert.deepEqual(new Uint8Array(await observed.response.arrayBuffer()), frame);
    await observed.retired;
  }
});

test("OpenAI successful terminals cannot hide failure inside a forwarded late frame", async () => {
  const completed = 'data: {"type":"response.completed"}\n\n';
  const partial = 'data: {"type":"response.output_text.delta","delta":"' + "x".repeat(96 * 1024);
  for (const ending of ["eof", "reset", "deadline"]) {
    const operation = new HttpOperation();
    const chunks = [completed, partial];
    const source = new Response(new ReadableStream({ pull(controller) {
      if (chunks.length) controller.enqueue(encoder.encode(chunks.shift()));
      else if (ending === "reset") controller.error(new Error("private reset detail"));
      else if (ending === "deadline") operation.stop("deadline", new InternalHttpAbort("deadline", "fixture deadline"));
      else controller.close();
    } }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
    const observed = observeUsage(source, operation, undefined, "openai.responses", undefined, undefined, undefined, "router-fixture");
    const reader = observed.response.body.getReader(), decoder = new TextDecoder();
    assert.equal(decoder.decode((await reader.read()).value), completed);
    assert.equal(decoder.decode((await reader.read()).value), partial);
    await assert.rejects(reader.read(), /oversized frame/);
    assert.equal((await observed.result).delivery, "failed");
    await observed.retired;
  }
});

// BEGIN inert replay owner tests.
function inertReplayFunctions() {
  const source = readFileSync(new URL("../proxy-response.ts", import.meta.url), "utf8");
  const input = readFileSync(new URL("../input-retirement.ts", import.meta.url), "utf8").replaceAll("export ", "");
  const replay = source.slice(source.indexOf("const replayRetirements ="), source.indexOf("export interface SseBoundaryCursor"));
  class InertStream { constructor(source, strategy) { this.source = source; this.strategy = strategy; } }
  class InertResponse { constructor(body, init) { this.body = body; Object.assign(this, init); } }
  return new Function("ReadableStream", "Response", stripTypeScriptTypes(input + replay, {mode:"transform"}) + ";return {replayInputOwner,replayResponse,replayRetirements};")(InertStream, InertResponse);
}
const replayDeferred = () => { let resolve, reject; const promise = new Promise((yes,no) => { resolve=yes; reject=no; }); return {promise,resolve,reject}; };
const replayTurns = async () => { for(let i=0;i<12;i++) await Promise.resolve(); };
for (const readRejects of [false,true]) for (const cancelRejects of [false,true]) test(`inert replay joins original read and cancellation ${readRejects}/${cancelRejects}`,async()=>{
  const {replayResponse,replayRetirements}=inertReplayFunctions(), read=replayDeferred(), cancel=replayDeferred();
  let unlocks=0,cancels=0,settled=false;const reason={},bytes={};
  const reader={read(){assert.equal(this,reader);return read.promise;},cancel(value){assert.equal(this,reader);assert.equal(value,reason);cancels++;return cancel.promise;},releaseLock(){assert.equal(this,reader);unlocks++;}};
  const response=replayResponse({body:{},status:200,statusText:"OK",headers:{}},reader,[],false);
  const controller={enqueue(){assert.fail("late data");},close(){assert.fail("late close");},error(){assert.fail("late error");}};
  const pulling=response.body.source.pull(controller), retiring=response.body.source.cancel(reason);
  retiring.then(()=>{settled=true;});
  assert.equal(response.body.source.cancel({}),retiring);assert.equal(cancels,1);assert.equal(unlocks,0);
  if(cancelRejects)cancel.reject(undefined);else cancel.resolve();await replayTurns();assert.equal(unlocks,0);assert.equal(settled,false);
  if(readRejects)read.reject(undefined);else read.resolve({done:false,value:bytes});
  await pulling;await retiring;await replayRetirements.get(response.body);assert.equal(unlocks,1);assert.equal(settled,true);
});
test("inert replay keeps synchronous undefined and independent source release failures",async()=>{
  const {replayInputOwner}=inertReplayFunctions(), predecessor=replayDeferred();let unlocks=0,nested;
  const owner=replayInputOwner({cancel(){nested=owner.retire("cancel");throw undefined;},releaseLock(){unlocks++;throw undefined;}},predecessor.promise);
  const retiring=owner.retire("cancel");const caught=retiring.then(()=>assert.fail("failure lost"),error=>error);
  assert.equal(retiring,nested);await replayTurns();assert.equal(unlocks,0);predecessor.reject(undefined);
  const error=await caught;assert.ok(error instanceof AggregateError);assert.deepEqual(error.errors,[undefined,undefined,undefined]);assert.equal(unlocks,1);
});
test("inert replay preserves original read and independent release undefined",async()=>{
  const {replayResponse}=inertReplayFunctions();let errorPresent=false,reported,unlocks=0;
  const response=replayResponse({body:{},status:200,headers:{}},{read(){throw undefined;},cancel(){assert.fail();},releaseLock(){unlocks++;throw undefined;}},[],false);
  await response.body.source.pull({error(error){errorPresent=true;reported=error;},close(){assert.fail();}});
  assert.equal(errorPresent,true);assert.ok(reported instanceof AggregateError);assert.deepEqual(reported.errors,[undefined,undefined]);assert.equal(unlocks,1);
});
test("inert replay preserves bytes metadata EOF and single release",async()=>{
  const {replayResponse,replayRetirements}=inertReplayFunctions(), bytes={},headers={},delivered=[];let reads=0,unlocks=0,closed=0;
  const response=replayResponse({body:{},status:429,statusText:"Held",headers},{read(){reads++;return Promise.resolve({done:true});},cancel(){assert.fail();},releaseLock(){unlocks++;}},[bytes],false);
  const c={enqueue(v){delivered.push(v);},close(){closed++;},error(){assert.fail();}};
  await response.body.source.pull(c);await response.body.source.pull(c);await replayRetirements.get(response.body);
  assert.equal(delivered[0],bytes);assert.equal(response.headers,headers);assert.equal(response.status,429);assert.equal(response.statusText,"Held");assert.equal(reads,1);assert.equal(closed,1);assert.equal(unlocks,1);
});
// END inert replay owner tests.
