import "./typescript-setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { responsesFailureObservation } from "../responses-websocket-diagnostics.ts";
import { tick, fixture, create, respond } from "./responses-websocket-fixture.mjs";

const privateText = "DIAGNOSTIC_PRIVATE_SENTINEL";
const started = (f, id = "response-1") => f.upstream.receive({ type: "response.created", response: { id } });

for (const [name, begin, terminal, outcome, code] of [
  ["upstream error before execution", false, { type: "error", status: 429, error: { code: "rate_limit_exceeded", message: privateText }, headers: { authorization: privateText } }, "error", "rate_limit_exceeded"],
  ["upstream error after execution", true, { type: "error", status: 500, response_id: "response-1", error: { code: "server_error", message: privateText } }, "error", "server_error"],
  ["failed response with nested error", true, { type: "response.failed", response: { id: "response-1", error: { code: "server_error", message: privateText }, output: [privateText] } }, "failed", "server_error"],
  ...["unsupported_native_inflight_message", "unsupported_native_response_reference"].map(code => [code, true, { type: "error", error: { type: "invalid_request_error", code, message: privateText } }, "error", code]),
  ["unknown upstream code", true, { type: "response.failed", response: { id: "response-1", error: { code: privateText, message: privateText } } }, "failed", "other"],
]) test(`failure diagnostic preserves ${name} and settlement exactly once`, async t => {
  const observations = [];
  const f = fixture(t, { observeFailure: e => observations.push(e) });
  f.client.receive(create(undefined, { input: privateText })); await tick();
  if (begin) started(f);
  f.upstream.receive(terminal); await tick();
  f.session.close("upstream_disconnect"); await tick();
  assert.equal(f.upstream.sent.length, 1);
  assert.equal(f.settled.length, 1);
  assert.deepEqual(f.settled[0], { index: 0, outcome, terminal, sent: true, executionStarted: begin });
  assert.ok(f.client.sent.some(x => x === JSON.stringify(terminal)), "wire terminal unchanged");
  assert.deepEqual(observations, [{ request_id: f.admitted[0].requestId, outcome, protocol_reason: null, upstream_close_code: null, upstream_signal: outcome === "error" ? "error_frame" : null, error_code: code, error_status: terminal.status ?? null, sent: true, execution_started: begin }]);
  assert.ok(!JSON.stringify(observations).includes(privateText));
});

test("upstream close records only its numeric code and retains sent-work ownership", async t => {
  const observations = [], f = fixture(t, { observeFailure: e => observations.push(e) });
  f.client.receive(create()); await tick(); started(f);
  const event = new Event("close"); event.code = 1013; event.reason = privateText;
  f.upstream.dispatchEvent(event); await tick();
  assert.equal(f.upstream.sent.length, 1); assert.equal(f.settled.length, 1);
  assert.equal(f.settled[0].outcome, "upstream_disconnect");
  assert.equal(f.settled[0].executionStarted, true);
  assert.equal(observations.length, 1); assert.equal(observations[0].upstream_close_code, 1013);
  assert.equal(observations[0].error_code, null);
  assert.equal(f.client.closeCode, 1000, "observed upstream close code does not alter existing client close behavior");
  assert.equal(JSON.parse(f.client.sent.at(-1)).error.code, "upstream_disconnect");
  assert.ok(!JSON.stringify(observations).includes(privateText));
});

test("an upstream error after an interrupt is distinguishable from transport closure", async t => {
  const observations = [], f = fixture(t, { observeFailure: e => observations.push(e) });
  f.client.receive(create()); await tick(); started(f);
  f.client.receive({ type: "response.interrupt", response_id: "response-1", mode: "discard_partial_items" });
  const error = { type: "error", status: 500, error: { code: "server_error", message: privateText } };
  f.upstream.receive(error); await tick();
  assert.equal(observations.length, 1);
  assert.equal(observations[0].outcome, "upstream_disconnect", "existing ambiguous-control accounting remains conservative");
  assert.equal(observations[0].close_check, "unscoped_error");
  assert.equal(observations[0].upstream_signal, "error_frame");
  assert.equal(observations[0].error_code, "server_error");
  assert.equal(observations[0].error_status, 500);
  assert.equal(observations[0].upstream_close_code, null);
  assert.equal(f.settled.length, 1); assert.equal(f.upstream.sent.length, 2, "one create and one interrupt, no replay");
  assert.ok(f.client.sent.some(x => x === JSON.stringify(error)));
  assert.ok(!JSON.stringify(observations).includes(privateText));
});

for (const [reason, frame, code] of [
  ["frame_type", new Uint8Array([1]), 1009],
  ["frame_size", "x".repeat(257), 1009],
  ["invalid_json", "{" + privateText, 1011],
  ["invalid_frame", JSON.stringify(privateText), 1011],
  ["invalid_control_ack", { type: "response.interrupt.accepted", response_id: "response-1" }, 1011],
  ["invalid_response_identity", { type: "response.created", response: { id: { text: privateText } } }, 1011],
  ["missing_response_start", { type: "response.output_text.delta", response_id: "response-1", delta: privateText }, 1011],
  ["unowned_terminal", { type: "response.completed", response: { status: "completed" } }, 1011],
]) test(`protocol diagnostic identifies ${reason} without retaining the rejected frame`, async t => {
  const observations = [], f = fixture(t, { limits: { upstreamFrameBytes: 256 }, observeFailure: e => observations.push(e) });
  f.client.receive(create()); await tick(); f.upstream.receive(frame); await tick();
  assert.equal(observations.length, 1); assert.equal(observations[0].outcome, "upstream_protocol_error");
  assert.equal(observations[0].protocol_reason, reason);
  assert.equal(observations[0].upstream_close_code, null);
  assert.equal(f.client.closeCode, code); assert.equal(f.upstream.sent.length, 1);
  assert.equal(f.settled.length, 1); assert.equal(f.settled[0].outcome, "upstream_protocol_error");
  assert.ok(!JSON.stringify(observations).includes(privateText));
});

test("a changed response ID has its own protocol reason", async t => {
  const observations = [], f = fixture(t, { observeFailure: e => observations.push(e) });
  f.client.receive(create()); await tick(); started(f); started(f, "another-response"); await tick();
  assert.equal(observations.length, 1); assert.equal(observations[0].protocol_reason, "response_id_changed");
  assert.equal(observations[0].execution_started, true);
});

test("protocol failure on a reused connection keeps pending admission unsent", async t => {
  const gate = Promise.withResolvers(); t.after(() => gate.resolve());
  const observations = [], f = fixture(t, { admit: index => index ? gate.promise : undefined, observeFailure: e => observations.push(e) });
  f.client.receive(create()); await tick(); respond(f); await tick();
  f.client.receive(create()); await tick(); started(f, "unowned-response"); gate.resolve(); await tick();
  assert.equal(observations.length, 1); assert.equal(observations[0].protocol_reason, "unowned_response");
  assert.equal(observations[0].sent, false); assert.equal(observations[0].execution_started, false);
  assert.equal(f.upstream.sent.length, 1); assert.equal(f.settled.length, 2);
});

test("diagnostic exceptions cannot change terminal delivery, dispatch or accounting", async t => {
  let calls = 0;
  const f = fixture(t, { observeFailure: () => { calls++; throw Error("diagnostic unavailable"); } });
  f.client.receive(create()); await tick();
  const terminal = { type: "error", status: 500, error: { code: "server_error" } };
  f.upstream.receive(terminal); await tick();
  assert.equal(calls, 1); assert.equal(f.upstream.sent.length, 1); assert.equal(f.settled.length, 1);
  assert.deepEqual(JSON.parse(f.client.sent.at(-1)), terminal);
});

test("completed/incomplete turns and ordinary client disconnects emit no failure diagnostic", async t => {
  const observations = [], f = fixture(t, { observeFailure: e => observations.push(e) });
  f.client.receive(create()); await tick(); respond(f); await tick();
  f.client.receive(create()); await tick(); started(f, "response-2");
  f.upstream.receive({ type: "response.incomplete", response: { id: "response-2" } }); await tick();
  f.client.receive(create()); await tick(); f.client.close(); await tick();
  assert.deepEqual(observations, []);
  assert.deepEqual(f.settled.map(e => e.outcome), ["completed", "incomplete", "client_disconnect"]);
  assert.equal(f.upstream.sent.length, 3);
});

test("multiplexed failure diagnostics retain one generated request ID per active operation", async t => {
  const observations = [], f = fixture(t, { observeFailure: e => observations.push(e) });
  f.client.receive(create("a")); f.client.receive(create("b")); await tick();
  f.upstream.dispatchEvent(new Event("error")); await tick();
  assert.equal(observations.length, 2); assert.equal(f.settled.length, 2);
  assert.equal(new Set(observations.map(e => e.request_id)).size, 2);
  assert.ok(observations.every(e => e.outcome === "upstream_disconnect" && e.upstream_close_code === null));
  assert.equal(f.upstream.sent.length, 2);
});

test("diagnostic projection rejects arbitrary error values and invalid numeric metadata", () => {
  for (const code of [privateText, { message: privateText }, 502]) for (const close of [privateText, NaN, 999, 5000, 1000.5]) {
    const event = responsesFailureObservation("ws-fixture", "error", { status: privateText, error: { code } }, true, false, { upstreamCloseCode: close });
    assert.equal(event.error_code, "other"); assert.equal(event.error_status, null); assert.equal(event.upstream_close_code, null);
    assert.ok(!JSON.stringify(event).includes(privateText));
  }
});
