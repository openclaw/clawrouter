import assert from "node:assert/strict";
import test from "node:test";
import { filterLmStudioNativeModels, lmStudioNativeModelsUrl } from "../worker/lmstudio-native-models.ts";

const provider = { id: "lmstudio" };
const endpoint = { id: "models_native", path: "/api/v1/models", method: "GET", methods: ["GET"],
  request_format: "lmstudio.models_native", response_format: "lmstudio.models_native",
  path_params: [], request_headers: [], query: {}, headers: {} };

test("LM Studio inventory matches the client's server-base normalization", () => {
  for (const suffix of ["", "/", "/v1", "/v1/", "/api/v1", "/API/V1/"])
    assert.equal(lmStudioNativeModelsUrl(provider, endpoint, "https://server.example/prefix" + suffix).href,
      "https://server.example/prefix/api/v1/models");
  for (const base of ["https://user:pass@server.example/v1", "https://server.example/v1?q=1", "https://server.example/v1#x", "file:///v1"])
    assert.throws(() => lmStudioNativeModelsUrl(provider, endpoint, base));
  assert.equal(lmStudioNativeModelsUrl({ id: "other" }, endpoint, "https://server.example"), null);
});

test("LM Studio filters by trimmed case-sensitive canonical keys and preserves native metadata", () => {
  const row = { key: " Keep ", type: "llm", max_context_length: 32768, variants: ["hidden-alias"],
    loaded_instances: [{ id: "hidden-instance", config: { context_length: 8192 } }] };
  const input = { models: [row, { key: "keep" }, { key: "hidden", variants: ["Keep"] }], extra: "native" };
  assert.deepEqual(filterLmStudioNativeModels(input, key => key === "Keep"), { models: [{ ...row, key: "Keep" }], extra: "native" });
  assert.equal(row.key, " Keep ");
  assert.deepEqual(filterLmStudioNativeModels(input, () => false), { models: [], extra: "native" });
});

test("LM Studio validates hidden rows and rejects duplicate canonical keys", () => {
  for (const value of [{ data: [] }, { models: {} }, { models: [null] }, { models: [{ key: "" }] },
    { models: [{ key: "x\n" }] }, { models: [{ key: "x".repeat(513) }] },
    { models: [{ key: " x" }, { key: "x " }] }])
    assert.throws(() => filterLmStudioNativeModels(value, () => false), /inventory is invalid/);
});
