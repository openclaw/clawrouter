import { mediaObject } from "./media-wire.ts";
import { createJsonTokenizer } from "./json-tokens.ts";
import { inputRetirement } from "./input-retirement.ts";

export const miniMaxRegularMusicModels = ["music-3.0", "music-3.0-free", "music-2.6", "music-2.6-free"] as const;
export const miniMaxMusicModels = [...miniMaxRegularMusicModels, "music-cover", "music-cover-free"] as const;
// Regional documentation observations, not account entitlement, prices or routing authority.
export const miniMaxMusicAvailability = {
  checkedAt: "2026-11-05",
  global: {
    source: "https://platform.minimax.io/docs/guides/music-generation",
    paid: "existing_paying_users_only", newPaidUsersDeniedSince: "2026-08-20",
    free: "discontinuation_announced_date_unspecified",
  },
  cn: {
    source: "https://platform.minimax.cn/docs/guides/music-generation",
    paid: "existing_paying_users_only", newPaidUsersDeniedSince: "2026-08-20",
    free: "stopped",
  },
} as const;
const origins = { global: "https://api.minimax.io", cn: "https://api.minimaxi.com" } as const;
const maxAudio = 8 * 1024 * 1024, maxEnvelope = maxAudio * 5 + 64 * 1024, maxId3HeaderBytes = 64 * 1024, encoder = new TextEncoder();
function id3v2Length(bytes: Uint8Array, available = bytes.length): number {
  if (available < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33
    || bytes[3] === 0xff || bytes[4] === 0xff || (bytes[5] & 0x0f) !== 0
    || (bytes[6] & 0x80) !== 0 || (bytes[7] & 0x80) !== 0 || (bytes[8] & 0x80) !== 0 || (bytes[9] & 0x80) !== 0) return -1;
  const tagSize = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9];
  const footer = (bytes[5] & 0x10) !== 0 ? 10 : 0;
  const total = 10 + tagSize + footer;
  return total <= maxId3HeaderBytes ? total : -1;
}
function xingInfoFrameLength(bytes: Uint8Array, offset: number, available = bytes.length): number {
  if (available - offset < 40) return 0;
  if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xfe) !== 0xfa || (bytes[offset + 2] & 0xfc) !== 0xd0) return 0;
  const padding = (bytes[offset + 2] >> 1) & 1;
  const channelMode = (bytes[offset + 3] >> 6) & 3;
  const tagAt = offset + (channelMode === 3 ? 21 : 36);
  const isXing = bytes[tagAt] === 0x58 && bytes[tagAt + 1] === 0x69 && bytes[tagAt + 2] === 0x6e && bytes[tagAt + 3] === 0x67;
  const isInfo = bytes[tagAt] === 0x49 && bytes[tagAt + 1] === 0x6e && bytes[tagAt + 2] === 0x66 && bytes[tagAt + 3] === 0x6f;
  return isXing || isInfo ? 835 + padding : 0;
}
function mp3AudioPayloadStart(bytes: Uint8Array, available = bytes.length): { id3Len: number; payloadStart: number } {
  const id3Len = id3v2Length(bytes, available);
  if (id3Len <= 0 || id3Len >= available) return { id3Len: -1, payloadStart: -1 };
  const xingLen = xingInfoFrameLength(bytes, id3Len, available);
  const payloadStart = xingLen > 0 && id3Len + xingLen < available ? id3Len + xingLen : id3Len;
  return { id3Len, payloadStart };
}
function mp3AudioPayloadStartHex(hexText: string): { id3Len: number; payloadStart: number } {
  if (hexText.length < 20) return { id3Len: -1, payloadStart: -1 };
  const header = new Uint8Array(10);
  for (let i = 0; i < 10; i++) header[i] = Number.parseInt(hexText.slice(i * 2, i * 2 + 2), 16);
  const id3Len = id3v2Length(header, 10);
  if (id3Len <= 0 || id3Len * 2 >= hexText.length) return { id3Len: -1, payloadStart: -1 };
  if ((id3Len + 40) * 2 <= hexText.length) {
    const probe = new Uint8Array(40);
    for (let i = 0; i < 40; i++) probe[i] = Number.parseInt(hexText.slice((id3Len + i) * 2, (id3Len + i) * 2 + 2), 16);
    const xingLen = xingInfoFrameLength(probe, 0, 40);
    if (xingLen > 0 && (id3Len + xingLen) * 2 < hexText.length) return { id3Len, payloadStart: id3Len + xingLen };
  }
  return { id3Len, payloadStart: id3Len };
}
type Json = Record<string, unknown>;
export interface MiniMaxMusicRequest { origin: string; path: "/v1/music_generation"; body: Json; model: string; headers: Headers }
export interface MiniMaxMusicObservation {
  audio: Uint8Array; frames: Json[]; model: string; mimeType: "audio/mpeg";
  durationMillis: number | null; upstreamCostMicros: null;
}
export function prepareMiniMaxMusic(region: keyof typeof origins, value: unknown): MiniMaxMusicRequest {
  if (region !== "global" && region !== "cn") fail("region");
  const body = object(value); keys(body, ["model", "prompt", "lyrics", "lyrics_optimizer", "is_instrumental", "stream", "output_format", "audio_setting", "audio_url", "audio_base64"]);
  if (typeof body.model !== "string" || !(miniMaxMusicModels as readonly string[]).includes(body.model)
    || body.stream !== true && body.stream !== false || body.output_format !== "hex") fail("request");
  if (body.stream === false && (region !== "global" || !(miniMaxRegularMusicModels as readonly string[]).includes(body.model)
    || Object.hasOwn(body, "audio_url") || Object.hasOwn(body, "audio_base64"))) fail("unary_request");
  const settings = object(body.audio_setting); keys(settings, ["sample_rate", "bitrate", "format"]);
  if (settings.sample_rate !== 44100 || settings.bitrate !== 256000 || settings.format !== "mp3") fail("audio_settings");
  const cover = body.model.startsWith("music-cover");
  const prompt = text(body.prompt, cover ? 300 : 2000);
  if (!prompt.trim() || cover && prompt.length < 10) fail("prompt");
  if (cover) {
    if (body.lyrics_optimizer !== undefined || body.is_instrumental !== undefined
      || (body.audio_url !== undefined) === (body.audio_base64 !== undefined)) fail("cover_reference");
    if (body.lyrics !== undefined && text(body.lyrics, 1000).length < 10) fail("lyrics");
    if (body.audio_url !== undefined) {
      const source = text(body.audio_url, 8192); let url: URL;
      try { url = new URL(source); } catch { fail("audio_url"); }
      if (url.protocol !== "https:" || url.username || url.password || url.hash) fail("audio_url");
    } else {
      inspectMiniMaxCoverBase64(body.audio_base64);
    }
  } else {
    if (body.audio_url !== undefined || body.audio_base64 !== undefined) fail("unexpected_reference");
    if (body.is_instrumental !== undefined && body.is_instrumental !== true
      || body.lyrics_optimizer !== undefined && body.lyrics_optimizer !== true) fail("options");
    if (body.is_instrumental === true) {
      if (body.lyrics !== undefined || body.lyrics_optimizer !== undefined) fail("instrumental_lyrics");
    } else if (body.lyrics !== undefined) {
      if (!text(body.lyrics, 3500).trim() || body.lyrics_optimizer !== undefined) fail("lyrics");
    } else if (body.lyrics_optimizer !== true) fail("lyrics");
  }
  return { origin: origins[region], path: "/v1/music_generation", body, model: body.model,
    headers: new Headers({ "content-type": "application/json", accept: body.stream === false ? "application/json" : "text/event-stream, application/json" }) };
}

// Inspect the original string with scalar state; never decode, normalize or retain it.
export function inspectMiniMaxCoverBase64(value: unknown): Readonly<{ decodedBytes: number }> {
  const audio = text(value, Math.ceil(maxAudio / 3) * 4);
  if (!audio || audio.length % 4) fail("audio_base64");
  const padding = audio.endsWith("==") ? 2 : audio.endsWith("=") ? 1 : 0;
  const end = audio.length - padding, decodedBytes = audio.length / 4 * 3 - padding;
  if (decodedBytes < 1 || decodedBytes > maxAudio) fail("audio_base64");
  let last = 0;
  for (let index = 0; index < end; index++) {
    const code = audio.charCodeAt(index);
    if (code >= 65 && code <= 90) last = code - 65;
    else if (code >= 97 && code <= 122) last = code - 71;
    else if (code >= 48 && code <= 57) last = code + 4;
    else if (code === 43) last = 62;
    else if (code === 47) last = 63;
    else fail("audio_base64");
  }
  // Canonical padding requires unused low bits in the final sextet to be zero.
  if (padding === 2 && (last & 15) !== 0 || padding === 1 && (last & 3) !== 0) fail("audio_base64");
  return Object.freeze({ decodedBytes });
}

export function observeMiniMaxMusic(values: unknown[], request: MiniMaxMusicRequest, complete: boolean): MiniMaxMusicObservation {
  if (!complete || values.length < 1 || values.length > 2048 || encoder.encode(JSON.stringify(values)).length > maxEnvelope) fail("frames");
  if (request.body.stream === false && values.length !== 1) fail("unary_frames");
  let audioHex = "", terminal = false, durationMillis: number | null = null;
  const frames: Json[] = [];
  for (const value of values) {
    const frame = object(value);
    if (terminal || !mediaObject(frame.base_resp) || frame.base_resp.status_code !== 0 || frame.error !== undefined
      || frame.model !== undefined && frame.model !== request.model || frame.task_id !== undefined || frame.audio_url !== undefined) fail("frame");
    const data = object(frame.data);
    if (data.audio_url !== undefined || data.status !== 1 && data.status !== 2 && data.status !== "1" && data.status !== "2") fail("status");
    const chunk = data.audio === undefined || data.audio === "" ? "" : hex(data.audio);
    if (String(data.status) === "2") {
      terminal = true;
      // The frozen consumer suppresses terminal aggregate audio after deltas.
      // Verify the prefix (or ID3v2 header expansion over identical MP3 payload)
      // before accepting a terminal full-file replacement.
      const deltaBytes = audioHex.length / 2;
      if (chunk) {
        if (audioHex && !chunk.startsWith(audioHex)) {
          const deltaMeta = mp3AudioPayloadStartHex(audioHex), termMeta = mp3AudioPayloadStartHex(chunk);
          if (!(deltaMeta.id3Len > 0 && termMeta.id3Len >= deltaMeta.id3Len && termMeta.payloadStart >= deltaMeta.payloadStart
            && chunk.slice(termMeta.payloadStart * 2).startsWith(audioHex.slice(deltaMeta.payloadStart * 2))))
            fail("terminal_audio_mismatch");
        }
        audioHex = chunk;
      }
      const totalBytes = audioHex.length / 2;
      const extra = frame.extra_info === undefined ? undefined : object(frame.extra_info);
      if (extra) {
        if (extra.audio_size !== undefined && extra.audio_size !== totalBytes) fail("metadata");
        if (extra.music_size !== undefined && extra.music_size !== totalBytes
          && !(extra.audio_size === totalBytes && deltaBytes > 0 && extra.music_size === deltaBytes)
          || extra.music_sample_rate !== undefined && extra.music_sample_rate !== 44100
          || extra.bitrate !== undefined && extra.bitrate !== 256000) fail("metadata");
        if (extra.music_duration !== undefined) {
          if (typeof extra.music_duration !== "number" || !Number.isFinite(extra.music_duration) || extra.music_duration < 0) fail("duration");
          durationMillis = extra.music_duration;
        }
      }
    } else {
      if (audioHex.length + chunk.length > maxAudio * 2) fail("audio_size");
      audioHex += chunk;
    }
    frames.push(frame);
  }
  if (!terminal || !audioHex) fail("incomplete_audio");
  const audio = new Uint8Array(audioHex.length / 2);
  for (let index = 0; index < audio.length; index++) audio[index] = Number.parseInt(audioHex.slice(index * 2, index * 2 + 2), 16);
  return { audio, frames, model: request.model, mimeType: "audio/mpeg", durationMillis, upstreamCostMicros: null };
}
export async function readMiniMaxMusic(response: Response, request: MiniMaxMusicRequest, signal: AbortSignal): Promise<MiniMaxMusicObservation> {
  const mime = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase(), length = response.headers.get("content-length");
  if (response.status !== 200 || response.redirected || !response.body || response.headers.has("content-range")
    || mime !== "application/json" && mime !== "text/event-stream"
    || request.body.stream === false && mime !== "application/json"
    || length !== null && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)) || Number(length) > maxEnvelope)) {
    void response.body?.cancel().catch(() => undefined); fail("http");
  }
  const reader = response.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", abort, { once: true }); let size = 0, body = "";
  try {
    signal.throwIfAborted();
    for (;;) {
      const chunk = await reader.read(); signal.throwIfAborted(); if (chunk.done) break;
      size += chunk.value.byteLength; if (size > maxEnvelope) fail("size"); body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
    if (!response.headers.has("content-encoding") && length !== null && Number(length) !== size) fail("truncated");
    return observeMiniMaxMusic(mime === "application/json" ? [JSON.parse(body)] : events(body), request, true);
  } catch { void reader.cancel().catch(() => undefined); fail("response"); }
  finally { signal.removeEventListener("abort", abort); reader.releaseLock(); }
}
function events(body: string): unknown[] {
  const frames: unknown[] = []; let data: string[] = [], done = false;
  const flush = () => {
    if (!data.length) return;
    const payload = data.join("\n"); data = [];
    if (done) fail("after_done");
    if (payload === "[DONE]") { done = true; return; }
    if (frames.length >= 2048) fail("frame_limit");
    frames.push(JSON.parse(payload));
  };
  for (const line of body.split(/\r\n|\n|\r/)) {
    if (!line) { flush(); continue; }
    if (line.startsWith(":")) continue;
    const colon = line.indexOf(":"); const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "data") data.push(value);
    else if (!["event", "id", "retry"].includes(field)) fail("sse_field");
  }
  if (data.length) fail("incomplete_event");
  return frames;
}
function hex(value: unknown): string {
  const result = text(value, maxAudio * 2 + 2).trim();
  if (!result || result.length > maxAudio * 2 || result.length % 2 || !/^[0-9a-f]+$/i.test(result)) fail("hex");
  return result.toLowerCase();
}
function text(value: unknown, limit: number): string {
  if (typeof value !== "string" || value.length > limit) fail("text");
  for (const character of value) { const code = character.codePointAt(0)!; if (code >= 0xd800 && code <= 0xdfff) fail("text"); }
  return value;
}
function object(value: unknown): Json { if (!mediaObject(value)) fail("object"); return value; }
function keys(value: Json, allowed: string[]): void { if (Object.keys(value).some(key => !allowed.includes(key))) fail("fields"); }
function fail(reason: string): never { throw new Error(`invalid_minimax_music_${reason}`); }

export interface MiniMaxMusicStreamObservation {
  audio: Uint8Array<ArrayBuffer>;
  terminal: Json;
  model: string;
  mimeType: "audio/mpeg";
  durationMillis: number | null;
  upstreamCostMicros: null;
}
const streamWindow = 64 * 1024, streamReadLimit = 262144, metadataLimit = 64 * 1024;

// Additive bounded mode; the existing complete-frame reader above is unchanged.
// Owns one 8 MiB accumulator, never the request, full wire, frame array or hex.
// Caller owns the returned view/backing and capacity through delivery/cancel.
export async function readMiniMaxMusicStream(response: Response, model: string, signal: AbortSignal): Promise<MiniMaxMusicStreamObservation> {
  // Own the original body before validation. The public operation can fail
  // promptly, while this promise joins its first cancellation and pending read.
  if (!response.body || response.bodyUsed || response.body.locked) fail("stream_http");
  let byob: ReadableStreamBYOBReader | undefined, regular: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try { byob = response.body.getReader({ mode: "byob" }); }
  catch { regular = response.body.getReader(); }
  const reader = byob ?? regular!, input = inputRetirement(reader);
  const mime = response.headers.get("content-type"), encoding = response.headers.get("content-encoding"), length = response.headers.get("content-length");
  if (!(miniMaxRegularMusicModels as readonly string[]).includes(model) || response.status !== 200 || response.redirected || !response.body
    || response.headers.has("content-range") || !mime || !/^text\/event-stream(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(mime.trim())
    || encoding !== null && encoding.trim().toLowerCase() !== "identity"
    || length !== null && (!/^(0|[1-9][0-9]*)$/.test(length) || Number(length) > maxEnvelope)) {
    await input.retire("cancel"); fail("stream_http");
  }
  let eof = false;
  const cancel = () => { void input.retire("cancel", signal.reason); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const state = new BoundedMusicStream(model), framing = musicSse(state), decoder = new TextDecoder("utf-8", { fatal: true });
    let window = new Uint8Array(streamWindow), size = 0, reads = 0;
    for (;;) {
      if (++reads > streamReadLimit) fail("stream_reads");
      // Never lend audio backing to BYOB. Only the returned view owns a read window.
      const part = await input.read(() => byob ? byob.read(window) : regular!.read());
      signal.throwIfAborted();
      if (part.done) { if (part.value?.byteLength) fail("stream_eof"); eof = true; break; }
      const bytes = part.value;
      if (!(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer)
        || bytes.byteLength > streamWindow || bytes.buffer.byteLength > streamWindow) fail("stream_window");
      size += bytes.byteLength; if (size > maxEnvelope) fail("stream_size");
      framing.push(decoder.decode(bytes, { stream: true }));
      if (byob) window = new Uint8Array(bytes.buffer);
    }
    framing.push(decoder.decode()); framing.end();
    if (length !== null && Number(length) !== size) fail("stream_length");
    return state.result();
  } catch { await input.retire(eof ? "eof" : "cancel", signal.reason); return fail("stream_response"); }
  finally { signal.removeEventListener("abort", cancel); await input.retire(eof ? "eof" : "cancel", signal.reason); }
}

class BoundedMusicStream {
  private readonly audio = new Uint8Array(maxAudio);
  private readonly termHeader = new Uint8Array(10);
  private readonly termProbe = new Uint8Array(40);
  private size = 0;
  private previous = 0;
  private deltaSize = 0;
  private deltaId3Len = -1;
  private deltaPayloadStart = -1;
  private termId3Len = -1;
  private termPayloadStart = -1;
  private id3Shift = 0;
  private id3Match = false;
  private count = 0;
  private nibble = -1;
  private prefix = true;
  private compactedMode: "none" | "prefix" | "id3" = "none";
  private trailing = false;
  private hexUnits = 0;
  private terminal: Json | null = null;
  private duration: number | null = null;
  private frames = 0;
  private readonly model: string;
  constructor(model: string) { this.model = model; }
  begin(): void {
    if (this.terminal || ++this.frames > 2048) fail("stream_frame");
    this.previous = this.size; this.deltaSize = this.size;
    const detected = this.previous >= 10 ? mp3AudioPayloadStart(this.audio, this.previous) : { id3Len: -1, payloadStart: -1 };
    this.deltaId3Len = detected.id3Len;
    this.deltaPayloadStart = detected.payloadStart;
    this.termId3Len = -1; this.termPayloadStart = -1; this.id3Shift = 0; this.id3Match = this.deltaId3Len > 0;
    this.count = 0; this.nibble = -1; this.prefix = true; this.compactedMode = "none"; this.trailing = false; this.hexUnits = 0;
  }
  hex(text: string): void {
    this.hexUnits += text.length;
    for (const character of text) {
      if (!character.trim()) {
        if (this.nibble >= 0) fail("stream_hex");
        if (this.count) this.trailing = true;
        continue;
      }
      const code = character.charCodeAt(0), value = code >= 48 && code <= 57 ? code - 48
        : code >= 65 && code <= 70 ? code - 55 : code >= 97 && code <= 102 ? code - 87 : -1;
      if (value < 0 || this.trailing) fail("stream_hex");
      if (this.nibble < 0) { this.nibble = value; continue; }
      const byte = this.nibble * 16 + value; this.nibble = -1;
      const c = this.count;
      if (c >= maxAudio) fail("stream_audio_limit");
      if (this.compactedMode === "none") {
        if (c < this.previous && this.audio[c] !== byte) this.prefix = false;
        if (this.id3Match) {
          if (c < 10) {
            this.termHeader[c] = byte;
            if (c === 9) {
              this.termId3Len = id3v2Length(this.termHeader, 10);
              if (this.termId3Len >= this.deltaId3Len) {
                this.termPayloadStart = this.termId3Len;
                this.id3Shift = this.termId3Len - this.deltaId3Len;
                if (this.previous + this.id3Shift > maxAudio) this.id3Match = false;
              } else {
                this.id3Match = false;
              }
            }
          } else if (this.termId3Len > 0 && c >= this.termId3Len && c < this.termId3Len + 40) {
            const probeIndex = c - this.termId3Len;
            this.termProbe[probeIndex] = byte;
            if (probeIndex === 39) {
              const xingLen = xingInfoFrameLength(this.termProbe, 0, 40);
              if (xingLen > 0 && this.deltaPayloadStart > this.deltaId3Len) {
                this.termPayloadStart = this.termId3Len + xingLen;
                this.id3Shift = this.termPayloadStart - this.deltaPayloadStart;
                if (this.id3Shift < 0 || this.previous + this.id3Shift > maxAudio) this.id3Match = false;
              } else {
                this.termPayloadStart = this.termId3Len;
                this.id3Shift = this.termId3Len - this.deltaId3Len;
                if (this.id3Shift < 0 || this.previous + this.id3Shift > maxAudio) this.id3Match = false;
                // Re-verify the 40 probed bytes if they are raw payload rather than a Xing/Info frame.
                for (let i = 0; i < 40 && this.id3Match; i++) {
                  const deltaIndex = this.termId3Len + i - this.id3Shift;
                  if (deltaIndex < this.previous && this.audio[deltaIndex] !== this.termProbe[i]) this.id3Match = false;
                }
              }
            }
          } else if (this.termPayloadStart > 0 && c >= this.termPayloadStart) {
            const deltaIndex = c - this.id3Shift;
            if (deltaIndex < this.previous && this.audio[deltaIndex] !== byte) this.id3Match = false;
          }
        }
        if (this.previous + c >= maxAudio) {
          // A delta no longer fits. Only a matching aggregate (exact prefix or
          // finalized MP3 ID3v2/Xing header over identical audio frames) can succeed.
          if (this.prefix) {
            this.compactedMode = "prefix";
            if (c > this.previous) this.audio.copyWithin(this.previous, this.previous * 2, this.previous + c);
          } else if (this.id3Match && this.termPayloadStart > 0 && c >= this.termPayloadStart) {
            this.compactedMode = "id3";
            const shift = this.id3Shift;
            if (c - shift >= this.previous) {
              this.audio.copyWithin(0, this.previous, this.previous + c);
              this.previous = 0;
            } else {
              const saved = this.audio.slice(this.previous, this.previous + shift);
              this.audio.copyWithin(c, c - shift, this.previous);
              this.audio.copyWithin(shift, this.previous + shift, this.previous + c);
              this.audio.set(saved, 0);
              this.previous += shift;
            }
          } else {
            fail("stream_audio_limit");
          }
        }
        if (this.compactedMode === "none") this.audio[this.previous + c] = byte;
        else if (this.compactedMode === "prefix") { if (c >= this.previous) this.audio[c] = byte; }
        else { if (c < this.previous && this.audio[c] !== byte) this.id3Match = false; this.audio[c] = byte; }
      } else if (this.compactedMode === "prefix") {
        if (c < this.previous && this.audio[c] !== byte) this.prefix = false;
        if (c >= this.previous) this.audio[c] = byte;
      } else {
        if (c < this.previous && this.audio[c] !== byte) this.id3Match = false;
        this.audio[c] = byte;
      }
      this.count++;
    }
  }
  endHex(): void { if (this.nibble >= 0 || this.hexUnits && !this.count) fail("stream_hex"); }
  accept(frame: Json): void {
    if (!mediaObject(frame.base_resp) || frame.base_resp.status_code !== 0 || Object.hasOwn(frame, "error")
      || Object.hasOwn(frame, "model") && frame.model !== this.model) fail("stream_frame");
    const data = object(frame.data);
    if (data.status !== 1 && data.status !== 2 && data.status !== "1" && data.status !== "2") fail("stream_status");
    if (String(data.status) === "1") {
      if (this.compactedMode !== "none") fail("stream_audio_limit");
      this.size = this.previous + this.count; return;
    }
    if (this.count) {
      // Handle short terminal frames (< termId3Len + 40 bytes) where probe did not finish.
      if (this.id3Match && this.termId3Len > 0 && this.count > this.termId3Len && this.count < this.termId3Len + 40) {
        const probeLen = this.count - this.termId3Len;
        this.termPayloadStart = this.termId3Len;
        this.id3Shift = this.termId3Len - this.deltaId3Len;
        for (let i = 0; i < probeLen && this.id3Match; i++) {
          const deltaIndex = this.termId3Len + i - this.id3Shift;
          if (deltaIndex < this.previous && this.audio[deltaIndex] !== this.termProbe[i]) this.id3Match = false;
        }
      }
      const prefixOk = this.prefix && this.count >= this.deltaSize;
      const id3Ok = this.id3Match && this.termId3Len >= this.deltaId3Len && this.termPayloadStart > 0 && this.count >= this.deltaSize + this.id3Shift;
      if (!prefixOk && !id3Ok) fail("stream_terminal_audio");
      if (this.compactedMode === "none") {
        if (prefixOk) this.audio.copyWithin(this.previous, this.previous * 2, this.previous + this.count);
        else this.audio.copyWithin(0, this.previous, this.previous + this.count);
      }
      this.size = this.count;
    }
    if (!this.size) fail("stream_empty");
    const extra = frame.extra_info === undefined ? undefined : object(frame.extra_info);
    if (extra) {
      const audioSize = extra.audio_size;
      if (audioSize !== undefined && audioSize !== this.size) fail("stream_metadata");
      if (extra.music_size !== undefined && extra.music_size !== this.size
        && !(audioSize === this.size && this.deltaSize > 0 && extra.music_size === this.deltaSize)
        || extra.music_sample_rate !== undefined && extra.music_sample_rate !== 44100
        || extra.bitrate !== undefined && extra.bitrate !== 256000) fail("stream_metadata");
      if (extra.music_duration !== undefined) {
        if (typeof extra.music_duration !== "number" || !Number.isFinite(extra.music_duration) || extra.music_duration < 0) fail("stream_duration");
        this.duration = extra.music_duration;
      }
    }
    this.terminal = frame;
  }
  result(): MiniMaxMusicStreamObservation {
    if (!this.terminal) fail("stream_incomplete");
    return { audio: this.audio.subarray(0, this.size), terminal: this.terminal, model: this.model,
      mimeType: "audio/mpeg", durationMillis: this.duration, upstreamCostMicros: null };
  }
}

// JSON audio strings are consumed as tokenizer chunks, not packed values.
// Every other field has one bounded metadata graph, discarded at each frame.
function musicFrame(state: BoundedMusicStream) {
  type Container = { value: Json | unknown[]; path: string[]; key: string | null; seen: Set<string> };
  const stack: Container[] = [];
  let root: unknown, text = "", kind: "key" | "string" | "number" | "audio" | null = null, units = 0, nodes = 0;
  const charge = (value: string) => { units += value.length; if (units * 2 > metadataLimit) fail("stream_metadata_limit"); };
  const path = (): string[] => {
    const parent = stack.at(-1);
    if (!parent) return [];
    return [...parent.path, Array.isArray(parent.value) ? String(parent.value.length) : parent.key ?? ""];
  };
  const audioPath = () => { const p = path(); return p.length === 2 && p[0] === "data" && p[1] === "audio"; };
  const add = (value: unknown): void => {
    if (++nodes > 512) fail("stream_nodes");
    const parent = stack.at(-1);
    if (!parent) { if (root !== undefined) fail("stream_root"); root = value; }
    else if (Array.isArray(parent.value)) parent.value.push(value);
    else {
      if (parent.key === null) fail("stream_key");
      parent.value[parent.key] = value; parent.key = null;
    }
  };
  state.begin();
  const parser = createJsonTokenizer(token => {
    if (token.name === "startObject" || token.name === "startArray") {
      if (audioPath() || stack.length >= 8) fail("stream_depth");
      const at = path(), value = token.name === "startObject" ? Object.create(null) as Json : [];
      add(value); stack.push({ value, path: at, key: null, seen: new Set() });
    } else if (token.name === "endObject" || token.name === "endArray") stack.pop();
    else if (token.name === "startKey") { kind = "key"; text = ""; }
    else if (token.name === "endKey") {
      const parent = stack.at(-1)!;
      if (parent.seen.has(text) || text.length > 256) fail("stream_duplicate_key");
      parent.seen.add(text); parent.key = text; kind = null;
      if ((parent.path.length === 0 || parent.path.length === 1 && parent.path[0] === "data")
        && ["audio_url", "audio_base64", "file_id", "file", "url", "task_id", "error"].includes(text)) fail("stream_unbound_field");
    } else if (token.name === "startString" || token.name === "startNumber") {
      if (audioPath() && token.name !== "startString") fail("stream_audio_type");
      kind = audioPath() ? "audio" : token.name === "startString" ? "string" : "number"; text = "";
    } else if (token.name === "stringChunk" || token.name === "numberChunk") {
      if (kind === "audio") state.hex(token.value);
      else { charge(token.value); text += token.value; if (kind === "number" && text.length > 64) fail("stream_number"); }
    } else if (token.name === "endString" || token.name === "endNumber") {
      if (kind === "audio") {
        state.endHex(); stack.at(-1)!.key = null; // Omit the native hex from metadata.
      } else {
        const value = kind === "number" ? Number(text) : text;
        if (typeof value === "number" && !Number.isFinite(value)) fail("stream_number"); add(value);
      }
      kind = null; text = "";
    } else if (token.name === "nullValue" || token.name === "trueValue" || token.name === "falseValue") {
      if (audioPath()) fail("stream_audio_type");
      add(token.name === "nullValue" ? null : token.name === "trueValue");
    }
  });
  return { push(text: string) { for (let i = 0; i < text.length; i += 1024) parser.push(text.slice(i, i + 1024)); },
    end() { parser.end(); state.accept(object(root)); } };
}

function musicSse(state: BoundedMusicStream) {
  let prefix = "", field: string | null = null, header = "", space = false, lineBytes = 0, carriage = false;
  let frame: ReturnType<typeof musicFrame> | undefined, data = false, probe = "", done = false, metadata = 0, lines = 0;
  const payload = (part: string) => {
    if (done) fail("stream_after_done");
    if (!frame && probe.startsWith("[")) { if (probe.length + part.length > 6) fail("stream_done"); probe += part; return; }
    if (!frame && probe.length < 6) {
      const take = Math.min(6 - probe.length, part.length); probe += part.slice(0, take); part = part.slice(take);
      if (probe.startsWith("[")) { if (probe.length > 6 || part.length) fail("stream_done"); return; }
      if (probe.length) { frame = musicFrame(state); frame.push(probe); probe = ""; }
    }
    if (frame) frame.push(part);
  };
  const consume = (part: string) => {
    lineBytes += part.length;
    if (field === null) {
      const colon = part.indexOf(":");
      if (colon < 0) { prefix += part; if (prefix.length > 16) fail("stream_field"); return; }
      prefix += part.slice(0, colon); field = prefix; prefix = "";
      if (!["", "data", "event", "id", "retry"].includes(field)) fail("stream_field");
      part = part.slice(colon + 1); space = true;
      if (field === "data") { if (data) payload("\n"); data = true; }
    }
    if (space && part.length) { space = false; if (part[0] === " ") part = part.slice(1); }
    if (field === "data") payload(part);
    else { metadata += part.length * 2; if (metadata > metadataLimit) fail("stream_headers"); if (field === "event") header += part; }
  };
  const newline = () => {
    if (++lines > 4096) fail("stream_lines");
    if (!lineBytes) {
      if (data) {
        if (probe === "[DONE]" && !frame) { state.result(); done = true; }
        else if (frame) frame.end(); else fail("stream_event");
      }
      frame = undefined; data = false; probe = ""; metadata = 0; lines = 0;
    } else {
      if (field === null) { if (prefix !== "data" && !["event", "id", "retry"].includes(prefix)) fail("stream_field"); if (prefix === "data") { if (data) payload("\n"); data = true; } }
      if (field === "event" && header.trim() === "error") fail("stream_event_error");
    }
    prefix = ""; field = null; header = ""; space = false; lineBytes = 0;
  };
  return {
    push(text: string) {
      let start = 0;
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (carriage) { carriage = false; if (c === "\n") { start = i + 1; continue; } }
        if (c !== "\r" && c !== "\n") continue;
        consume(text.slice(start, i)); newline(); carriage = c === "\r"; start = i + 1;
      }
      if (start < text.length) consume(text.slice(start));
    },
    end() { if (lineBytes || data || frame || probe) fail("stream_incomplete_event"); },
  };
}


// Cover-only unary profile. No tokenizer vector, full HEX string, wire text or
// second audio copy. Every metadata occurrence is checked before retention.
export const musicCoverResponseLimits = Object.freeze({ audio: 4 * 1024 * 1024, wire: 8 * 1024 * 1024 + 65536,
  metadata: 65536, depth: 8, values: 512, containers: 128, members: 256, entries: 256,
  units: 32768, key: 256, number: 64, feed: 1024, backing: 16384, reads: 8192 });
type CoverFrame = { kind: "object" | "array"; state: string; path: "root" | "data" | "base" | "other"; key?: string; keys?: Set<string> };
export class MiniMaxMusicCoverJson {
  private audio?: Uint8Array<ArrayBuffer> = new Uint8Array(musicCoverResponseLimits.audio);
  private audioBytes = 0;
  private nibble = -1;
  private audioSeen = false;
  private stack: CoverFrame[] = [];
  private root = false;
  private text = "";
  private metadataBytes = 0;
  private values = 0;
  private containers = 0;
  private members = 0;
  private entries = 0;
  private units = 0;
  private stringUnits = 0;
  private token: "" | "key" | "string" | "audio" | "number" | "literal" = "";
  private scalar = "";
  private escaped = false;
  private unicode = 0;
  private sealed = false;
  push(text: string): void {
    if (this.sealed || text.length > musicCoverResponseLimits.feed) fail("cover_feed");
    for (let index = 0; index < text.length; index++) this.character(text[index]);
  }
  private metadata(char: string): void {
    // UTF-16 surrogate units conservatively cost three UTF-8 bytes apiece.
    const n = char.charCodeAt(0), bytes = n < 128 ? 1 : n < 2048 ? 2 : 3;
    if (this.metadataBytes + bytes > musicCoverResponseLimits.metadata) fail("cover_metadata");
    this.metadataBytes += bytes; this.text += char;
  }
  private unit(): void {
    if (++this.units > musicCoverResponseLimits.units || ++this.stringUnits > (this.token === "key" ? 256 : 32768)) fail("cover_string");
  }
  private character(char: string): void {
    if (this.token === "audio") {
      if (char === '"') {
        if (this.nibble !== -1 || !this.audioBytes) fail("cover_hex");
        this.token = ""; this.metadata(char); return;
      }
      const code = char.charCodeAt(0), value = code >= 48 && code <= 57 ? code - 48
        : code >= 65 && code <= 70 ? code - 55 : code >= 97 && code <= 102 ? code - 87 : -1;
      if (value < 0 || !this.audio) fail("cover_hex");
      if (this.nibble < 0) { if (this.audioBytes >= musicCoverResponseLimits.audio) fail("cover_audio"); this.nibble = value; }
      else { this.audio[this.audioBytes++] = this.nibble * 16 + value; this.nibble = -1; }
      return;
    }
    if (this.token === "key" || this.token === "string") {
      this.metadata(char);
      if (this.token === "key") this.scalar += char;
      if (this.unicode) {
        if (!/^[0-9a-fA-F]$/.test(char)) fail("cover_escape");
        if (--this.unicode === 0) this.unit(); return;
      }
      if (this.escaped) {
        this.escaped = false;
        if (char === "u") this.unicode = 4;
        else { if (!'"\\/bfnrt'.includes(char)) fail("cover_escape"); this.unit(); }
        return;
      }
      if (char === "\\") { this.escaped = true; return; }
      if (char === '"') {
        if (this.token === "key") {
          const key: string = JSON.parse(this.scalar), frame = this.stack[this.stack.length - 1];
          if (frame.keys!.has(key)) fail("cover_duplicate");
          frame.keys!.add(key); frame.key = key; frame.state = "colon";
          if ((frame.path === "root" || frame.path === "data")
            && ["error", "url", "audio_url", "audio_base64", "file_id", "file", "task_id"].includes(key)) fail("cover_reference");
        }
        this.token = ""; this.scalar = ""; return;
      }
      if (char.charCodeAt(0) < 32) fail("cover_string");
      this.unit(); return;
    }
    if (this.token === "number" || this.token === "literal") {
      if (/[\s,}\]]/.test(char)) { this.scalarEnd(); this.character(char); return; }
      if (this.scalar.length >= musicCoverResponseLimits.number) fail("cover_number");
      this.metadata(char); this.scalar += char; return;
    }
    if (char === " " || char === "\t" || char === "\n" || char === "\r") { this.metadata(char); return; }
    const frame = this.stack[this.stack.length - 1];
    if (frame?.state === "key" || frame?.state === "keyOrEnd") {
      if (char === "}" && frame.state === "keyOrEnd") { this.close("object", char); return; }
      if (char !== '"' || ++this.members > musicCoverResponseLimits.members) fail("cover_member");
      this.metadata(char); this.token = "key"; this.scalar = char; this.stringUnits = 0; return;
    }
    if (frame?.state === "colon") {
      if (char !== ":") fail("cover_colon"); this.metadata(char); frame.state = "value"; return;
    }
    if (frame?.state === "commaOrEnd") {
      if (char === ",") { this.metadata(char); frame.state = frame.kind === "object" ? "key" : "value"; return; }
      this.close(frame.kind, char); return;
    }
    if (frame?.kind === "array" && frame.state === "valueOrEnd" && char === "]") { this.close("array", char); return; }
    if (!frame && this.root) fail("cover_tail");
    if (++this.values > musicCoverResponseLimits.values) fail("cover_values");
    if (frame?.kind === "array" && ++this.entries > musicCoverResponseLimits.entries) fail("cover_entries");
    let path: CoverFrame["path"] = !frame ? "root" : frame.path === "root" && frame.key === "data" ? "data"
      : frame.path === "root" && frame.key === "base_resp" ? "base" : "other";
    const audio = frame?.path === "data" && frame.key === "audio";
    if (frame) frame.state = "commaOrEnd"; else this.root = true;
    if ((path === "root" || path === "data" || path === "base") && char !== "{") fail("cover_object");
    if (audio && char !== '"') fail("cover_hex");
    this.metadata(char);
    if (char === "{" || char === "[") {
      if (++this.containers > musicCoverResponseLimits.containers || this.stack.length >= musicCoverResponseLimits.depth) fail("cover_depth");
      this.stack.push({ kind: char === "{" ? "object" : "array", state: char === "{" ? "keyOrEnd" : "valueOrEnd",
        path, ...(char === "{" ? { keys: new Set<string>() } : {}) }); return;
    }
    if (char === '"') {
      this.stringUnits = 0;
      if (audio) { if (this.audioSeen) fail("cover_duplicate"); this.audioSeen = true; this.token = "audio"; }
      else this.token = "string";
      return;
    }
    if (char === "-" || char >= "0" && char <= "9") this.token = "number";
    else if ("tfn".includes(char)) this.token = "literal";
    else fail("cover_value");
    this.scalar = char;
  }
  private scalarEnd(): void {
    if (this.token === "number") {
      if (!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(this.scalar) || !Number.isFinite(Number(this.scalar))) fail("cover_number");
    } else if (!["true", "false", "null"].includes(this.scalar)) fail("cover_literal");
    this.token = ""; this.scalar = "";
  }
  private close(kind: CoverFrame["kind"], char: string): void {
    if (char !== (kind === "object" ? "}" : "]")) fail("cover_close");
    this.metadata(char); this.stack.pop();
  }
  finish(): Uint8Array<ArrayBuffer> {
    if (this.token === "number" || this.token === "literal") this.scalarEnd();
    if (this.sealed || !this.root || this.token || this.stack.length || !this.audioSeen || !this.audio) fail("cover_incomplete");
    this.sealed = true;
    // Only the <=64 KiB, pre-counted metadata envelope reaches JSON.parse.
    const value = JSON.parse(this.text);
    if (!mediaObject(value) || !mediaObject(value.base_resp) || value.base_resp.status_code !== 0
      || !mediaObject(value.data) || value.data.status !== 2) fail("cover_status");
    const audio = this.audio.subarray(0, this.audioBytes); this.discard(); return audio;
  }
  discard(): void { this.audio = undefined; this.text = ""; this.scalar = ""; this.stack = []; this.sealed = true; }
  snapshot() { return { audioBytes: this.audioBytes, metadataBytes: this.metadataBytes, values: this.values,
    containers: this.containers, members: this.members, entries: this.entries, units: this.units, tokenVectors: 0 }; }
}
