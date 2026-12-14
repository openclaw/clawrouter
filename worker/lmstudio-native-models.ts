import type { CompiledEndpoint, CompiledProvider } from "./types.ts";
import { HttpError } from "./http-error.ts";

export const LMSTUDIO_NATIVE_MODELS_FORMAT = "lmstudio.models_native";

export function isLmStudioNativeModels(provider: CompiledProvider, endpoint: CompiledEndpoint): boolean {
  return provider.id === "lmstudio" && endpoint.id === "models_native" && endpoint.path === "/api/v1/models"
    && endpoint.method === "GET" && endpoint.methods.length === 1 && endpoint.methods[0] === "GET"
    && endpoint.request_format === LMSTUDIO_NATIVE_MODELS_FORMAT && endpoint.response_format === LMSTUDIO_NATIVE_MODELS_FORMAT
    && endpoint.upstreamPath === undefined && !endpoint.path_params.length && !endpoint.auth && !endpoint.streaming && !endpoint.websocket
    && !endpoint.lifecycle && !endpoint.responsesLifecycle && !endpoint.modelPassthrough && !endpoint.inputProfile
    && !endpoint.requestPricing && !endpoint.toolPricing && !endpoint.request_headers.length
    && !Object.keys(endpoint.query).length && !Object.keys(endpoint.headers).length;
}

// Native inventory is rooted above the configured OpenAI-compatible API suffix.
// Dispatch and original-owner revalidation must resolve the same destination.
export function lmStudioNativeModelsUrl(provider: CompiledProvider, endpoint: CompiledEndpoint, base: string): URL | null {
  if (!isLmStudioNativeModels(provider, endpoint)) return null;
  const invalid = () => new HttpError(503, "provider_request_invalid", "LM Studio inventory destination is invalid");
  let url: URL;
  try { url = new URL(base); } catch { throw invalid(); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw invalid();
  const root = url.pathname.replace(/\/+$/, "").replace(/\/api\/v1$/i, "").replace(/\/v1$/i, "");
  url.pathname = root + "/api/v1/models";
  return url;
}

export function filterLmStudioNativeModels(value: Record<string, unknown>, allowed: (key: string) => boolean): Record<string, unknown> {
  const invalid = () => new HttpError(502, "invalid_model_discovery_response", "LM Studio model inventory is invalid");
  if (!Array.isArray(value.models)) throw invalid();
  const seen = new Set<string>();
  const models: Record<string, unknown>[] = [];
  for (const row of value.models) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw invalid();
    const record = row as Record<string, unknown>, raw = record.key;
    if (typeof raw !== "string" || raw.length > 512 || /[\u0000-\u001f\u007f]/.test(raw)) throw invalid();
    const key = raw.trim();
    if (!key || seen.has(key)) throw invalid();
    seen.add(key);
    // Variants and loaded instances are descriptive, never alternate policy IDs.
    if (allowed(key)) models.push({ ...record, key });
  }
  return { ...value, models };
}
