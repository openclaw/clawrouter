import { expect, it } from "vitest";
import { fetchLmstudioModels } from "./runtime-api.js";
import { ssrfPolicyFromHttpBaseUrlAllowedOrigin } from "openclaw/plugin-sdk/ssrf-runtime";

const origin = process.env.CLAWROUTER_CONTRACT_ORIGIN!;
const row = { key: "Keep", type: "llm", max_context_length: 32768, variants: ["other-alias"], loaded_instances: [{ id: "other-instance" }] };

for (const id of ["keyless", "keyed", "empty", "aliases", "malformed", "error"]) {
  it(`native LM Studio inventory: ${id}`, async () => {
    const result = await fetchLmstudioModels({
      baseUrl: origin + "/v1/native/lmstudio/v1",
      apiKey: `clawrouter-live-${id}-fixture-secret`,
      ssrfPolicy: ssrfPolicyFromHttpBaseUrlAllowedOrigin(origin),
      timeoutMs: 20_000,
    });
    expect(result.reachable).toBe(true);
    expect(result.status).toBe(id === "malformed" ? 502 : id === "error" ? 503 : 200);
    expect(result.models).toEqual(["keyless", "keyed"].includes(id) ? [row] : []);
  });
}
