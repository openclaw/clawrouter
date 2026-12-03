import { HttpError } from "./http-error.ts";
import type { ManagedLifecycleAdapter } from "./managed-lifecycle-types.ts";
import { readMediaJson } from "./managed-media-json.ts";
import { dropMediaControlUrls, exactMediaParams, mediaObject, noMediaQuery } from "./media-wire.ts";

export const miniMaxH3VideoModels = [
  "MiniMax-H3",
  "MiniMax-H3-Highspeed",
  "MiniMax-H3-Lite",
  "MiniMax-H3-Max",
] as const;

const miniMaxH3Origin = "https://api.minimax.io";
const miniMaxH3ModelSet: ReadonlySet<string> = new Set(miniMaxH3VideoModels);
const concreteRatios: ReadonlySet<string> = new Set(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]);
const allowedBodyKeys: ReadonlySet<string> = new Set(["model", "content", "resolution", "duration", "ratio"]);
const resolutionsByModel: Readonly<Record<string, ReadonlySet<string>>> = {
  "MiniMax-H3": new Set(["768P", "2K"]),
  "MiniMax-H3-Highspeed": new Set(["480P", "768P"]),
  "MiniMax-H3-Lite": new Set(["480P", "768P"]),
  "MiniMax-H3-Max": new Set(["480P", "768P"]),
};
const pendingStatuses: ReadonlySet<string> = new Set(["queued", "preparing", "processing", "running", "pending"]);
const base64Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const maxInlineBytes = 5 * 1024 * 1024;
const maxInlineStringLength = 7_000_000;
const maxUrlLength = 8192;
const maxPromptCodePoints = 2000;

const inlineDataPatterns = {
  image: /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/,
  video: /^data:video\/(?:mp4|webm);base64,([A-Za-z0-9+/]+={0,2})$/,
  audio: /^data:audio\/(?:mpeg|mp3|wav);base64,([A-Za-z0-9+/]+={0,2})$/,
} as const;

function fail(reason: string): never {
  throw new Error(`invalid_minimax_h3_video_${reason}`);
}

export function validateMiniMaxH3TaskId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new Error("invalid_minimax_h3_task_id");
  }
  return value;
}

function countWellFormedCodePoints(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) fail("prompt");
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      fail("prompt");
    }
    count++;
  }
  return count;
}

function validateMediaUrl(value: unknown, kind: keyof typeof inlineDataPatterns): void {
  if (typeof value !== "string" || !value.length || value.length > maxInlineStringLength) fail("media_url");
  if (value.startsWith("data:")) {
    const match = inlineDataPatterns[kind].exec(value);
    if (!match) fail("inline_media");
    const encoded = match[1];
    const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
    if (encoded.length % 4 !== 0) fail("inline_media");
    const decodedBytes = (encoded.length / 4) * 3 - padding;
    if (decodedBytes <= 0 || decodedBytes > maxInlineBytes) fail("inline_media");
    if (padding) {
      const index = base64Alphabet.indexOf(encoded[encoded.length - padding - 1]);
      if (index < 0 || (index & (padding === 2 ? 15 : 3)) !== 0) fail("inline_media");
    }
    return;
  }
  if (value.length > maxUrlLength) fail("media_url");
  let url: URL;
  try { url = new URL(value); } catch { fail("media_url"); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) fail("media_url");
}

function validateContent(content: unknown): { mode: "text" | "frame" | "reference" } {
  if (!Array.isArray(content) || content.length === 0 || content.length > 16) fail("content");
  let textCount = 0;
  let firstFrames = 0;
  let lastFrames = 0;
  let referenceImages = 0;
  let referenceVideos = 0;
  let referenceAudios = 0;

  for (const item of content) {
    if (!mediaObject(item) || typeof item.type !== "string") fail("content");
    const keys = Object.keys(item);
    if (item.type === "text") {
      if (keys.length !== 2 || !Object.hasOwn(item, "text")) fail("content");
      if (++textCount > 1) fail("text_count");
      if (typeof item.text !== "string" || !item.text.trim().length) fail("prompt");
      if (countWellFormedCodePoints(item.text) > maxPromptCodePoints) fail("prompt");
    } else if (item.type === "image_url") {
      if (!Object.hasOwn(item, "image_url") || keys.some(key => key !== "type" && key !== "image_url" && key !== "role")) fail("content");
      if (!mediaObject(item.image_url) || Object.keys(item.image_url).length !== 1 || !Object.hasOwn(item.image_url, "url")) fail("media_url");
      validateMediaUrl(item.image_url.url, "image");
      const role = item.role === undefined ? "first_frame" : item.role;
      if (role === "first_frame") firstFrames++;
      else if (role === "last_frame") lastFrames++;
      else if (role === "reference_image") referenceImages++;
      else fail("role");
    } else if (item.type === "video_url") {
      if (keys.length !== 3 || !Object.hasOwn(item, "video_url") || item.role !== "reference_video") fail("content");
      if (!mediaObject(item.video_url) || Object.keys(item.video_url).length !== 1 || !Object.hasOwn(item.video_url, "url")) fail("media_url");
      validateMediaUrl(item.video_url.url, "video");
      referenceVideos++;
    } else if (item.type === "audio_url") {
      if (keys.length !== 3 || !Object.hasOwn(item, "audio_url") || item.role !== "reference_audio") fail("content");
      if (!mediaObject(item.audio_url) || Object.keys(item.audio_url).length !== 1 || !Object.hasOwn(item.audio_url, "url")) fail("media_url");
      validateMediaUrl(item.audio_url.url, "audio");
      referenceAudios++;
    } else {
      fail("content");
    }
  }

  if (textCount !== 1) fail("text_required");
  const hasFrame = firstFrames > 0 || lastFrames > 0;
  const referenceTotal = referenceImages + referenceVideos + referenceAudios;
  const hasReference = referenceTotal > 0;
  if (hasFrame && hasReference) fail("role_conflict");
  if (firstFrames > 1 || lastFrames > 1) fail("frame_limit");
  if (referenceImages > 9 || referenceVideos > 3 || referenceAudios > 3 || referenceTotal > 12) fail("reference_limit");
  return { mode: hasReference ? "reference" : hasFrame ? "frame" : "text" };
}

function assertBaseRespOk(body: Record<string, unknown>): void {
  if (body.error !== undefined || body.errors !== undefined) fail("api_error");
  if (body.base_resp !== undefined) {
    if (!mediaObject(body.base_resp) || body.base_resp.status_code !== 0) fail("api_error");
  }
}

export const miniMaxH3VideoManagedAdapter: ManagedLifecycleAdapter = {
  protocol: "minimax.h3_video",
  requestFormats: ["minimax.h3_video_create"],
  supportsResult: false,
  supportsCancel: true,
  identityProbe: "task_1",
  validateId: validateMiniMaxH3TaskId,

  assertDispatch(request) {
    const url = new URL(request.url);
    if (url.origin !== miniMaxH3Origin || url.username || url.password || url.hash || url.search) fail("dispatch");
    if (request.method === "POST") {
      if (url.pathname !== "/v2/video_generation") fail("dispatch");
      return;
    }
    if (request.method === "GET") {
      const prefix = "/v2/query/video_generation/";
      if (!url.pathname.startsWith(prefix)) fail("dispatch");
      validateMiniMaxH3TaskId(url.pathname.slice(prefix.length));
      return;
    }
    if (request.method === "DELETE") {
      const prefix = "/v2/video_generation/";
      if (!url.pathname.startsWith(prefix)) fail("dispatch");
      validateMiniMaxH3TaskId(url.pathname.slice(prefix.length));
      return;
    }
    fail("dispatch");
  },

  prepare(body, _headers, pathParams, query) {
    noMediaQuery(query);
    exactMediaParams(pathParams, []);
    if (!mediaObject(body)) fail("body");
    if (Object.keys(body).some(key => !allowedBodyKeys.has(key))) fail("field");
    if (typeof body.model !== "string" || !miniMaxH3ModelSet.has(body.model)) fail("model");
    if (typeof body.resolution !== "string" || !resolutionsByModel[body.model].has(body.resolution)) fail("resolution");
    const minDuration = body.model === "MiniMax-H3-Max" ? 5 : 4;
    if (typeof body.duration !== "number" || !Number.isInteger(body.duration) || body.duration < minDuration || body.duration > 15) fail("duration");
    const { mode } = validateContent(body.content);
    if (mode === "text" || (mode === "reference" && body.model === "MiniMax-H3-Lite")) {
      if (typeof body.ratio !== "string" || !concreteRatios.has(body.ratio)) fail("ratio");
    } else {
      if (body.ratio !== undefined && body.ratio !== "adaptive" && (typeof body.ratio !== "string" || !concreteRatios.has(body.ratio))) fail("ratio");
    }
    return {
      body: structuredClone(body),
      headers: new Headers({ "content-type": "application/json", accept: "application/json" }),
      requestedVersion: body.model,
      pathParams: {},
    };
  },

  identify(action, pathParams, query) {
    noMediaQuery(query);
    exactMediaParams(pathParams, ["task_id"]);
    if (action !== "retrieve" && action !== "cancel") fail("control");
    return validateMiniMaxH3TaskId(pathParams.task_id);
  },

  control(action, endpoint, id, pathParams) {
    exactMediaParams(pathParams, []);
    const validId = validateMiniMaxH3TaskId(id);
    if (action === "retrieve") {
      if (endpoint.method !== "GET" || endpoint.path !== "/v2/query/video_generation/${task_id}") fail("control");
      return {
        path: `/v2/query/video_generation/${validId}`,
        query: new URLSearchParams(),
        headers: new Headers({ accept: "application/json" }),
      };
    }
    if (action === "cancel") {
      if (endpoint.method !== "DELETE" || endpoint.path !== "/v2/video_generation/${task_id}") fail("control");
      return {
        path: `/v2/video_generation/${validId}`,
        query: new URLSearchParams(),
        headers: new Headers({ accept: "*/*" }),
      };
    }
    fail("control");
  },

  async read(response, context) {
    if (context.action === "cancel") {
      const id = validateMiniMaxH3TaskId(context.expectedId);
      if (response.redirected || (response.status !== 200 && response.status !== 204)) {
        await response.body?.cancel().catch(() => undefined);
        if (!response.redirected && response.status === 400) {
          throw new HttpError(409, "minimax_h3_video_cancel_rejected", "MiniMax did not accept cancellation; continue polling the original task");
        }
        fail("cancel_ack");
      }
      if (response.status === 204) {
        await response.body?.cancel().catch(() => undefined);
        return { id, nativeStatus: null, terminal: null, body: {}, observationUnavailable: "canceled_or_deleted" };
      }
      const mime = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
      let ackBody: Record<string, unknown> = {};
      if (mime === "application/json") {
        const { body } = await readMediaJson(response, status => status === 200);
        assertBaseRespOk(body);
        if (body.task_id !== undefined && validateMiniMaxH3TaskId(body.task_id) !== id) fail("identity_mismatch");
        if (body.action !== undefined && typeof body.action !== "string") fail("cancel_ack");
        if (body.status !== undefined && typeof body.status !== "string") fail("cancel_ack");
        ackBody = dropMediaControlUrls(body);
      } else if (!response.body || response.headers.get("content-length") === "0") {
        await response.body?.cancel().catch(() => undefined);
      } else {
        await response.body?.cancel().catch(() => undefined);
        fail("cancel_ack");
      }
      return { id, nativeStatus: null, terminal: null, body: ackBody, observationUnavailable: "canceled_or_deleted" };
    }
    if (context.action !== "create" && context.action !== "retrieve") {
      await response.body?.cancel().catch(() => undefined);
      fail("control");
    }
    const { body } = await readMediaJson(response);
    assertBaseRespOk(body);
    if (context.action === "create") {
      const id = validateMiniMaxH3TaskId(body.task_id);
      return { id, nativeStatus: null, terminal: null, body, followUp: "retrieve" };
    }
    if (!mediaObject(body.task)) fail("task_envelope");
    const task = body.task;
    const id = validateMiniMaxH3TaskId(task.id);
    if (id !== validateMiniMaxH3TaskId(context.expectedId)) fail("identity_mismatch");
    if (typeof task.status !== "string") fail("status");
    let terminal: "succeeded" | "failed" | "canceled" | null;
    if (task.status === "succeeded") terminal = "succeeded";
    else if (task.status === "failed") terminal = "failed";
    else if (task.status === "canceled" || task.status === "cancelled") terminal = "canceled";
    else if (pendingStatuses.has(task.status)) terminal = null;
    else fail("status");
    return { id, nativeStatus: task.status, terminal, body };
  },

  rewrite(observation) {
    return dropMediaControlUrls(observation.body);
  },
};
