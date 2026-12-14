import { hasOriginalBearerBinding } from "../provider-auth.mjs";

// Host-owned qualifications for schema-validated MiniMax provider declarations.

const h3ImageUpstreams = ["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"];

export function validateMiniMaxH3Images(manifest) {
  const formats = new Map([
    ["minimax.h3_images_generations", "/v1/images/generations"],
    ["minimax.h3_images_edits", "/v1/images/edits"],
  ]);
  const endpoints = Object.entries(manifest.endpoints).filter(([, endpoint]) =>
    [endpoint.requestFormat, endpoint.responseFormat].some(format => format.startsWith("minimax.h3_images"))
    || manifest.id === "minimax" && [...formats.values()].includes(endpoint.path));
  if (!endpoints.length) return;
  const fail = () => {
    throw new Error("MiniMax H3 images require qualified native formats, original global Bearer auth and unpriced finite models");
  };
  if (manifest.id !== "minimax" || endpoints.length > 2
    || new Set(endpoints.map(([, endpoint]) => endpoint.requestFormat)).size !== endpoints.length
    || Object.values(manifest.baseUrls).some(base => base !== "https://api.minimax.io")
    || !hasOriginalBearerBinding(manifest)) fail();
  for (const [id, endpoint] of endpoints) {
    if (!formats.has(endpoint.requestFormat) || endpoint.responseFormat !== "minimax.h3_images"
      || endpoint.path !== formats.get(endpoint.requestFormat) || (endpoint.method ?? "POST") !== "POST"
      || endpoint.nativeProxy === false
      || endpoint.auth || endpoint.requestHeaders?.length || Object.keys(endpoint.query ?? {}).length
      || endpoint.pathParams?.length || Object.keys(endpoint.pathParamStyles ?? {}).length
      || Object.entries(endpoint.headers ?? {}).some(([name, value]) => !["content-type", "accept"].includes(name.toLowerCase()) || value !== "application/json")
      || endpoint.streaming || endpoint.websocket || endpoint.lifecycle || endpoint.responsesLifecycle
      || endpoint.modelPassthrough || endpoint.inputProfile || endpoint.outputTokenLimit
      || endpoint.requestPricing || endpoint.toolPricing || endpoint.upstreamPath !== undefined) fail();
    const capabilities = manifest.capabilities.filter(capability => capability.endpoint === id);
    if (capabilities.length !== 1 || capabilities[0].id !== "image.generate"
      || capabilities[0].methods?.length !== 1 || capabilities[0].methods[0] !== "POST") fail();
  }
  const models = (manifest.models?.entries ?? []).filter(model => model.capabilities?.includes("image.generate"));
  // No source-qualified whole-request tariff card exists for MiniMax H3 image generation or edits.
  if (!models.length || models.some(model => !h3ImageUpstreams.includes(model.upstream)
    || model.id !== `minimax/${model.upstream}` || model.capabilities.length !== 1
    || model.availability?.status === "upstream_alias"
    || model.pricing || model.pricingRef
    || Object.keys(model.endpointPricing ?? {}).length
    || Object.keys(model.requestParameters ?? {}).length)) fail();
}
