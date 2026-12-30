import assert from "node:assert/strict";
import test from "node:test";
import { createResponsesUsageInspector } from "../responses-usage.ts";
import { createSseUsageInspector, extractUsageTokens, responseOutcome } from "../token-usage.ts";
import { observeUsage } from "../proxy-response.ts";
import { HttpOperation } from "../http-operation.ts";
import { createResponsesToolEvidence } from "../responses-tool-evidence.ts";

const encode = value => new TextEncoder().encode(value);
const usage = { input_tokens: 12, output_tokens: 3, input_tokens_details: { cached_tokens: 2, cache_write_tokens: 0 } };
const response = { object: "response", status: "completed", service_tier: "priority", usage };
const terminal = { type: "response.completed", response };
const frame = value => `data: ${typeof value === "string" ? value : JSON.stringify(value)}\n\n`;
const expected = value => ({ tokens: extractUsageTokens(value), outcome: responseOutcome(value) });
async function inspect(wire, sse = false, size = 4093) {
  const bytes = typeof wire === "string" ? encode(wire) : wire;
  const inspector = createResponsesUsageInspector(sse);
  for (let offset = 0; offset < bytes.length; offset += size) await inspector.push(bytes.subarray(offset, offset + size));
  await inspector.end();
  return inspector.result(true);
}

async function proof(wire, sse = false, size = 4093) {
  const tools = createResponsesToolEvidence("token_only"), inspector = createResponsesUsageInspector(sse, tools), bytes = typeof wire === "string" ? encode(wire) : wire;
  for (let offset = 0; offset < bytes.length; offset += size) await inspector.push(bytes.subarray(offset, offset + size));
  await inspector.end();
  return { evidence: tools.result(), usage: inspector.result(true) };
}

test("complete tool evidence shares the bounded parser while large text and schemas are skipped", async () => {
  const value = { ...response, id: "proof", output: [{ type: "message", content: [{ text: "x".repeat(2 * 1024 * 1024) }] }, { type: "additional_tools", tools: [{ type: "namespace", name: "fixture", tools: [{ type: "function", name: "run", parameters: { type: "web_search", description: "x".repeat(2 * 1024 * 1024) } }] }] }] };
  for (const sse of [false, true]) {
    const wire = sse ? frame({ type: "response.completed", response: value }) : JSON.stringify(value);
    const actual = await proof(wire, sse, encode(wire).length);
    assert.deepEqual(actual.evidence, { responseId: "proof", knowledge: "token_only" });
    assert.deepEqual(actual.usage, expected(value));
  }
});

test("late escaped declarations qualify across every byte split and SSE framing", async () => {
  const raw = '{"output":[{"type":"tool_search_output","tools":[{"ty\\u0070e":"web_search"}]}],"id":"proof","object":"response","status":"completed","usage":{"input_tokens":12,"output_tokens":3}}';
  const bytes = encode(raw);
  for (let split = 0; split <= bytes.length; split++) {
    const tools = createResponsesToolEvidence("token_only"), inspector = createResponsesUsageInspector(false, tools);
    await inspector.push(bytes.subarray(0, split)); await inspector.push(bytes.subarray(split)); await inspector.end();
    assert.equal(tools.result().knowledge, "hosted_tool_fee", `split ${split}`);
  }
  const wire = '\ufeff: comment\r\nevent: response.output_item.done\r\ndata: {"type":"response.output_item.done",\r\ndata: "item":{"type":"tool_search_output","status":"completed","tools":[{"type":"tool_search","execution":"client"}]}}\r\n\r\n' + frame({ type: "response.completed", response: { id: "proof" } });
  for (const size of [1, 2, 4093]) assert.equal((await proof(wire, true, size)).evidence.knowledge, "token_only");
});

test("duplicate selected containers use last-key semantics without merging old declarations", async () => {
  const fee = '[{"type":"additional_tools","tools":[{"type":"web_search"}]}]';
  for (const [fields, knowledge] of [
    [`"output":${fee},"output":[]`, "token_only"],
    [`"output":[],"output":${fee}`, "hosted_tool_fee"],
    ['"output":[{"type":"additional_tools","tools":[],"tools":null}]', "unknown"],
    ['"output":[{"type":"additional_tools","tools":[{"type":"namespace","name":"f","tools":[{"type":"function","name":"run"}],"tools":[]}]}]', "token_only"],
    ['"output":[{"type":"additional_tools","tools":[{"type":"shell","environment":{"type":"local"},"environment":{}}]}]', "unknown"],
  ]) assert.equal((await proof(`{"object":"response","status":"completed","id":"proof",${fields}}`, false, 1)).evidence.knowledge, knowledge);
  const nested = `{"type":"response.completed","response":{"id":"old","output":${fee}},"response":{"id":"proof","output":[]}}`;
  assert.deepEqual((await proof(frame(nested), true, 1)).evidence, { responseId: "proof", knowledge: "token_only" });
});

test("proof overflow, unknown executables and malformed frames preserve independent scalar usage", async () => {
  for (const output of [Array.from({ length: 1025 }, () => ({ type: "message" })), [{ type: "additional_tools", tools: [{ type: "new_executor" }] }], [{ type: "compaction", encrypted_content: "opaque" }]]) {
    const actual = await proof(JSON.stringify({ ...response, id: "proof", output }));
    assert.equal(actual.evidence?.knowledge ?? "unknown", "unknown");
    assert.deepEqual(actual.usage, expected(response));
  }
  const invalidThenTerminal = 'data: {broken}\n\n' + frame({ type: "response.completed", response: { ...response, id: "proof", output: [] } });
  assert.equal((await proof(invalidThenTerminal, true)).evidence.knowledge, "unknown");
  const noEof = JSON.stringify({ ...response, id: "proof", output: [] }).slice(0, -1);
  assert.equal((await proof(noEof)).evidence, null);
  assert.equal((await proof(frame({ type: "response.completed", response: { id: "proof" } }).trimEnd(), true)).evidence, null);
});

test("aggregate malformed tool entries discard only proof while usage and delivery stay intact", async () => {
  for (const child of [null, [null]]) for (const sse of [false, true]) {
    const output = [{ type: "additional_tools", tools: Array.from({ length: 2 }, () => ({ type: "namespace", name: "fixture", tools: Array(511).fill(child) })) }];
    const value = { id: "proof", output, ...response };
    const wire = sse ? frame({ type: "response.completed", response: value }) : JSON.stringify(value);
    const tools = createResponsesToolEvidence("token_only");
    const upstream = new Response(wire, { headers: { "content-type": sse ? "text/event-stream" : "application/json" } });
    const observed = observeUsage(upstream, undefined, { async push() {}, async end() {}, tools }, "openai.responses");
    assert.equal(await observed.response.text(), wire);
    assert.deepEqual(await observed.result, { ...expected(response), delivery: "complete" });
    assert.equal(tools.result()?.knowledge ?? "unknown", "unknown");
  }
});

test("HTTP selector completeness preserves JSON/SSE bytes and authoritative scalar usage", async () => {
  const item = { id: "call", type: "function_call" };
  const delta = '{"type":"response.function_call_arguments.delta","item_\\u0069d":"call","delta":"{}"}';
  const completed = frame({ type: "response.completed", response: { ...response, id: "proof" } });
  const cases = [
    [frame(delta) + completed, true, "unknown"],
    [frame({ type: "response.output_item.done", output_index: 1, item }) + completed, true, "unknown"],
    [frame(delta) + frame({ type: "response.output_item.done", item }) + completed, true, "token_only"],
    [JSON.stringify({ ...response, id: "proof", output: [item] }), false, "token_only"],
  ];
  for (const [wire, sse, knowledge] of cases) {
    const parsed = await proof(wire, sse, 1);
    assert.equal(parsed.evidence.knowledge, knowledge); assert.deepEqual(parsed.usage, expected(response));
    const tools = createResponsesToolEvidence("token_only");
    const upstream = new Response(wire, { headers: { "content-type": sse ? "text/event-stream" : "application/json" } });
    const observed = observeUsage(upstream, undefined, { async push() {}, async end() {}, tools }, "openai.responses");
    assert.equal(await observed.response.text(), wire);
    assert.deepEqual(await observed.result, { ...expected(response), delivery: "complete" });
    assert.equal(tools.result().knowledge, knowledge);
  }
});

test("aggregate and partial inventory uncertainty preserves HTTP bytes and authoritative usage", async () => {
  const completed = frame({ type: "response.completed", response: { ...response, id: "proof" } });
  const cases = [];
  for (const count of [511, 600]) {
    const output = Array.from({ length: 2 }, () => ({ type: "tool_search_output", tools: Array.from({ length: count }, () => ({ type: "function", name: "run" })) }));
    const knowledge = count === 511 ? "token_only" : "unknown";
    const value = { ...response, id: "proof", output };
    cases.push([JSON.stringify(value), false, knowledge], [frame({ type: "response.completed", response: value }), true, knowledge]);
    cases.push([output.map(item => frame({ type: "response.output_item.done", item })).join("") + completed, true, knowledge]);
  }
  for (const tools of [null, [{ type: "web_search" }, null]]) {
    const item = { id: "inventory", type: "additional_tools", tools: [] };
    cases.push([frame({ type: "response.output_item.added", item: { ...item, status: "in_progress", tools } }) + frame({ type: "response.output_item.done", item }) + completed, true, "unknown"]);
  }
  for (const [wire, sse, knowledge] of cases) {
    const tools = createResponsesToolEvidence("token_only");
    const upstream = new Response(wire, { headers: { "content-type": sse ? "text/event-stream" : "application/json" } });
    const observed = observeUsage(upstream, undefined, { async push() {}, async end() {}, tools }, "openai.responses");
    assert.equal(await observed.response.text(), wire);
    assert.deepEqual(await observed.result, { ...expected(response), delivery: "complete" });
    assert.equal(tools.result()?.knowledge ?? "unknown", knowledge);
  }
});

test("Responses observe late usage beyond 2 MiB in JSON and one terminal SSE event", async () => {
  const large = { output: [{ type: "message", content: [{ type: "output_text", text: "🦊".repeat(600_000) }] }], ...response };
  const json = JSON.stringify(large), sse = frame({ type: "response.created" }) + frame({ response: large, type: "response.completed" });
  assert.deepEqual(await inspect(json), expected(response));
  assert.deepEqual(await inspect(sse, true, encode(sse).length), expected(terminal));
});

test("escaped keys, Unicode, and number fragments match complete Responses at every split", async () => {
  const raw = '{"output":[{"text":"🦊\\n\\u0061"}],"object":"response","status":"completed","us\\u0061ge":{"input_tokens":1.2e2,"output_tokens":3,"input_tokens_details":{"cached_tokens":2}}}';
  const bytes = encode(raw), wanted = expected(JSON.parse(raw));
  for (let split = 0; split <= bytes.length; split++) {
    const inspector = createResponsesUsageInspector(false);
    await inspector.push(bytes.subarray(0, split)); await inspector.push(bytes.subarray(split)); await inspector.end();
    assert.deepEqual(inspector.result(true), wanted, `split ${split}`);
  }
});

test("duplicate ancestors replace descendants and preserve nullish normalization", async () => {
  const u = JSON.stringify(usage);
  for (const fields of [
    `"usage":${u},"usage":{"output_tokens":7}`,
    `"usage":${u},"usage":null,"response":{"usage":${u}}`,
    ...["false", "0", '""', "[]"].map(value => `"usage":${value},"response":{"usage":${u}}`),
    `"response":{"usage":${u},"service_tier":"priority"},"response":{}`,
    `"response":{"usage":${u}},"response":null,"usage":${u},"service_tier":"priority"`,
    `"response":[],"usage":${u},"service_tier":"priority"`,
    `"response":{},"usage":${u},"service_tier":"priority"`,
    '"usage":{"input_tokens":12,"output_tokens":3,"input_tokens_details":{"cached_tokens":9},"input_tokens_details":{"cache_write_tokens":4}}',
    '"usage":{"input_tokens":12,"output_tokens":3,"prompt_tokens_details":null,"input_tokens_details":{"cached_tokens":9}}',
    '"usage":{"input_tokens":12,"output_tokens":3,"prompt_tokens_details":[],"input_tokens_details":{"cached_tokens":9}}',
    '"usage":{"input_tokens":12,"output_tokens":3,"cache_creation":{"ephemeral_5m_input_tokens":4},"cache_creation":{"ephemeral_1h_input_tokens":9}}',
    '"error":{"message":"first"},"error":false',
  ]) {
    const raw = `{"object":"response","status":"completed",${fields}}`;
    assert.deepEqual(await inspect(raw, false, 1), expected(JSON.parse(raw)), raw);
    const event = `{"type":"response.completed","response":${raw}}`;
    assert.deepEqual(await inspect(frame(event), true, 3), expected(JSON.parse(event)), event);
  }
});

test("error truthiness is exact without retaining error content", async () => {
  for (const error of [null, false, 0, "", true, 2, "x".repeat(2 * 1024 * 1024), {}, []]) {
    const value = { ...response, error };
    assert.deepEqual(await inspect(JSON.stringify(value)), expected(value));
    const event = { ...terminal, error };
    assert.deepEqual(await inspect(frame(event), true), expected(event));
  }
});

test("Responses only observe contract paths, not output or other wire dialects", async () => {
  const other = { meta: usage, message: { usage }, usageMetadata: { promptTokenCount: 900 }, output: [{ ...response, error: { message: "tool data" } }] };
  assert.deepEqual(await inspect(JSON.stringify(other)), { tokens: null, outcome: null });
  assert.deepEqual(await inspect(JSON.stringify({ ...other, ...response })), expected(response));
});

test("SSE framing keeps BOM, colonless data, last event field, multiline data and split CR/LF", async () => {
  const text = '\ufeff: heartbeat\ndata\ndata: {"type":"response.completed",\ndata: "response":' + JSON.stringify(response) + '}\n\n';
  for (const newline of ["\n", "\r", "\r\n"]) for (const size of [1, 2, 7, 4093]) {
    assert.deepEqual(await inspect(text.replaceAll("\n", newline), true, size), expected(terminal));
  }
  assert.deepEqual(await inspect("event:error\nevent:message\n" + frame(terminal), true, 1), expected(terminal));
  assert.deepEqual(await inspect("event:message\nevent:error\n" + frame(terminal), true), { tokens: null, outcome: "provider_error" });
  assert.deepEqual(await inspect("event:error\nevent\n" + frame(terminal), true), expected(terminal));
  assert.deepEqual(await inspect("ignored".repeat(400_000) + "\n" + frame(terminal), true), expected(terminal));
  assert.deepEqual(await inspect("event:" + "x".repeat(2 * 1024 * 1024) + "\n" + frame(terminal), true), expected(terminal));
});

test("SSE accepts facts only at a completed event and preserves terminal/error precedence", async () => {
  const first = frame({ type: "response.created" });
  for (const ending of [frame(terminal).trimEnd(), 'data: {"type":"response.completed"', "data: [DONE]\n\n", "data: {broken}\n\n"]) {
    assert.deepEqual(await inspect(first + ending, true), { tokens: null, outcome: "provider_error" });
  }
  assert.deepEqual(await inspect(frame(terminal) + "data: [DONE]\n\ndata: {broken}\n\n", true), expected(terminal));
  assert.deepEqual(await inspect(frame(terminal) + "event:error\n\n", true), { ...expected(terminal), outcome: "provider_error" });
  assert.deepEqual(await inspect("data:   [DONE]  \n\n", true, 1), { tokens: null, outcome: "success" });
});

test("strict JSON EOF and UTF-8 errors never settle partial counts", async () => {
  const valid = JSON.stringify(response);
  for (const raw of [valid.slice(0, -1), valid + " false", valid + "!", '{"usage":{"input_tokens":01}}', '{"usage":1,"x":"\\uXX00"}']) {
    assert.deepEqual(await inspect(raw, false, 1), { tokens: null, outcome: "provider_error" });
  }
  const invalid = new Uint8Array([...encode('{"usage":'), 0xc3, ...encode(JSON.stringify(usage) + "}")]);
  assert.deepEqual(await inspect(invalid, false, 1), { tokens: null, outcome: "provider_error" });
  assert.deepEqual(await inspect(new Uint8Array([...encode(valid), 0xc3])), { tokens: null, outcome: "provider_error" });
});

test("inspection limits mean unknown, preserve later SSE evidence, and bound selected captures", async () => {
  const within = "[".repeat(127) + "0" + "]".repeat(127);
  assert.deepEqual(await inspect(`{"output":${within},"usage":${JSON.stringify(usage)}}`), { tokens: extractUsageTokens({ usage }), outcome: null });
  const tooDeep = "[".repeat(128) + "0" + "]".repeat(128);
  const cases = [
    `{"output":${tooDeep},"usage":${JSON.stringify(usage)}}`,
    JSON.stringify({ ...response, service_tier: "x".repeat(65) }),
    '{"usage":{"input_tokens":1e' + "0".repeat(64) + ',"output_tokens":3}}',
  ];
  for (const raw of cases) {
    assert.deepEqual(await inspect(raw), { tokens: null, outcome: null });
    const oversized = `data: {"type":"response.completed","response":${raw}}\n\n`;
    assert.deepEqual(await inspect(frame({ type: "response.created" }) + oversized, true), { tokens: null, outcome: null });
    assert.deepEqual(await inspect(oversized + frame(terminal), true), expected(terminal));
    assert.deepEqual(await inspect(frame({ type: "response.created" }) + oversized.trimEnd(), true), { tokens: null, outcome: null });
  }
  assert.deepEqual(await inspect(`{"${"x".repeat(100_000)}":0,"usage":${JSON.stringify(usage)}}`), { tokens: extractUsageTokens({ usage }), outcome: null });
});

test("selected format and MIME own incremental inspection while delivery bytes stay identical", async () => {
  const wire = JSON.stringify({ output: "x".repeat(2 * 1024 * 1024), ...response });
  for (const [format, contentType, observedTokens] of [
    ["openai.responses", "Application/JSON", true],
    ["openai.responses", "application/octet-stream", false],
    ["openai.chat_completions", "application/json", false],
    [undefined, "application/json", false],
  ]) {
    const observed = observeUsage(new Response(wire, { headers: { "content-type": contentType } }), undefined, undefined, format);
    assert.equal(await observed.response.text(), wire);
    assert.equal((await observed.result).tokens?.total ?? null, observedTokens ? 15 : null);
  }
});

test("cancel during an awaited feed cannot publish identities or late JSON facts", async t => {
  const abort = new AbortController();
  let decoded = 0, canceled = 0, published = 0, ended = 0;
  const decode = TextDecoder.prototype.decode;
  t.mock.method(TextDecoder.prototype, "decode", function (bytes, options) {
    if (bytes?.byteLength === 4096 && ++decoded === 2) queueMicrotask(() => abort.abort(new Error("fixture parse abort")));
    return decode.call(this, bytes, options);
  });
  const wire = encode(JSON.stringify({ output: "x".repeat(32_000), ...response }));
  const upstream = new Response(new ReadableStream({
    pull(controller) { controller.enqueue(wire); },
    cancel() { canceled++; },
  }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } });
  const observed = observeUsage(upstream, new HttpOperation(abort.signal), { async push() { published++; }, async end() { ended++; } }, "openai.responses");
  await assert.rejects(observed.response.text(), /fixture parse abort/);
  assert.deepEqual(await observed.result, { delivery: "canceled", tokens: null, outcome: null });
  assert.equal(decoded, 2); assert.equal(published, 0); assert.equal(ended, 0);
  assert.equal(canceled, 1);
  assert.equal(upstream.body.locked, false);
});

// Both accounting parsers must distinguish an actual failed generation from a
// no-work rejection, without using output text as a token estimate.
for (const projected of [false, true]) test(`failed-terminal work outranks error-only evidence, projected=${projected}`, async () => {
  const paid = '[{"type":"message","content":[{"text":"paid output"}]}]';
  const usage = '"usage":{"input_tokens":10,"output_tokens":2,"total_tokens":12}';
  for (const [fields, billable, measured] of [
    ['"output":' + paid, true, false],
    ['"output":[],' + usage, true, true],
    ['"output":' + paid + ',' + usage, true, true],
    ['"output":' + paid + ',"output":[]', false, false],
    ['"output":[],"outp\\u0075t":' + paid, true, false],
    ['"output":[]', false, false],
    ['"output":null,"error":{"output":' + paid + '}', false, false],
  ]) for (const eventError of [false, true]) {
    let revoked = 0;
    const revoke = () => { revoked++; };
    const inspector = projected ? createResponsesUsageInspector(true, undefined, undefined, undefined, revoke) : createSseUsageInspector(revoke);
    const wire = frame({ error: { message: "initial rejection" } }) + (eventError ? "event: error\n" : "")
      + frame('{"type":"response.failed","response":{"status":"failed",' + fields + '}}');
    for (const byte of encode(wire)) await inspector.push(new Uint8Array([byte]));
    if (projected) await inspector.end();
    const result = inspector.result(true);
    assert.equal(revoked, billable ? 1 : 0, fields);
    assert.equal(result.outcome, "provider_error");
    if (measured) assert.deepEqual([result.tokens.input, result.tokens.output, result.tokens.total], [10, 2, 12]);
    else assert.equal(result.tokens, null);
  }
});

test("a typed first Responses error is free only until evidence of work", async () => {
  const error = frame({ type: "error", code: "rate_limit_exceeded", message: "fixture", sequence_number: 0 });
  const initial = await inspect(error, true, 1);
  assert.deepEqual(await inspect(error.replace("fixture", "x".repeat(9000)), true), initial);
  assert.equal((await inspect(frame({ type: "error", message: true }), true)).nonbillable, undefined);
  assert.deepEqual(initial, { tokens: null, outcome: "provider_error", nonbillable: true });
  assert.deepEqual(await inspect(error + frame(terminal), true), { ...expected(terminal), outcome: "provider_error" });
  assert.equal((await inspect(frame({ type: "response.created" }) + error, true)).nonbillable, undefined);
  assert.equal((await inspect(error + 'data: {"delta":"work', true)).nonbillable, undefined);
});

test("Responses work witness stays bounded across large output and ancestor replacement", async () => {
  const output = JSON.stringify([{ type: "message", content: [{ text: "x".repeat(2 * 1024 * 1024 + 100) }] }]);
  for (const [body, billable] of [
    ['"response":{"status":"failed","output":' + output + '}', true],
    ['"output":[],"response":{"status":"failed","output":' + output + '}', true],
    ['"response":{"status":"failed","output":' + output + '},"response":{"status":"failed","output":[]}', false],
    ['"response":{"status":"failed","output":[]},"response":{"status":"failed","output":' + output + '}', true],
  ]) {
    let revoked = 0;
    const inspector = createResponsesUsageInspector(true, undefined, undefined, undefined, () => { revoked++; });
    await inspector.push(encode(frame({ error: { message: "rejection" } }) + frame('{"type":"response.failed",' + body + '}')));
    await inspector.end();
    assert.equal(revoked, billable ? 1 : 0);
    assert.deepEqual(inspector.result(true), { tokens: null, outcome: "provider_error" });
  }
});
