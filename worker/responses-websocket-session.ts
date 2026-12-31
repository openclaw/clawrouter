import { responseEventIdentities, responseIdentity, type ResponseIdentity } from "./response-identities.ts";
import { WebSocketContinuationWitnesses } from "./websocket-continuation-witnesses.ts";
import { BodyLease } from "./body-budget.ts";
import { JsonBodyStructureLimit, parseBoundedJson, utf8Length } from "./json-body.ts";
import { responsesFailureObservation, type ResponsesFailureDetails, type ResponsesFailureObservation, type ResponsesProtocolReason } from "./responses-websocket-diagnostics.ts";

type Frame = Record<string, unknown>;
export type ResponsesCloseCause = "client_disconnect" | "upstream_disconnect" | "client_protocol_error" | "upstream_protocol_error" | "router_limit" | "router_error" | "timeout";
type Outcome = "completed" | "incomplete" | "failed" | "error" | ResponsesCloseCause;
type Ending = { outcome: Outcome; terminal: Frame | null };
type ErrorNotice = { code: string; message: string; status: number; lane?: string };

// Admission can settle before it returns an AdmittedResponse. Carry the owner
// cause through abort so a late rejection cannot invent a preflight failure.
export class ResponsesOperationAborted extends Error {
  readonly cause: ResponsesCloseCause;
  constructor(cause: ResponsesCloseCause) { super("Responses operation stopped"); this.cause = cause; }
}

export interface ResponsesSocket {
  send(message: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: any) => void): void;
}

export interface AdmittedResponse {
  /** Route and grant revision; never a credential. Changes require a new socket. */
  pin: string;
  rejectInterrupt?: boolean;
  payload: string;
  timeoutMs: number;
  connect(): Promise<ResponsesSocket>;
  /** Synchronous preflight/observations at send, after any connection wait. */
  beforeSend?(): void;
  publish(identities: readonly ResponseIdentity[], frame: Frame): Promise<void>;
  settle(outcome: Outcome, terminal: Frame | null, sent: boolean, executionStarted: boolean): Promise<void>;
}

export type ResponsesControlObservation = { eventType: "response.create" | "response.interrupt" | "response.steer" | "other"; outcome: "forwarded" | "unsupported_event"; background: boolean };

interface SessionOptions {
  observeControl?(event: ResponsesControlObservation): void;
  observeFailure?(event: ResponsesFailureObservation): void;
  admit(body: Frame, lane: string | null, requestId: string, pin: string | null, signal: AbortSignal, witnesses: WebSocketContinuationWitnesses): Promise<AdmittedResponse>;
  waitUntil(promise: Promise<unknown>): void;
  limits?: Partial<typeof DEFAULT_LIMITS>;
}

// Creates match the HTTP media envelope (Cloudflare delivers at most 32 MiB);
// the isolate body budget, not these per-connection caps, bounds their memory.
const DEFAULT_LIMITS = { active: 16, lanes: 32, buffered: 48, interrupts: 128, frameBytes: 32_000_000, bufferedBytes: 32_000_000, upstreamFrameBytes: 8 * 1024 * 1024, outputBytes: 16 * 1024 * 1024, responseMs: 600_000, connectionMs: 3_600_000 };
const expandedFrameBytes = 8 * 1024 * 1024;
const OUTPUT_LIMIT_ERROR: ErrorNotice = { code: "websocket_connection_limit_reached", message: "Router WebSocket output limit reached; open a new connection.", status: 400 };
const terminalTypes = new Map<string, Outcome>([["response.completed", "completed"], ["response.incomplete", "incomplete"], ["response.failed", "failed"], ["error", "error"]]);

interface Operation {
  lane: string;
  // Parsed once at receipt; it becomes the selection body, never a second copy.
  frame: Frame | null;
  bytes: number;
  lease: BodyLease;
  requestId: string;
  started: number;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  admitted?: AdmittedResponse;
  responseId?: string;
  executionStarted: boolean;
  bindings: Promise<void>;
  publication: Promise<void>;
  previousSettlement?: Promise<void>;
  sent: boolean;
  ending?: Ending;
  settling?: Promise<void>;
}

/** Owns protocol ordering, bounded buffering, and exactly-once per-create settlement. */
export class ResponsesWebSocketSession {
  private client: ResponsesSocket;
  private options: SessionOptions;
  private limits: typeof DEFAULT_LIMITS;
  private lanes = new Map<string, Array<{ frame: Frame; bytes: number; lease: BodyLease }>>();
  private active = new Map<string, Operation>();
  private settling = new Set<Operation>();
  private dispatched = new Map<string, Operation>();
  private terminals = new Map<string, { id: string; rejectInterrupt: boolean }>();
  // Retain only control identities, never operations or request bodies. ACKs can
  // arrive after settlement and after a successor starts on the same lane.
  private interrupts = new Map<string, Set<string>>();
  private rejectedInterrupts = new Map<string, Set<string>>();
  private interruptCount = 0;
  private controlObservations = 0;
  private bufferedBytes = 0;
  private bufferedCount = 0;
  private outputBytes = 0;
  private pin: string | null = null;
  private witnesses = new WebSocketContinuationWitnesses();
  private upstream: ResponsesSocket | null = null;
  private connecting: Promise<ResponsesSocket> | null = null;
  private admissions: Promise<void> = Promise.resolve();
  private publication: Promise<void> = Promise.resolve();
  private publishingBytes = 0;
  private publishingCount = 0;
  private ending: ResponsesCloseCause | null = null;
  private draining = false;
  private drainFailure?: ErrorNotice;
  private connectionTimer: ReturnType<typeof setTimeout>;

  constructor(client: ResponsesSocket, options: SessionOptions) {
    this.client = client;
    this.options = options;
    this.limits = { ...DEFAULT_LIMITS, ...options.limits };
    this.connectionTimer = setTimeout(() => {
      this.close("router_limit", 1000, { code: "websocket_connection_limit_reached", message: "Responses WebSocket connection reached its time limit; open a new connection.", status: 400 });
    }, this.limits.connectionMs);
    client.addEventListener("message", (event) => this.receive(event.data));
    client.addEventListener("close", () => this.close("client_disconnect"));
    client.addEventListener("error", () => this.close("client_disconnect"));
  }

  private receive(data: unknown): void {
    if (this.ending || this.draining) return;
    if (typeof data !== "string") {
      this.close("client_protocol_error", 1003, { code: "unsupported_event", message: "Responses WebSockets accept JSON text events only.", status: 400 });
      return;
    }
    const bytes = utf8Length(data);
    if (bytes > this.limits.frameBytes) {
      this.error("request_too_large", "Event exceeds the router WebSocket frame limit.", 413);
      return;
    }
    // Lease before parsing: under memory pressure a refused create must not
    // first allocate its parsed body. The lane is unknown until then.
    const lease = new BodyLease();
    if (!lease.grow(bytes)) {
      this.error("server_overloaded", "Large request capacity is busy; retry shortly.", 503);
      return;
    }
    if (!this.accept(data, bytes, lease)) lease.release();
  }

  // True when the create is queued and owns the lease from here.
  private accept(data: string, bytes: number, lease: BodyLease): boolean {
    let frame: Frame;
    try {
      // Like HTTP ingress: expanded creates get structural bounds, since 32 MB
      // of tiny values could otherwise expand past the isolate before admission.
      const parsed = bytes > expandedFrameBytes ? parseBoundedJson(data) : JSON.parse(data);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      frame = parsed as Frame;
    } catch (error) {
      if (error instanceof JsonBodyStructureLimit) this.error("request_too_large", "Event exceeds the router JSON structure limits (65536 values, 128 nesting levels, 4096-character keys/numbers).", 413);
      else this.error("invalid_json", "Expected a JSON event object.", 400);
      return false;
    }
    const lane = frame.stream_id === undefined ? "" : frame.stream_id;
    if (typeof lane !== "string" || (frame.stream_id !== undefined && !/^[A-Za-z0-9_.-]{1,256}$/.test(lane))) {
      this.error("invalid_stream_id", "stream_id must contain 1–256 letters, numbers, underscores, hyphens, or periods.", 400);
      return false;
    }
    if (frame.type === "response.interrupt") { this.interrupt(frame, data, lane); return false; }
    if (frame.type !== "response.create" || frame.background === true) {
      this.observeControl(frame, "unsupported_event");
      this.error("unsupported_event", "Only response.create without background execution and response.interrupt are supported.", 400, lane);
      return false;
    }
    if (!this.lanes.has(lane) && lane && [...this.lanes.keys()].filter(Boolean).length >= this.limits.lanes) {
      this.error("websocket_stream_limit_reached", "Named stream limit reached; reuse a stream_id or open a new connection.", 400, lane);
      return false;
    }
    if (this.bufferedCount >= this.limits.buffered || this.bufferedBytes + bytes > this.limits.bufferedBytes) {
      this.error("websocket_queue_full", "Router request queue is full; wait for an active response to finish.", 429, lane);
      return false;
    }
    const queue = this.lanes.get(lane) ?? [];
    this.lanes.set(lane, queue);
    queue.push({ frame, bytes, lease });
    this.bufferedCount++;
    this.bufferedBytes += bytes;
    this.schedule();
    return true;
  }

  private interrupt(frame: Frame, data: string, lane: string): void {
    let id: string | undefined;
    try { id = responseIdentity("response", frame.response_id)?.value; } catch { /* Report a client validation error below. */ }
    if (!id) { this.error("invalid_response_id", "response.interrupt requires a nonempty response_id of at most 256 bytes.", 400, lane); return; }
    if (frame.mode !== "discard_partial_items" || Object.keys(frame).some(key => !["type", "response_id", "mode", "stream_id"].includes(key))) {
      this.observeControl(frame, "unsupported_event");
      this.error("unsupported_event", "response.interrupt supports only response_id, mode discard_partial_items, and optional stream_id.", 400, lane);
      return;
    }
    const op = this.dispatched.get(lane);
    const terminal = this.terminals.get(lane);
    const current = op?.sent && op.responseId === id;
    const rejected = this.rejectedInterrupts.get(lane);
    if (!current && terminal?.id !== id && !rejected?.has(id) && !this.interrupts.get(lane)?.has(id)) {
      this.error("response_not_found", "response_id does not belong to this connection and stream.", 400, lane);
      return;
    }
    // A lifetime cap bounds repeated sends as well as retained late-ACK state.
    // Interrupts bypass the create queue, but cannot create billable work.
    if (this.interruptCount >= this.limits.interrupts) {
      this.close("router_limit", 1000, { code: "websocket_connection_limit_reached", message: "Router WebSocket interrupt limit reached; open a new connection.", status: 400, lane });
      return;
    }
    this.interruptCount++;
    const unsupported = current ? op.admitted?.rejectInterrupt : terminal?.id === id && terminal.rejectInterrupt;
    if (unsupported || rejected?.has(id)) {
      const local = rejected ?? new Set<string>();
      local.add(id);
      this.rejectedInterrupts.set(lane, local);
      this.observeControl(frame, "unsupported_event");
      const ack = {
        type: "response.interrupt.failed",
        response_id: id,
        ...(lane ? { stream_id: lane } : {}),
      };
      this.publish(JSON.stringify(ack), undefined, [], ack);
      return;
    }
    const ids = this.interrupts.get(lane) ?? new Set<string>();
    ids.add(id);
    this.interrupts.set(lane, ids);
    try { this.upstream!.send(data); this.observeControl(frame, "forwarded"); } catch { this.close("upstream_disconnect"); }
  }

  private observeControl(frame: Frame, outcome: ResponsesControlObservation["outcome"]): void {
    // Fixed vocabulary and a lifetime cap: no arbitrary client strings, IDs,
    // bodies or credentials reach diagnostics, even for malformed events.
    if (!this.options.observeControl || this.controlObservations++ >= 16) return;
    const eventType = frame.type === "response.create" || frame.type === "response.interrupt" || frame.type === "response.steer" ? frame.type : "other";
    try { this.options.observeControl({ eventType, outcome, background: frame.background === true }); } catch { /* Diagnostics cannot affect the protocol. */ }
  }

  private schedule(): void {
    if (this.ending || this.draining) return;
    for (const [lane, queue] of this.lanes) {
      if (this.active.size + this.settling.size >= this.limits.active) break;
      if (this.active.has(lane) || !queue.length) continue;
      const queued = queue.shift()!;
      // Unsent denials settle too, but must never become upstream frame owners.
      let previousSettlement: Promise<void> | undefined;
      for (const previous of this.settling) if (previous.lane === lane) previousSettlement = previous.settling;
      const op: Operation = { ...queued, lane, requestId: `ws_${crypto.randomUUID()}`, started: Date.now(), controller: new AbortController(), timer: setTimeout(() => this.timeout(op), this.limits.responseMs), sent: false, executionStarted: false, bindings: Promise.resolve(), publication: Promise.resolve(), previousSettlement };
      this.active.set(lane, op);
      // Serialize admission so large parsed bodies and the first route selection
      // and connection establishment have one owner. Lane sends run separately.
      this.admissions = this.admissions.then(() => this.dispatch(op)).catch(() => this.close("router_error"));
      this.options.waitUntil(this.admissions);
    }
  }

  private async dispatch(op: Operation): Promise<void> {
    if (this.ending || op.ending) { this.retire(op); this.active.delete(op.lane); return; }
    let establishing = false;
    try {
      const body = op.frame!;
      delete body.type;
      delete body.stream_id;
      // Current Codex serializes HTTP transport fields in response.create.
      // The upstream WebSocket contract owns streaming and cannot run background jobs.
      delete body.stream;
      delete body.background;
      op.admitted = await this.options.admit(body, op.lane || null, op.requestId, this.pin, op.controller.signal, this.witnesses);
      if (this.ending || op.ending) { await this.finish(op, this.ending ?? "router_error", null); return; }
      if (this.pin !== null && this.pin !== op.admitted.pin) {
        this.close("router_error", 1000, { code: "provider_unavailable", message: "Responses upstream could not accept this request; open a new connection.", status: 502, lane: op.lane });
        return;
      }
      this.pin = op.admitted.pin;
      const remaining = Math.min(op.admitted.timeoutMs, this.limits.responseMs) - (Date.now() - op.started);
      clearTimeout(op.timer);
      if (remaining <= 0) { this.timeout(op); return; }
      op.timer = setTimeout(() => this.timeout(op), remaining);
      establishing = true;
      if (!this.connecting) this.connecting = op.admitted.connect().then((socket) => {
        this.upstream = socket;
        if (this.ending) { socket.close(1000, "session closed"); return socket; }
        socket.addEventListener("message", (event) => this.upstreamMessage(event.data));
        socket.addEventListener("close", (event) => this.upstreamClosed(event.code));
        socket.addEventListener("error", () => this.upstreamClosed());
        return socket;
      });
      const socket = await this.connecting;
      establishing = false;
      this.options.waitUntil(this.sendOperation(op, socket).catch(() => this.close("router_error")));
    } catch (error) {
      await this.dispatchFailure(op, error, establishing);
    } finally {
      if (!op.admitted) { this.retire(op); this.active.delete(op.lane); this.schedule(); }
    }
  }

  private async sendOperation(op: Operation, socket: ResponsesSocket): Promise<void> {
    try {
      // Admission may overlap the prior turn's accounting, dispatch may not.
      // Keep this lane's wait outside the shared admission/connection chain.
      await op.previousSettlement;
      if (this.ending || op.ending) { await this.finish(op, this.ending ?? "router_error", null); return; }
      op.admitted!.beforeSend?.();
      socket.send(op.admitted!.payload);
      op.sent = true;
      this.dispatched.set(op.lane, op);
      // Settlement captures only immutable accounting facts, never a request body.
      op.admitted!.payload = "";
    } catch (error) {
      await this.dispatchFailure(op, error);
    } finally {
      this.releaseFrame(op);
    }
  }

  private async dispatchFailure(op: Operation, error: unknown, establishing = false): Promise<void> {
    if (this.draining && op.ending && error instanceof ResponsesOperationAborted && error === op.controller.signal.reason) return;
    const failure = error as { status?: number; code?: string; message?: string };
    const notice = { code: failure.code ?? "provider_unavailable", message: failure.code ? failure.message ?? "Request could not be dispatched." : "Responses upstream could not accept this request; open a new connection.", status: failure.status ?? 502, lane: op.lane };
    // Claim the operation before error delivery can synchronously close the
    // client. A cancellation already owned by the session wins this race.
    const finished = this.finish(op, failure.code ? "error" : "upstream_disconnect", failure.code ? this.errorFrame(notice) : null);
    if (failure.code === "accounting_unavailable") {
      if (this.draining) this.drainFailure ??= notice;
      else this.close("router_error", 1000, notice);
    }
    else if (establishing || !failure.code) this.close("upstream_disconnect", 1000, notice);
    else this.error(notice.code, notice.message, notice.status, notice.lane);
    await finished;
  }

  private upstreamClosed(code?: number): void {
    if (this.ending || this.draining) return;
    const details: ResponsesFailureDetails = code === undefined ? { upstreamSignal: "error" } : { upstreamSignal: "close", upstreamCloseCode: code };
    const unfinished = [...this.active.values()].filter(op => !op.ending);
    const notice = unfinished.some(op => op.sent) ? JSON.stringify({
      type: "error", status: 502, error: { type: "server_error", code: "upstream_disconnect",
        message: "Upstream disconnected before the response finished. Check prior work before retrying." },
    }) : undefined;
    const close = (closeCode = 1000) => {
      if (this.drainFailure) {
        if (notice) this.forward(notice);
        this.close("router_error", closeCode, this.drainFailure);
      } else this.close("upstream_disconnect", closeCode, notice, details);
    };
    const pendingTerminal = this.publishingCount > 0 && [...this.active.values()].some(op => op.ending?.terminal);
    const pendingAdmission = unfinished.some(op => !op.admitted);
    if (code !== 1000 || (!pendingTerminal && !pendingAdmission)) { close(); return; }
    this.draining = true;
    try { this.upstream?.close(1000, "session closed"); } catch {}
    for (const op of unfinished) {
      this.options.waitUntil(this.finish(op, "upstream_disconnect", null, details));
      op.controller.abort(new ResponsesOperationAborted("upstream_disconnect"));
    }
    const deadline = setTimeout(() => close(1011), 5_000);
    this.options.waitUntil(Promise.all([this.publication, this.admissions]).finally(() => { clearTimeout(deadline); close(); }));
  }

  private upstreamMessage(data: unknown): void {
    if (this.ending || this.draining) return;
    if (typeof data !== "string") { this.protocolFailure("frame_type", 1009); return; }
    if (utf8Length(data) > this.limits.upstreamFrameBytes) { this.protocolFailure("frame_size", 1009); return; }
    let event: Frame;
    try { event = JSON.parse(data); } catch { this.protocolFailure("invalid_json"); return; }
    if (!event || typeof event !== "object" || Array.isArray(event)) { this.protocolFailure("invalid_frame"); return; }
    if (event.type === "error" && event.status === undefined) {
      const status = event.status_code;
      if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) event.status = status;
    }
    const lane = typeof event.stream_id === "string" ? event.stream_id : "";
    if (event.type === "response.interrupt.accepted" || event.type === "response.interrupt.failed") {
      if ((event.stream_id !== undefined && (typeof event.stream_id !== "string" || !/^[A-Za-z0-9_.-]{1,256}$/.test(lane))) || typeof event.response_id !== "string" || !this.interrupts.get(lane)?.has(event.response_id)) {
        this.protocolFailure("invalid_control_ack");
        return;
      }
      // Control ACKs neither publish continuation ownership nor settle work.
      // Use the wire FIFO even when the owning terminal is still publishing.
      this.publish(data, undefined, [], event);
      return;
    }
    const op = this.dispatched.get(lane);
    const response = event.response && typeof event.response === "object" ? event.response as Frame : null;
    const responseId = typeof response?.id === "string" ? response.id : typeof event.response_id === "string" ? event.response_id : undefined;
    const outcome = terminalTypes.get(String(event.type));
    const duplicate = responseId && outcome && this.terminals.get(lane)?.id === responseId;
    if (duplicate && (event.response_id === undefined || event.response_id === responseId)
      && (event.stream_id === undefined || lane)) return;
    if (event.type === "error") {
      const closeCheck = this.errorCloseCheck(event, lane, op, responseId);
      if (closeCheck) {
        this.close("upstream_disconnect", 1000, data, { ...this.upstreamError(event), closeCheck });
        return;
      }
    }
    // Terminal ownership is synchronous even while publication is pending.
    // Later frames cannot rewrite identity or turn rejected work into execution.
    if (op?.ending) return;
    let identities: ResponseIdentity[];
    try { identities = responseEventIdentities(event); }
    catch { this.protocolFailure("invalid_response_identity"); return; }
    if (identities.length && !op?.sent) { this.protocolFailure("unowned_response"); return; }
    if (op?.sent && responseId) {
      // A late terminal from the previous turn must never bind the next turn.
      // Metadata can identify the response before execution actually starts.
      const starts = event.type === "response.created" || event.type === "response.in_progress";
      if (!op.responseId && !starts && event.type !== "response.metadata") { this.protocolFailure("missing_response_start"); return; }
      if (op.responseId && op.responseId !== responseId) { this.protocolFailure("response_id_changed"); return; }
      op.responseId = responseId;
      if (starts) op.executionStarted = true;
    }
    if (outcome && outcome !== "error" && (!responseId || !op?.responseId)) { this.protocolFailure("unowned_terminal"); return; }
    if (op?.sent && outcome) {
      if (responseId) this.terminals.set(lane, { id: responseId, rejectInterrupt: !!op.admitted?.rejectInterrupt });
      this.claim(op, outcome, event, event.type === "error" ? this.upstreamError(event) : undefined);
    }
    this.publish(data, op?.sent ? op : undefined, identities, event);
    if (op?.ending) this.options.waitUntil(this.finish(op, op.ending.outcome, op.ending.terminal));
  }

  private publish(data: string, op: Operation | undefined, identities: ResponseIdentity[], event: Frame): void {
    const bytes = utf8Length(data);
    if (this.publishingCount >= this.limits.buffered || this.publishingBytes + bytes > this.limits.bufferedBytes || !this.reserveOutput(bytes)) {
      this.close("router_limit", 1009, OUTPUT_LIMIT_ERROR);
      return;
    }
    this.publishingCount++;
    this.publishingBytes += bytes;
    const failed = () => {
      this.close("router_error", 1011, { code: "continuation_unavailable", message: "Continuation ownership could not be recorded; restart with full input.", status: 503, lane: op?.lane });
    };
    // Bindings keep their captured producer and per-op order. Only the terminal
    // delivery joins that chain; earlier wire frames do not wait for storage.
    const bindings = op ? op.bindings.then(async () => {
      if (!this.ending) await op.admitted!.publish(identities, event);
    }).catch(failed) : Promise.resolve();
    if (op) op.bindings = bindings;
    const delivered = this.publication.then(async () => {
      if (terminalTypes.has(String(event.type))) await bindings;
      if (!this.ending) this.send(data);
    }).catch(failed);
    this.publication = delivered;
    // Pending writes and held terminal frames both consume the output bounds.
    const published = Promise.all([bindings, delivered]).then(() => {}).finally(() => { this.publishingCount--; this.publishingBytes -= bytes; });
    if (op) op.publication = published;
    this.options.waitUntil(published);
  }

  private timeout(op: Operation): void {
    if (op.settling) return;
    this.options.waitUntil(this.finish(op, "timeout", null));
    // Without an upstream cancellation acknowledgement, the socket must close:
    // dispatching another same-lane create would overlap an unaccounted response.
    this.close("router_error", 1000, { code: "response_timeout", message: "Response exceeded the router execution deadline; open a new connection.", status: 504, lane: op.lane });
  }

  private finish(op: Operation, outcome: Outcome, terminal: Frame | null, details?: ResponsesFailureDetails): Promise<void> {
    if (op.settling) return op.settling;
    this.claim(op, outcome, terminal, details);
    if (!op.admitted) return Promise.resolve();
    const ending = op.ending!;
    op.settling = op.publication.then(() => {
      // Release admission only after terminal publication; retain the wire owner.
      this.settling.add(op);
      if (this.active.get(op.lane) === op) this.active.delete(op.lane);
      this.schedule();
      return op.admitted!.settle(ending.outcome, ending.terminal, op.sent, op.executionStarted);
    }).catch(() => {
      this.close("router_error", 1000, { code: "accounting_unavailable", message: "Response accounting could not finish; open a new connection.", status: 503, lane: op.lane });
    }).finally(() => {
      this.retire(op);
      this.settling.delete(op);
      if (this.active.get(op.lane) === op) this.active.delete(op.lane);
      if (this.dispatched.get(op.lane) === op) this.dispatched.delete(op.lane);
      this.schedule();
    });
    return op.settling;
  }

  private claim(op: Operation, outcome: Outcome, terminal: Frame | null, details?: ResponsesFailureDetails): void {
    if (op.ending) return;
    clearTimeout(op.timer);
    op.ending = { outcome, terminal };
    if (this.options.observeFailure && outcome !== "completed" && outcome !== "incomplete" && outcome !== "client_disconnect") {
      try { this.options.observeFailure(responsesFailureObservation(op.requestId, outcome, terminal, op.sent, op.executionStarted, details)); }
      catch { /* Diagnostics cannot change termination ownership or accounting. */ }
    }
  }

  private protocolFailure(reason: ResponsesProtocolReason, code = 1011): void {
    this.close("upstream_protocol_error", code, undefined, { protocolReason: reason });
  }

  private errorCloseCheck(
    event: Frame,
    lane: string,
    op: Operation | undefined,
    responseId: string | undefined,
  ): ResponsesFailureDetails["closeCheck"] {
    if (!this.interrupts.size) return !lane && !op?.sent ? "missing_owner" : undefined;
    if (event.response_id !== undefined && event.response_id !== responseId) return "conflicting_identity";
    if (event.stream_id !== undefined && !lane) return "conflicting_identity";
    if (!op?.sent) return "missing_owner";
    if (op.ending) return "terminal_owner";
    const interrupted = this.interrupts.get(lane);
    if (responseId && responseId === op.responseId && !interrupted?.has(responseId)) return;
    if (!lane) return "unscoped_error";
    if (interrupted) return "interrupt_ambiguous";
  }

  private upstreamError(event: Frame): ResponsesFailureDetails {
    return { upstreamSignal: "error_frame", errorCode: (event.error as Frame | null)?.code, errorStatus: event.status };
  }

  private releaseFrame(op: Operation): void {
    if (op.frame === null) return;
    op.frame = null;
    this.bufferedBytes -= op.bytes;
    this.bufferedCount--;
  }

  // Accounting can own the body until settlement; only then return its lease.
  private retire(op: Operation): void {
    this.releaseFrame(op);
    op.lease.release();
  }

  private error(code: string, message: string, status: number, lane = ""): void {
    if (this.ending) return;
    this.forward(JSON.stringify(this.errorFrame({ code, message, status, lane })));
  }

  private errorFrame({ code, message, status, lane }: ErrorNotice): Frame {
    return { type: "error", status, ...(lane ? { stream_id: lane } : {}), error: { type: "invalid_request_error", code, message } };
  }

  private forward(message: string): void {
    if (this.ending) return;
    if (this.reserveOutput(utf8Length(message))) this.send(message);
  }

  private reserveOutput(bytes: number): boolean {
    this.outputBytes += bytes;
    // Workers WebSocket.send has no drain promise or supported bufferedAmount.
    // A cumulative cap bounds even a peer that never reads; reconnect, never replay here.
    if (this.outputBytes > this.limits.outputBytes) {
      this.close("router_limit", 1009, OUTPUT_LIMIT_ERROR);
      return false;
    }
    return true;
  }

  private send(message: string): void {
    try { this.client.send(message); } catch { this.close("client_disconnect"); }
  }

  close(cause: ResponsesCloseCause = "router_error", code = 1000, notice?: ErrorNotice | string, details?: ResponsesFailureDetails): void {
    if (this.ending) return;
    this.ending = cause;
    this.witnesses.close();
    clearTimeout(this.connectionTimer);
    for (const queue of this.lanes.values()) {
      for (const item of queue) { this.bufferedBytes -= item.bytes; this.bufferedCount--; item.lease.release(); }
      queue.length = 0;
    }
    const operations = [...this.active.values(), ...this.settling];
    for (const op of operations) this.options.waitUntil(this.finish(op, cause, null, details));
    for (const op of operations) {
      const ownedCause = op.ending!.outcome;
      op.controller.abort(new ResponsesOperationAborted(ownedCause === "timeout" ? "timeout" : cause));
    }
    // Cause ownership precedes abort, error delivery and reciprocal close events.
    if (notice) {
      if (typeof notice === "string" && this.outputBytes + utf8Length(notice) > this.limits.outputBytes) { notice = OUTPUT_LIMIT_ERROR; code = 1009; }
      try { this.client.send(typeof notice === "string" ? notice : JSON.stringify(this.errorFrame(notice))); } catch { /* Peer already closed. */ }
    }
    try { this.upstream?.close(code, "session closed"); } catch { /* Socket already closed. */ }
    try { this.client.close(code, "session closed"); } catch { /* Socket already closed. */ }
  }
}
