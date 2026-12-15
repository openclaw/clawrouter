import { gemini4Hop, googleStreamBilling } from "./google-hop-billing.ts";
import { inputRetirement } from "./input-retirement.ts";
import { extractVoyageEmbeddingUsage } from "./voyage-embeddings.ts";
import type { ValidatedNativeUsage } from "./native-response.ts";
import { createResponseReceiptInspection, perplexitySearchOutcome, type RequestTariffOutcome, type RequestTariff } from "./request-tariff.ts";
import { createNativeEventObserver } from "./native-events.ts";
import { createRadiusEventInspector } from "./provider-radius.ts";
import { createOllamaChatInspector, ollamaChatFormat } from "./provider-ollama.ts";
import { createBedrockEventStreamInspector } from "./bedrock-eventstream.ts";
import { extractImageUsageTokens } from "./image-generation.ts";
import { extractCompactUsageTokens } from "./responses-compact.ts";
import { createResponsesUsageInspector, type ResponsesInspectionTools } from "./responses-usage.ts";
import { createSseUsageInspector, extractUsageTokens, responseOutcome, usageInspectionLimit, type ResponsesObservation, type UsageInspection, type UsageTokenContext } from "./token-usage.ts";
import { HttpOperation, InternalHttpAbort } from "./http-operation.ts";
import { HttpError } from "./http-error.ts";
import { nativeErrorEnvelope, type NativeErrorContext, type NativeErrorDetails } from "./native-errors.ts";
import { createJsonTokenizer } from "./json-tokens.ts";

import type { HostedSearchUsage } from "./responses-hosted-usage.ts";

export interface ObservedUsage extends UsageInspection { delivery: "complete" | "failed" | "canceled"; binaryComplete?: true; nonbillable?: true; hostedSearch?: HostedSearchUsage; requestTariffOutcome?: import("./request-tariff.ts").RequestTariffOutcome; requestCostReceipt?: import("./pricing.ts").RequestCostReceipt }
export interface ResponseBodyInspection {
  push(bytes: Uint8Array): Promise<void>; end(): Promise<void>;
  acceptJson?(value: unknown, failed?: boolean): void;
  tools?: ResponsesInspectionTools;
  qualify?(): Promise<void>;
  observe?(fact: ResponsesObservation): Promise<void>;
}

export function proxyResponseHeaders(response: Response, providerId: string): Headers {
  const headers = new Headers(response.headers);
  for (const name of ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "set-cookie", "trailer", "transfer-encoding", "upgrade", "x-clawrouter-grant-failover", "x-clawrouter-error-code", "openai-organization", "openai-project", "anthropic-organization-id", "anthropic-workspace-id"]) headers.delete(name);
  headers.set("x-clawrouter-upstream-provider", providerId);
  return headers;
}

// Accounting observes the delivered stream; a tee would drain upstream ahead of
// the client and buffer arbitrary output. Responses retain only bounded scalar
// metadata; other formats keep their existing bounded JSON/frame inspection.
export function observeUsage(response: Response, operation = new HttpOperation(), bodyInspection?: ResponseBodyInspection, responseFormat?: string, tariff?: RequestTariff, validated?: ValidatedNativeUsage, usageContext?: Readonly<UsageTokenContext>, openAiRequestId?: string): { response: Response; result: Promise<ObservedUsage>; retired: Promise<void> } {
  const signal = operation.signal;
  const speech = responseFormat === "audio.binary";
  const gemini = response.ok && gemini4Hop(usageContext);
  if (openAiRequestId && !response.ok && operation.receivedRejection && operation.signal.aborted) {
    return { response, retired: Promise.resolve(), result: Promise.resolve({ tokens: null, nonbillable: true, outcome: "provider_error", delivery: "complete" }) };
  }
  if (!response.body && gemini) { operation.stop("complete"); return { response, retired: Promise.resolve(),
    result: Promise.resolve({ tokens: null, nonbillable: true, outcome: "provider_error", delivery: "complete" }) }; }
  if (!response.body) { operation.stop("complete"); return { response, retired: Promise.resolve(), result: Promise.resolve({ tokens: null, outcome: speech || [ollamaChatFormat, "radius.messages"].includes(responseFormat ?? "") ? "provider_error" : null, delivery: "complete" }) }; }
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const mime = contentType.split(";")[0].trim();
  const audio = /^audio\/[!#$%&'*+.^_`|~0-9a-z-]+$/.test(mime) || mime === "application/octet-stream";
  const eventStream = !speech && contentType.includes("text/event-stream"), json = !speech && contentType.includes("json");
  const images = responseFormat === "openai.images_generations";
  const compact = responseFormat === "openai.responses_compact";
  const revokeRejection = response.ok && operation.receivedRejection ? () => operation.revokeRejection() : undefined;
  const receipt = tariff?.kind === "outcome_request" ? createResponseReceiptInspection(tariff) : undefined;
  const responses = compact && json ? createResponsesUsageInspector(false, bodyInspection?.tools, undefined, extractCompactUsageTokens) : images && json ? createResponsesUsageInspector(false, undefined, undefined, extractImageUsageTokens) : responseFormat === "openai.responses" && (eventStream || json) ? createResponsesUsageInspector(eventStream, bodyInspection?.tools, bodyInspection?.observe, undefined, revokeRejection, receipt) : null;
  const bedrock = responseFormat === "aws_bedrock.eventstream" && mime === "application/vnd.amazon.eventstream" ? createBedrockEventStreamInspector() : null;
  const radius = responseFormat === "radius.messages" && eventStream ? createNativeEventObserver(createRadiusEventInspector()) : null;
  const nativeChat = responseFormat === ollamaChatFormat || responseFormat === "radius.messages";
  const ollama = responseFormat === ollamaChatFormat && ["application/json", "application/x-ndjson"].includes(mime) ? createOllamaChatInspector(mime === "application/json" ? "json" : "ndjson") : null;
  const checkpoints = gemini && responseFormat === "google.stream_generate_content" && mime === "text/event-stream" ? googleStreamBilling(usageContext?.googleCandidates) : undefined;
  const unaryHop = gemini && responseFormat === "google.generate_content" && mime === "application/json";
  let upstreamEof = false;
  const sse = !nativeChat && !bedrock && !compact && !images && !responses && eventStream ? createSseUsageInspector(revokeRejection, bodyInspection?.acceptJson, usageContext, checkpoints?.accept) : null;
  const reportStreamFailure = !!openAiRequestId && response.ok && eventStream && (responseFormat === "openai.responses" || responseFormat === "openai.chat_completions");
  const frames = reportStreamFailure ? openAiFrameDelivery(value => openAiFrameError(openAiRequestId!, value)) : undefined;
  let deliveredTerminal = false, deliveredCompletion = false;
  let inspect = !validated && !nativeChat && !bedrock && !compact && !images && !responses && !sse && responseFormat !== "minimax.h3_images" && json;
  const searchTariff = responseFormat === "perplexity.search" && tariff?.kind === "successful_request";
  const decoder = new TextDecoder("utf-8", { fatal: searchTariff });
  let requestTariffOutcome: RequestTariffOutcome = "unknown";
  const reader = response.body.getReader(), sourceRetired = replayRetirements.get(response.body);
  const input = sourceRetired ? replayInputOwner(reader, sourceRetired) : inputRetirement(reader);
  let text = "", bytes = 0, nonempty = false, finished = false;
  let completedJson: UsageInspection | undefined;
  let resolve!: (result: ObservedUsage) => void;
  const result = new Promise<ObservedUsage>(done => { resolve = done; });
  let resolveRetired!: () => void, rejectRetired!: (reason: unknown) => void;
  const retired = new Promise<void>((yes, no) => { resolveRetired = yes; rejectRetired = no; });
  void retired.catch(() => undefined);
  let pulling: Promise<void> | undefined;
  // Abort notifies delivery/accounting immediately. The actual callback must
  // still settle before its retained chunk/inspection owner can retire.
  async function publication<T>(pending: Promise<T>): Promise<T> {
    try { return await pending; }
    catch (error) { operation.stop("publication", error); throw error; }
  }
  function inspectJson(value: unknown): UsageInspection {
    return { tokens: responseFormat === "voyage.embeddings"
      ? response.ok && mime === "application/json" ? extractVoyageEmbeddingUsage(value) : null
      : extractUsageTokens(value, usageContext), outcome: responseOutcome(value) };
  }
  function finish(delivery: ObservedUsage["delivery"], reason?: unknown): void {
    if (finished) return;
    finished = true;
    signal.removeEventListener("abort", aborted);
    if (delivery === "canceled") operation.cancel(reason);
    else operation.stop(delivery === "complete" ? "complete" : "upstream", reason);
    delivery = operation.delivery ?? delivery;
    let inspection: UsageInspection = validated ?? radius?.result() ?? ollama?.result(delivery === "complete") ?? bedrock?.result(delivery === "complete") ?? responses?.result(delivery === "complete") ?? sse?.result(delivery === "complete") ?? { tokens: null, outcome: null };
    if (nativeChat && (!ollama && !radius || delivery === "complete" && !inspection.outcome)) inspection.outcome = "provider_error";
    if (delivery === "complete" && completedJson) inspection = completedJson;
    else if (delivery === "complete" && inspect) {
      try {
        text += decoder.decode();
        const value: unknown = JSON.parse(text);
        if (searchTariff && mime === "application/json") requestTariffOutcome = perplexitySearchOutcome(value, response.status);
        inspection = inspectJson(value);
      } catch { inspection.outcome = "provider_error"; }
    }
    if (responseFormat === "perplexity.search") inspection.tokens = null;
    if (searchTariff && requestTariffOutcome === "failed") inspection.outcome = "provider_error";
    responses?.stop(); text = "";
    // Binary delivery supplies completion only, never synthetic token usage.
    // A partial, empty, or wrong-MIME response cannot discount the reservation.
    const binaryComplete = speech && response.ok && delivery === "complete" && audio && nonempty;
    if (speech && !binaryComplete) inspection.outcome = "provider_error";
    const hostedSearch = responses && !images && !compact ? responses.hostedUsage(delivery === "complete") : undefined;
    const requestCostReceipt = receipt?.result(delivery === "complete") ?? validated?.requestCostReceipt;
    // A local publication failure after upstream EOF is not a dropped Google hop.
    const hop = checkpoints?.finish(inspection) ?? (unaryHop && (!upstreamEof && delivery !== "complete" || upstreamEof && inspection.outcome === "provider_error")
      ? { tokens: null, outcome: "provider_error" as const, nonbillable: true as const } : undefined);
    if (hop) inspection = hop;
    resolve({ ...inspection, delivery, ...(operation.receivedRejection ? { nonbillable: true as const } : {}), ...(binaryComplete ? { binaryComplete: true as const } : {}),
      ...(hostedSearch ? { hostedSearch } : {}), ...(requestCostReceipt ? { requestCostReceipt } : {}),
      ...(searchTariff ? { requestTariffOutcome: delivery === "complete" ? requestTariffOutcome : "unknown" as const } : {}) });
    // Claim completion before cancellation can resolve/reject a pending read.
    // The result owns accounting even if the transport's cancellation rejects.
    const cleanup = input.retire(delivery === "complete" ? "eof" : "cancel", reason);
    // finish() never awaits this from inside pull: joining our own active pull
    // here is safe only because the pull returns without awaiting retirement.
    void Promise.all([cleanup, pulling]).then(resolveRetired, rejectRetired);
    // Downstream cancellation remains prompt. Only retired certifies cleanup
    // and permits the proxy's separately retained capacity owner to release.
  }
  let downstream: ReadableStreamDefaultController<Uint8Array>;
  function streamFailure(reason?: unknown) {
    if (frames?.hasForwardedTail()) { downstream.error(new Error("Upstream stream ended during an oversized frame.")); return; }
    downstream.enqueue(openAiStreamError(openAiRequestId!, reason));
    downstream.close();
  }
  function hasDeliveredTerminal() { return !frames?.hasForwardedTail() && (deliveredCompletion || deliveredTerminal && !frames?.hasPendingWork()); }
  function aborted() {
    if (finished) return;
    const report = reportStreamFailure && signal.reason instanceof InternalHttpAbort && signal.reason.cause === "deadline";
    void finish("canceled", signal.reason);
    if (report) { if (hasDeliveredTerminal()) downstream.close(); else streamFailure(signal.reason); }
    else downstream.error(signal.reason);
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) { downstream = controller; },
    pull(controller) {
      const work = (async () => {
      try {
        while (!finished) {
        const next = await input.read(() => reader.read());
        if (finished) return; // A pending read can resolve after consumer cancellation.
        if (next.done) {
          upstreamEof = true;
          sse?.end();
          if (inspect && bodyInspection?.acceptJson) {
            try {
              text += decoder.decode();
              const value: unknown = JSON.parse(text);
              completedJson = inspectJson(value);
              bodyInspection.acceptJson(value);
            } catch { completedJson = { tokens: null, outcome: "provider_error" }; }
            text = ""; inspect = false;
          }
          if (bodyInspection) await publication(bodyInspection.end()); if (finished) return;
          if (responses) await (bodyInspection?.observe ? publication(responses.end()) : responses.end()); if (finished) return;
          if (responses && bodyInspection?.qualify) await publication(bodyInspection.qualify()); if (finished) return;
          const terminalTail = frames?.terminalTail();
          if (terminalTail) { controller.enqueue(terminalTail); deliveredTerminal = true; }
          if (reportStreamFailure && !terminalTail && !hasDeliveredTerminal()) { finish("failed"); streamFailure(); return; }
          finish("complete"); controller.close(); return;
        }
        const framed = frames?.push(next.value, deliveredTerminal);
        nonempty ||= next.value.byteLength > 0;
        if (bodyInspection?.observe) await publication(bodyInspection.push(next.value));
        if (finished) return;
        if (responses) {
          const push = (data: Uint8Array) => bodyInspection?.observe ? publication(responses.push(data)) : responses.push(data);
          const boundary = framed?.boundary ?? 0;
          if (boundary && boundary < next.value.length) {
            await push(next.value.subarray(0, boundary)); if (finished) return;
            await push(next.value.subarray(boundary));
          } else await push(next.value);
          if (finished) return;
        }
        if (!checkpoints) sse?.push(next.value);
        bedrock?.push(next.value);
        ollama?.push(next.value);
        radius?.push(next.value);
        if (inspect) {
          bytes += next.value.byteLength;
          if (bytes > usageInspectionLimit) { inspect = false; text = ""; }
          else text += decoder.decode(next.value, { stream: true });
        }
        // Identity registration owns publication; the same reader still owns
        // demand, cancellation, and usage when the durable write fails.
        if (bodyInspection && !bodyInspection.observe) await publication(bodyInspection.push(next.value));
        if (finished) return;
        if (responses && bodyInspection?.qualify) await publication(bodyInspection.qualify());
        if (!finished) {
          // A Google receipt commits when its frame reaches the downstream reader,
          // not while a publication callback may still reject the chunk.
          if (checkpoints) sse?.push(next.value);
          if (framed) {
            if (!framed.wire.length) continue;
            for (const part of framed.wire) controller.enqueue(part);
          } else controller.enqueue(next.value);
          if (framed) {
            deliveredTerminal = framed.terminal || (responses ?? sse)?.hasTerminal() === true;
            deliveredCompletion ||= (responses ?? sse)?.hasCompletedTerminal() === true;
          }
        }
        return;
        }
      } catch (error) {
        if (!finished) {
          finish("failed", error);
          if (!reportStreamFailure) controller.error(error);
          else if (hasDeliveredTerminal()) controller.close();
          else streamFailure(error);
        }
      }
      })();
      pulling = work;
      return work.finally(() => { if (pulling === work) pulling = undefined; });
    },
    cancel(reason) { return finish("canceled", reason); },
  }, { highWaterMark: 0 });
  // workerd can drop its response pump without calling the JS stream's cancel.
  // Ingress abort is the authoritative caller-lifecycle signal in that case.
  if (signal.aborted) aborted();
  else signal.addEventListener("abort", aborted, { once: true });
  const headers = reportStreamFailure ? new Headers(response.headers) : response.headers;
  if (reportStreamFailure) headers.delete("content-length");
  return { response: new Response(body, { status: response.status, statusText: response.statusText, headers }), result, retired };
}

function openAiStreamError(requestId: string, reason?: unknown, details?: NativeErrorDetails & { status: number }): Uint8Array {
  const timeout = reason instanceof InternalHttpAbort && reason.cause === "deadline";
  const status = details?.status ?? (timeout ? 504 : 502);
  const error = { type: details?.type || (status === 429 ? "rate_limit_error" : "server_error"), code: details && usableUpstreamCode(details.code) ? details.code! : fallbackUpstreamCode(status),
    message: details ? cleanUpstreamMessage(details.message) || "Upstream returned an unreadable SSE event." : timeout ? "Upstream response timed out." : "Upstream stream ended before a readable terminal event." };
  return new TextEncoder().encode(`event: error\ndata: ${JSON.stringify({ type: "error", status, request_id: requestId, code: error.code, message: error.message, error })}\n\n`);
}

function openAiFrameError(requestId: string, value?: Record<string, unknown>): Uint8Array {
  const details = upstreamError(JSON.stringify(value ?? {})), candidate = value?.status ?? details.code;
  const status = typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 502;
  if (details.type === "error" || details.type === "response.failed") details.type = undefined;
  return openAiStreamError(requestId, undefined, { ...details, status });
}

function openAiFrameDelivery(replacement: (value?: Record<string, unknown>) => Uint8Array) {
  const limit = 64 * 1024;
  let tail = new Uint8Array(0), size = 0, lineContent = false, skipLf = false, boundaryCr = false, forwarded = false;
  function terminalTail() {
    if (forwarded || !size) return;
    let bytes: Uint8Array = tail.subarray(0, size);
    const terminal = sseTerminal(bytes);
    if (!terminal) return;
    if (terminal === "unreadable-error") return replacement(parseSseJsonObject(sseEventFields(bytes).dataLines.join("\n")));
    bytes = sanitizeSseErrorMessage(bytes) ?? bytes;
    const suffix = bytes[bytes.length - 1] === 10 ? 1 : 2;
    const wire = new Uint8Array(bytes.length + suffix);
    wire.set(bytes); wire.fill(10, bytes.length);
    return wire;
  }
  return { hasForwardedTail: () => forwarded, hasPendingWork: () => !!size && sseEventFields(tail.subarray(0, size)).dataLines.some(data => !!data.trim()), terminalTail, push(chunk: Uint8Array, terminalDelivered: boolean) {
    let boundary = 0, firstBoundary = 0;
    for (let i = 0; i < chunk.length; i++) {
      const byte = chunk[i];
      if (skipLf) {
        skipLf = false;
        if (byte === 10) { if (boundaryCr) { if (firstBoundary === i) firstBoundary = i + 1; boundary = i + 1; } continue; }
      }
      if (byte !== 10 && byte !== 13) { lineContent = true; continue; }
      boundaryCr = !lineContent;
      if (boundaryCr) { boundary = i + 1; firstBoundary ||= boundary; }
      skipLf = byte === 13; lineContent = false;
    }
    const wire: Uint8Array[] = [];
    const terminal = { seen: terminalDelivered };
    function append(bytes: Uint8Array) {
      if (!bytes.length) return;
      const repaired = replaceMalformedSseErrors(bytes, limit, terminal, replacement);
      if (repaired) { for (const part of repaired) if (part.length) wire.push(part); }
      else wire.push(bytes);
    }
    if (boundary) {
      if (forwarded) {
        wire.push(chunk.subarray(0, firstBoundary));
        terminal.seen = false;
        append(chunk.subarray(firstBoundary, boundary));
      } else if (size && firstBoundary) {
        const head = chunk.subarray(0, firstBoundary);
        if (size + firstBoundary <= limit) {
          const complete = new Uint8Array(size + firstBoundary);
          complete.set(tail.subarray(0, size)); complete.set(head, size);
          append(complete);
        } else { wire.push(tail.subarray(0, size), head); terminal.seen = false; }
        size = 0; tail = new Uint8Array(0);
        append(chunk.subarray(firstBoundary, boundary));
      } else append(boundary === chunk.length ? chunk : chunk.subarray(0, boundary));
      forwarded = false;
    }
    let pendingStart = boundary;
    if (!boundary && size && !forwarded && tail[0] === 58) {
      let end = 0;
      while (end < chunk.length && chunk[end] !== 10 && chunk[end] !== 13) end++;
      if (end < chunk.length) {
        pendingStart = end + (chunk[end] === 13 && chunk[end + 1] === 10 ? 2 : 1);
        wire.push(tail.subarray(0, size), chunk.subarray(0, pendingStart));
        size = 0; tail = new Uint8Array(0);
      }
    }
    if (!size && !forwarded) {
      const commentStart = pendingStart;
      while (chunk[pendingStart] === 58) {
        let end = pendingStart + 1;
        while (end < chunk.length && chunk[end] !== 10 && chunk[end] !== 13) end++;
        if (end === chunk.length) break;
        pendingStart = end + (chunk[end] === 13 && chunk[end + 1] === 10 ? 2 : 1);
      }
      if (pendingStart > commentStart) wire.push(chunk.subarray(commentStart, pendingStart));
    }
    const pending = chunk.subarray(pendingStart);
    if (pending.length) {
      const needed = size + pending.length;
      if (forwarded || needed > limit) {
        if (size) wire.push(tail.subarray(0, size));
        wire.push(pendingStart ? pending : chunk);
        size = 0; tail = new Uint8Array(0); forwarded = true;
        return { wire, boundary, terminal: terminal.seen };
      }
      if (needed > tail.length) {
        const grown = new Uint8Array(Math.min(limit, Math.max(needed, tail.length * 2, 4096)));
        grown.set(tail.subarray(0, size)); tail = grown;
      }
      tail.set(pending, size); size = needed;
    }
    return { wire, boundary, terminal: terminal.seen };
  } };
}

function replaceMalformedSseErrors(wire: Uint8Array, limit: number, terminal: { seen: boolean }, replacement: (value?: Record<string, unknown>) => Uint8Array): Uint8Array[] | undefined {
  let parts: Uint8Array[] | undefined, copied = 0;
  for (let start = 0; start < wire.length;) {
    const frame = sseEventBoundary(wire, start, wire.length);
    if (!frame) break;
    if (frame.end - start > limit) terminal.seen = false;
    else if (frame.start > start) {
      const { eventType, dataLines } = sseEventFields(wire.subarray(start, frame.start));
      const data = dataLines.join("\n"), done = data.trim() === "[DONE]", value = parseSseJsonObject(data);
      if (isSseError(eventType, value) && (!value || !readableSseError(value)) || !!data.trim() && !done && !value) {
        (parts ??= []).push(wire.subarray(copied, start), replacement(value));
        copied = frame.end;
        terminal.seen = true;
      } else if (done || value && value.type !== "response.metadata") {
        const sanitized = isSseError(eventType, value) ? sanitizeSseErrorMessage(wire.subarray(start, frame.end), value) : undefined;
        if (sanitized) { (parts ??= []).push(wire.subarray(copied, start), sanitized); copied = frame.end; }
        terminal.seen = done || !!(value && (eventType === "error" || responseOutcome(value) || value.type === "response.canceled"));
      }
    }
    start = frame.end;
  }
  if (!parts) return;
  parts.push(wire.subarray(copied));
  return parts;
}

function isSseError(eventType: string, value?: Record<string, unknown>): boolean {
  return eventType === "error" || eventType === "response.failed" || !!value && (value.error != null || value.type === "error" || value.type === "response.failed");
}

function readableSseError(value: Record<string, unknown>): boolean {
  const message = upstreamErrorObject(value).message;
  return typeof message === "string" && !!cleanUpstreamMessage(message);
}

function sanitizeSseErrorMessage(bytes: Uint8Array, value = parseSseJsonObject(sseEventFields(bytes).dataLines.join("\n"))): Uint8Array | undefined {
  if (!value || !isSseError(sseEventFields(bytes).eventType, value)) return;
  const error = upstreamErrorObject(value), message = typeof error.message === "string" ? cleanUpstreamMessage(error.message) : undefined;
  if (!message || message === error.message) return;
  error.message = message;
  let written = false;
  const wire = new TextDecoder().decode(bytes).replace(/^data(?::[^\r\n]*)?(\r\n|\r|\n|$)/gm, (_, ending: string) => {
    if (written) return "";
    written = true;
    return `data: ${JSON.stringify(value)}${ending}`;
  });
  return new TextEncoder().encode(wire);
}

function sseTerminal(bytes: Uint8Array): "readable" | "unreadable-error" | undefined {
  try {
    const { eventType, dataLines } = sseEventFields(bytes, true);
    const data = dataLines.join("\n"), value = parseSseJsonObject(data);
    if (isSseError(eventType, value)) return value ? readableSseError(value) ? "readable" : "unreadable-error" : undefined;
    if (data.trim() === "[DONE]" || value && (responseOutcome(value) || value.type === "response.canceled")) return "readable";
  } catch { }
}

function parseSseJsonObject(data: string): Record<string, unknown> | undefined {
  try { const value: unknown = JSON.parse(data); if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>; }
  catch { }
}

// Inspect only a bounded error prefix and replay it through the original reader.
// Oversized, fragmented or malformed errors retain their original wire response.
export async function inspectJsonError(response: Response, operation: HttpOperation): Promise<{ response: Response; body?: string }> {
  if (!response.body) return { response };
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  const decoder = new TextDecoder();
  let bytes = 0, body = "", done = false;
  try {
    for (let reads = 0; reads < 128; reads++) {
      const next = await operation.wait(reader.read());
      done = next.done;
      if (done) return { response: replayResponse(response, reader, chunks, true), body: body + decoder.decode() };
      chunks.push(next.value);
      bytes += next.value.byteLength;
      if (bytes > 64 * 1024) break;
      body += decoder.decode(next.value, { stream: true });
    }
  } catch {
    if (operation.signal.aborted) {
      void reader.cancel(operation.signal.reason).catch(() => undefined); reader.releaseLock();
      operation.signal.throwIfAborted();
    }
  }
  return { response: replayResponse(response, reader, chunks, done) };
}

export async function normalizePreStreamError(response: Response, streamingRequested: boolean, operation = new HttpOperation(), native?: NativeErrorContext, openAi = false): Promise<Response> {
  if (!streamingRequested && !(openAi && response.status >= 400)) return response;
  const eventStream = response.headers.get("content-type")?.toLowerCase().includes("text/event-stream") === true;
  if (response.status >= 400) {
    const inspection = openAi && response.body ? new HttpOperation(operation.signal, 5000) : operation;
    if (inspection !== operation && eventStream) operation.acceptRejection(response.status);
    try {
      if (eventStream && response.body) return await normalizeFirstSseEvent(response, response.status, inspection, native, openAi);
      const body = await readLimited(response, 64 * 1024, inspection, openAi);
      // Valid native JSON errors are already the wire contract: preserve even
      // whitespace and extension fields instead of rebuilding their envelope.
      const upstream = upstreamError(body);
      const preserveNative = native && nativeJsonError(body, native) && (!openAi || upstream.message && cleanUpstreamMessage(upstream.message) === upstream.message);
      if (preserveNative && (!openAi || usableUpstreamCode(upstream.code))) return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
      return mappedUpstreamError(response, upstream, response.status, native, openAi, preserveNative ? JSON.parse(body) : undefined);
    } catch {
      // Failure to read error details cannot replace an accepted HTTP status.
      // The operation still owns cancellation and the accounting cause.
      return mappedUpstreamError(response, {}, response.status, native, openAi);
    } finally { if (inspection !== operation) inspection.stop("complete"); }
  }
  if (openAi && response.ok && !response.body) throw new HttpError(502, "upstream_error", "Upstream returned no response body.");
  if (!response.ok || !eventStream || !response.body) return response;
  return normalizeFirstSseEvent(response, null, operation, native, openAi);
}

const FIRST_SSE_EVENT_LIMIT = 8 * 1024;

async function normalizeFirstSseEvent(response: Response, errorStatus: number | null, operation: HttpOperation, native?: NativeErrorContext, openAi = false): Promise<Response> {
  const reader = response.body!.getReader();
  const chunks: Uint8Array[] = [];
  const sniffed = new Uint8Array(FIRST_SSE_EVENT_LIMIT);
  let sniffedLength = 0;
  let eventStart = 0;
  let transferred = false;
  try {
    while (true) {
      // Missing details on a known rejection must leave its fallback body readable.
      // A failed HTTP 200 sniff still owns the failure before reader cleanup.
      const { done, value } = await operation.wait(reader.read(), errorStatus === null ? "upstream" : undefined);
      if (value?.byteLength) {
        chunks.push(value);
        const copyLength = Math.min(value.byteLength, FIRST_SSE_EVENT_LIMIT - sniffedLength);
        if (copyLength > 0) {
          sniffed.set(value.subarray(0, copyLength), sniffedLength);
          sniffedLength += copyLength;
        }
      }
      while (eventStart < sniffedLength) {
        const boundary = sseEventBoundary(sniffed, eventStart, sniffedLength);
        if (!boundary && !(openAi && done && sseTerminal(sniffed.subarray(eventStart, sniffedLength)))) break;
        const event = classifySseEvent(sniffed.subarray(eventStart, boundary?.start ?? sniffedLength), openAi);
        eventStart = boundary?.end ?? sniffedLength;
        if (event.kind === "empty") continue;
        // A native HTTP-200 error event is still SSE, even when it is the
        // first event. Retain the sniff/deadline but never invent an HTTP 502.
        if (errorStatus !== null || event.kind === "error") {
          const upstream = event.upstream;
          const status = errorStatus ?? (typeof upstream.code === "number" && Number.isInteger(upstream.code) && upstream.code >= 400 && upstream.code <= 599 ? upstream.code : 502);
          // Preserve the pre-output rejection's zero charge independently of
          // native HTTP-200 SSE delivery, including later client cancellation.
          if (boundary || errorStatus !== null) operation.acceptRejection(status);
          if (errorStatus !== null || !native) return mappedUpstreamError(response, upstream, status, native, openAi);
        }
        transferred = true;
        return replayResponse(response, reader, chunks, done);
      }
      if (done || sniffedLength === FIRST_SSE_EVENT_LIMIT) {
        if (done && errorStatus === null && openAi) throw new HttpError(502, "upstream_error", "Upstream stream ended before its first event.");
        if (errorStatus === null) { transferred = true; return replayResponse(response, reader, chunks, done); }
        return mappedUpstreamError(response, {}, errorStatus, native, openAi);
      }
    }
  } finally {
    if (!transferred) { void reader.cancel(operation.signal.reason).catch(() => undefined); reader.releaseLock(); }
  }
}

// The published body carries its predecessor's physical retirement independently
// of cancellation's data-error policy. Weak keys do not extend response lifetime.
const replayRetirements = new WeakMap<ReadableStream<Uint8Array>, Promise<void>>();
function replayInputOwner(reader: ReadableStreamDefaultReader<Uint8Array>, predecessor?: Promise<void>) {
  const failures: unknown[] = [];
  const source = predecessor?.then(() => undefined, error => { failures.push(error); });
  const input = inputRetirement({
    cancel(reason) {
      try { return reader.cancel(reason); }
      catch (error) { failures.push(error); throw error; }
    },
    releaseLock() { try { reader.releaseLock(); } catch (error) { failures.push(error); } },
  }, source);
  let started = false, resolve!: () => void, reject!: (error: unknown) => void;
  const retired = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  void retired.catch(() => undefined);
  return {
    read: input.read,
    retired,
    retire(kind: "eof" | "cancel", reason?: unknown) {
      if (started) return retired;
      started = true;
      // Publish first: a native cancel can synchronously re-enter this owner.
      void input.retire(kind, reason).then(() => {
        if (failures.length === 1) reject(failures[0]);
        else if (failures.length) reject(new AggregateError(failures, "replay retirement failed"));
        else resolve();
      }, error => { failures.push(error); reject(failures.length === 1 ? error : new AggregateError(failures, "replay retirement failed")); });
      return retired;
    },
  };
}
function replayResponse(response: Response, reader: ReadableStreamDefaultReader<Uint8Array>, chunks: Uint8Array[], readerDone: boolean): Response {
  const owner = replayInputOwner(reader, response.body ? replayRetirements.get(response.body) : undefined);
  let chunkIndex = 0, canceled = false;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (canceled) return;
      const end = async (failed: boolean, primary?: unknown) => {
        const failures: unknown[] = failed ? [primary] : [];
        try { await owner.retire("eof"); } catch (error) { failures.push(error); }
        if (canceled) return;
        if (failures.length) controller.error(failures.length === 1 ? failures[0] : new AggregateError(failures, "replay read and retirement failed"));
        else controller.close();
      };
      let next: ReadableStreamReadResult<Uint8Array>;
      try {
        if (chunkIndex < chunks.length) { controller.enqueue(chunks[chunkIndex++]); return; }
        if (readerDone) { await end(false); return; }
        next = await owner.read(() => reader.read());
      } catch (error) { if (!canceled) await end(true, error); return; }
      if (canceled) return;
      if (next.done) await end(false);
      else { try { controller.enqueue(next.value); } catch (error) { await end(true, error); } }
    },
    cancel(reason) { canceled = true; return owner.retire("cancel", reason); },
  }, { highWaterMark: 0 });
  const replay = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  replayRetirements.set(replay.body!, owner.retired);
  return replay;
}

export interface SseBoundaryCursor { offset: number; lineStart: number; eof?: boolean }
export function sseEventBoundary(bytes: Uint8Array, start: number, length: number, cursor?: SseBoundaryCursor): { start: number; end: number } | null {
  let lineStart = cursor?.lineStart ?? start;
  for (let index = cursor?.offset ?? start; index < length; index += 1) {
    if (bytes[index] !== 10 && bytes[index] !== 13) continue;
    if (cursor && bytes[index] === 13 && index + 1 === length && !cursor.eof) {
      cursor.offset = index; cursor.lineStart = lineStart; return null;
    }
    const next = bytes[index] === 13 && index + 1 < length && bytes[index + 1] === 10 ? index + 2 : index + 1;
    if (index === lineStart) return { start: lineStart, end: next };
    lineStart = next;
    index = next - 1;
  }
  if (cursor) { cursor.offset = length; cursor.lineStart = lineStart; }
  return null;
}

function sseEventFields(bytes: Uint8Array, fatal = false) {
  let eventType = "";
  const dataLines: string[] = [];
  for (const line of new TextDecoder("utf-8", { fatal }).decode(bytes).split(/\r\n|\r|\n/)) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") eventType = value;
    else if (field === "data") dataLines.push(value);
  }
  return { eventType, dataLines };
}

function classifySseEvent(bytes: Uint8Array, reportEmptyError = false): { kind: "empty" } | { kind: "healthy" | "error"; upstream: ReturnType<typeof upstreamError> } {
  const { eventType, dataLines } = sseEventFields(bytes);
  const data = dataLines.join("\n");
  if (dataLines.length === 0 && !(reportEmptyError && eventType === "error")) return { kind: "empty" };
  const upstream = upstreamError(data);
  return eventType === "error" || hasTopLevelError(data) ? { kind: "error", upstream } : { kind: "healthy", upstream };
}

function hasTopLevelError(data: string): boolean {
  try {
    const value: unknown = JSON.parse(data);
    return !!value && typeof value === "object" && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, "error");
  } catch { return false; }
}

function usableUpstreamCode(code: NativeErrorDetails["code"]): boolean {
  return typeof code === "string" ? !!code.trim() : typeof code === "number" && Number.isFinite(code);
}

function fallbackUpstreamCode(status: number): string {
  return status === 429 ? "rate_limit_exceeded" : status === 504 ? "upstream_timeout" : "upstream_error";
}

function mappedUpstreamError(response: Response, upstream: NativeErrorDetails, status: number, native?: NativeErrorContext, openAi = false, nativeBody?: { error: Record<string, unknown> }): Response {
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  headers.set("content-type", "application/json; charset=utf-8");
  const message = openAi ? cleanUpstreamMessage(upstream.message) || (status === 429 ? "Upstream rate limit exceeded. Wait before trying again; follow Retry-After when provided." : `Upstream request failed (HTTP ${status}).`) : upstream.message ?? (response.ok ? "upstream request failed" : response.statusText || "upstream request failed");
  if (openAi && !usableUpstreamCode(upstream.code)) upstream.code = fallbackUpstreamCode(status);
  const body = nativeBody ? { ...nativeBody, error: { ...nativeBody.error, code: upstream.code } } : native ? nativeErrorEnvelope(native, status, {
    ...upstream, message, requestId: upstream.requestId === undefined ? headers.get("request-id") ?? native.requestId : upstream.requestId,
  }) : { error: { message, type: upstream.type ?? "upstream_error", code: upstream.code ?? status } };
  return Response.json(body, { status, statusText: status === response.status ? response.statusText : "", headers });
}

function cleanUpstreamMessage(message?: string): string | undefined {
  return message?.replace(/\b(?:sk-[\w-]+|Bearer\s+[\w.+/~=-]+)/gi, "[redacted]").replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim().slice(0, 1024);
}

function nativeJsonError(body: string, native: NativeErrorContext): boolean {
  try {
    const value = JSON.parse(body), error = value?.error;
    if (!error || typeof error.message !== "string" || typeof error.type !== "string") return false;
    return native.format === "anthropic" ? value.type === "error" && (typeof value.request_id === "string" || value.request_id === null) : Object.hasOwn(error, "param") && Object.hasOwn(error, "code");
  } catch { return false; }
}

function upstreamErrorObject(value: Record<string, unknown>): Record<string, unknown> {
  const response = value.response && typeof value.response === "object" && !Array.isArray(value.response) ? value.response as Record<string, unknown> : undefined;
  const error = value.error ?? response?.error;
  return error && typeof error === "object" && !Array.isArray(error) ? error as Record<string, unknown> : value;
}

function upstreamError(body: string): NativeErrorDetails {
  let value: unknown;
  try {
    const eventData = firstSseData(body);
    value = JSON.parse(eventData || body);
  } catch { return {}; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const error = upstreamErrorObject(value as Record<string, unknown>);
  return {
    message: typeof error.message === "string" ? error.message : undefined,
    type: typeof error.type === "string" ? error.type : undefined,
    code: typeof error.code === "string" || typeof error.code === "number" || error.code === null ? error.code : undefined,
    param: error.param,
    requestId: "request_id" in value && (typeof value.request_id === "string" || value.request_id === null) ? value.request_id : undefined,
  };
}

function firstSseData(body: string): string | null {
  const dataLines: string[] = [];
  for (const line of body.split(/\r\n|\r|\n/)) {
    if (!line) {
      if (dataLines.some((value) => value !== "")) break;
      dataLines.length = 0;
      continue;
    }
    if (line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    if (field !== "data") continue;
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    dataLines.push(value);
  }
  return dataLines.length > 0 ? dataLines.join("\n") : null;
}

function errorBodyProjection() {
  const root: Record<string, unknown> = {}, frames: { value?: Record<string, unknown>; key?: string }[] = [];
  let scalar = "", capture: "key" | "string" | "number" | undefined, complete = false;
  const current = () => frames[frames.length - 1];
  const selected = () => current()?.value && (["message", "type", "code", "param", "request_id", "status", "error"].includes(current().key ?? "") || current().value === root && current().key === "response");
  const assign = (value: unknown) => { if (selected()) current().value![current().key!] = value; };
  const parser = createJsonTokenizer(token => {
    switch (token.name) {
      case "startObject":
      case "startArray": {
        if (frames.length >= 64) throw new Error("Error details exceed the inspection depth.");
        const parent = current(), key = parent?.key;
        const value = token.name !== "startObject" ? undefined : !frames.length ? root : parent.value && (key === "error" || parent.value === root && key === "response") ? {} : undefined;
        assign(token.name === "startArray" ? [] : value);
        frames.push({ value }); break;
      }
      case "endObject":
      case "endArray": frames.pop(); complete = frames.length === 0; break;
      case "startKey": scalar = ""; capture = current()?.value ? "key" : undefined; break;
      case "endKey": if (capture === "key") current().key = scalar; capture = undefined; break;
      case "startString": scalar = ""; capture = selected() ? "string" : undefined; break;
      case "startNumber": scalar = ""; capture = selected() ? "number" : undefined; break;
      case "stringChunk":
      case "numberChunk": if (capture) scalar += token.value.slice(0, Math.max(0, (capture === "key" || capture === "number" ? 64 : 8192) - scalar.length)); break;
      case "endString": if (capture === "string") assign(scalar); capture = undefined; break;
      case "endNumber": if (capture === "number") assign(Number(scalar)); capture = undefined; break;
      case "nullValue":
      case "trueValue":
      case "falseValue": assign(token.value); break;
    }
  });
  return { push: parser.push, complete: () => complete, end() { parser.end(); return JSON.stringify(root); } };
}

async function readLimited(response: Response, limit: number, operation: HttpOperation, openAi = false): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = "";
  let projection: ReturnType<typeof errorBodyProjection> | undefined;
  try {
    while (true) {
      const { done, value } = await operation.wait(reader.read());
      if (done) break;
      size += value.byteLength;
      if (!openAi && size > limit) return "";
      if (size > limit && !projection) {
        projection = errorBodyProjection();
        for (let offset = 0; offset < text.length; offset += 4096) projection.push(text.slice(offset, offset + 4096));
        text = "";
      }
      for (let offset = 0; offset < value.length; offset += 4096) {
        const part = decoder.decode(value.subarray(offset, offset + 4096), { stream: true });
        projection?.push(part);
        if (size <= limit) text += part;
      }
      if (projection?.complete()) return projection.end();
    }
    const final = decoder.decode();
    projection?.push(final);
    const projected = projection?.end();
    return size > limit ? projected ?? "" : text + final;
  } finally { void reader.cancel(operation.signal.reason).catch(() => undefined); reader.releaseLock(); }
}
