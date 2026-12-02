import { decisionImageBytes } from "./provider-decision-images.ts";
import { HttpError } from "./http-error.ts";

export const miniMaxH3ImageModels = ["MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"] as const;
export type MiniMaxH3ImageModel = (typeof miniMaxH3ImageModels)[number];
export type MiniMaxH3ImageFormat = "minimax.h3_images_generations" | "minimax.h3_images_edits";

const generateFields = new Set([
  "model",
  "prompt",
  "n",
  "size",
  "aspect_ratio",
  "area",
  "output_format",
  "output_compression",
  "response_format",
  "disable_prompt_enhanced",
  "stream",
]);
const editFields = new Set([
  "model",
  "prompt",
  "images",
  "n",
  "size",
  "aspect_ratio",
  "area",
  "output_format",
  "output_compression",
  "response_format",
  "stream",
]);
const outputFormats = new Set(["png", "jpeg", "jpg", "webp"]);
const areaPixels = { "1K": 1024 * 1024, "2K": 2048 * 2048, "4K": 4096 * 4096 } as const;
const maxPromptCodePoints = 32_000;
const minPixels = 655_360;
const maxPixels = 20_000_000;
const maxBase64PngPixels = 20_000_000;
const maxBase64LossyPixels = 80_000_000;
const maxImages = 10;
const maxReferenceImages = 16;

export function isMiniMaxH3ImageModel(model: unknown): model is MiniMaxH3ImageModel {
  return typeof model === "string" && (miniMaxH3ImageModels as readonly string[]).includes(model);
}

export function isMiniMaxH3ImageFormat(format: unknown): format is MiniMaxH3ImageFormat {
  return format === "minimax.h3_images_generations" || format === "minimax.h3_images_edits";
}

function fail(message: string): never {
  throw new HttpError(400, "invalid_minimax_h3_image_request", message);
}

function isWellFormedUtf16(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= value.length) return false;
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return false;
      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function countCodePointsBounded(value: string, limit: number): number | null {
  let count = 0;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) index++;
    count++;
    if (count > limit) return null;
  }
  return count;
}

export function validateMiniMaxH3ImageRequest(
  mode: "generate" | "edit",
  body: Record<string, unknown>,
  upstreamModel: string,
): void {
  const allowed = mode === "generate" ? generateFields : editFields;
  if (Object.keys(body).some(key => !allowed.has(key))) {
    fail("unsupported MiniMax H3 image request option");
  }
  if (!isMiniMaxH3ImageModel(upstreamModel) || body.model !== upstreamModel) {
    fail("MiniMax H3 image request model must match the selected H3 image model");
  }
  if (typeof body.prompt !== "string" || !isWellFormedUtf16(body.prompt)) {
    fail("MiniMax H3 image prompt must be a nonempty string of at most 32000 well-formed Unicode code points");
  }
  // MiniMax excludes leading and trailing whitespace from the 32,000-character limit.
  const trimmedPrompt = body.prompt.trim();
  const codePoints = countCodePointsBounded(trimmedPrompt, maxPromptCodePoints);
  if (codePoints === null || codePoints === 0) {
    fail("MiniMax H3 image prompt must be a nonempty string of at most 32000 well-formed Unicode code points");
  }
  if (body.n !== undefined && (!Number.isSafeInteger(body.n) || Number(body.n) < 1 || Number(body.n) > maxImages)) {
    fail("MiniMax H3 image n must be an integer from 1 to 10");
  }
  const count = body.n === undefined ? 1 : Number(body.n);
  if (body.response_format !== "b64_json") {
    fail("MiniMax H3 image requests require response_format to be b64_json");
  }
  if (body.stream !== undefined && body.stream !== false) {
    fail("MiniMax H3 image streaming is not supported; omit stream or set stream to false");
  }
  if (body.output_format !== undefined && (typeof body.output_format !== "string" || !outputFormats.has(body.output_format))) {
    fail("MiniMax H3 image output_format must be png, jpeg, jpg or webp");
  }
  if (body.output_compression !== undefined) {
    if (!Number.isSafeInteger(body.output_compression) || Number(body.output_compression) < 0 || Number(body.output_compression) > 100) {
      fail("MiniMax H3 image output_compression must be an integer from 0 to 100");
    }
    if (body.output_format === "png") {
      fail("MiniMax H3 image output_compression is not supported with png output_format");
    }
  }

  let explicitSizePixels: number | null = null;
  if (body.size !== undefined && body.size !== "auto") {
    const match = typeof body.size === "string" ? /^([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(body.size) : null;
    if (!match) fail("MiniMax H3 image size must be auto or WIDTHxHEIGHT");
    const width = Number(match[1]);
    const height = Number(match[2]);
    const pixels = width * height;
    if (pixels < minPixels || pixels > maxPixels || width > height * 3 || height > width * 3) {
      fail("MiniMax H3 image size dimensions exceed the qualified pixel count or 3:1 aspect bounds");
    }
    if (body.aspect_ratio !== undefined || body.area !== undefined) {
      fail("MiniMax H3 image explicit size cannot be combined with aspect_ratio or area");
    }
    explicitSizePixels = pixels;
  }

  let explicitAspectRatio = false;
  if (body.aspect_ratio !== undefined && body.aspect_ratio !== "auto") {
    const match = typeof body.aspect_ratio === "string" ? /^([1-9]\d{0,2}):([1-9]\d{0,2})$/.exec(body.aspect_ratio) : null;
    if (!match) fail("MiniMax H3 image aspect_ratio must be auto or X:Y with integers from 1 to 300 within 3:1");
    const x = Number(match[1]);
    const y = Number(match[2]);
    if (x < 1 || x > 300 || y < 1 || y > 300 || x > y * 3 || y > x * 3) {
      fail("MiniMax H3 image aspect_ratio must be auto or X:Y with integers from 1 to 300 within 3:1");
    }
    explicitAspectRatio = true;
  }

  if (body.area !== undefined && (typeof body.area !== "string" || !Object.hasOwn(areaPixels, body.area))) {
    fail("MiniMax H3 image area must be 1K, 2K or 4K");
  }

  const perImagePixels = explicitSizePixels ?? areaPixels[(body.area as keyof typeof areaPixels | undefined) ?? "4K"];
  const aggregateLimit = body.output_format === "png" ? maxBase64PngPixels : maxBase64LossyPixels;
  if (perImagePixels * count > aggregateLimit) {
    fail("MiniMax H3 image b64_json total output pixel area exceeds the format limit");
  }

  if (mode === "generate") {
    if (body.disable_prompt_enhanced !== undefined && typeof body.disable_prompt_enhanced !== "boolean") {
      fail("MiniMax H3 image disable_prompt_enhanced must be a boolean");
    }
    if (body.disable_prompt_enhanced === true && explicitSizePixels === null && !explicitAspectRatio) {
      fail("MiniMax H3 image disable_prompt_enhanced requires an explicit size or explicit X:Y aspect_ratio");
    }
    return;
  }

  if (!Array.isArray(body.images) || body.images.length < 1 || body.images.length > maxReferenceImages) {
    fail("MiniMax H3 image edits require 1 to 16 inline PNG, JPEG or WebP data URL references");
  }
  for (const image of body.images) {
    if (!image || typeof image !== "object" || Array.isArray(image)) {
      fail("MiniMax H3 image edits require 1 to 16 inline PNG, JPEG or WebP data URL references");
    }
    const keys = Object.keys(image);
    if (keys.length !== 1 || keys[0] !== "image_url") {
      fail("MiniMax H3 image edit references must contain only image_url");
    }
    const url = (image as Record<string, unknown>).image_url;
    if (typeof url !== "string") {
      fail("MiniMax H3 image edits require 1 to 16 inline PNG, JPEG or WebP data URL references");
    }
    const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(url);
    if (!match) {
      fail("MiniMax H3 image edits require 1 to 16 inline PNG, JPEG or WebP data URL references");
    }
    try {
      decisionImageBytes(match[2], match[1]);
    } catch {
      fail("MiniMax H3 image edits require canonical base64 PNG, JPEG or WebP references of at most 4 MiB each");
    }
  }
}
