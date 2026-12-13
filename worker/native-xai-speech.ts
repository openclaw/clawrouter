import { nativeSpeechReader } from "./native-speech-reader.ts";
import { jsonBodyBytes } from "./json-body.ts";
import { nativeResponseLease, type NativeResponse } from "./native-response.ts";
import type { ProxySelection } from "./proxy-selection.ts";
import { HttpError } from "./http-error.ts";
import { prepareXaiSpeech, readXaiSpeech, xaiSpeechFormats } from "./xai-speech.ts";

const outputLimit = 16 * 1024 * 1024, chunkLimit = 8192;

// Credential authority, admission and settlement belong to common dispatch.
export function prepareNativeXaiSpeech(selection: ProxySelection): NativeResponse | undefined {
  const { provider, endpoint, body } = selection;
  if (endpoint.request_format !== "xai.tts") return;
  if (provider.id !== "xai" || provider.base_urls.default !== "https://api.x.ai"
    || selection.model !== null || selection.capability !== "audio.speech"
    || selection.method !== "POST" || endpoint.method !== "POST" || endpoint.path !== "/v1/tts"
    || endpoint.response_format !== "audio.binary" || endpoint.upstreamPath !== undefined
    || endpoint.path_params.length || Object.keys(selection.pathParams).length || Object.keys(endpoint.query).length
    || selection.nativeQuery !== undefined || endpoint.streaming || endpoint.websocket || endpoint.lifecycle
    || endpoint.responsesLifecycle || endpoint.modelPassthrough || endpoint.requestPricing) {
    throw new HttpError(400, "invalid_native_xai_speech_route", "xAI speech requires its qualified model-less native binary route");
  }
  let prepared;
  try {
    if (jsonBodyBytes(body) > 512 * 1024) invalid();
    prepared = prepareXaiSpeech(body);
  } catch {
    throw new HttpError(400, "invalid_native_xai_speech_request", "xAI speech requires bounded native text, voice, language and codec settings");
  }
  const mime = xaiSpeechFormats[prepared.codec];
  return {
    origin: "https://api.x.ai", path: prepared.path,
    // 64 MiB charged for bounded transport chunks, codec assembly and delivery.
    acquire: () => nativeResponseLease(32 * 1024 * 1024),
    read: nativeSpeechReader(mime, invalid, createTransform,
      (response, signal) => readXaiSpeech(response, prepared, signal)),
  };
}

function createTransform() {
  let chunks = 0, bytes = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      // Empty chunks count too: the codec retains one object per chunk.
      if (++chunks > chunkLimit || !(chunk instanceof Uint8Array)
        || (bytes += chunk.byteLength) > outputLimit) invalid();
      controller.enqueue(chunk);
    },
  });
}

function invalid(): never { throw new Error("invalid_native_xai_speech_response"); }
