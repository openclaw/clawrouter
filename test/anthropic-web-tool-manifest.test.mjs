import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../scripts/provider-compiler.mjs";

const searchSource = "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool";
const searchModels = ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5", "claude-fable-5-2", "claude-fable-5-1", "claude-fable-5", "claude-mythos-5", "claude-opus-4-8", "claude-sonnet-4-6", "claude-haiku-4-5", "claude-sonnet-5-6", "claude-opus-5-6"];
const original = parse(readFileSync(new URL("../providers/anthropic.provider.yaml", import.meta.url), "utf8"));

test("only documented first-party Messages models declare hosted search", () => {
  const { providers: [provider], model_index } = compileProviderSnapshot([original]);
  assert.deepEqual(provider.models.filter(model => model.nativeCapabilities?.endpoints.messages?.hostedTools).map(model => model.upstream).sort(), [...searchModels].sort());
  for (const model of provider.models) {
    const native = model_index[model.id].nativeCapabilities;
    assert.equal(native.version, "clawrouter.native-capabilities.v1");
    assert.deepEqual(native.endpoints.messages.hostedTools, ["web_search"]);
    assert.ok(native.endpoints.messages.sources.some(url => url === searchSource));
    assert.equal(native.endpoints.count_tokens?.hostedTools, undefined);
  }
  for (const mutate of [
    manifest => { manifest.baseUrls.default = "https://example.org"; },
    manifest => { manifest.endpoints.messages.path = "/v1/other"; },
    manifest => { manifest.models.entries[0].nativeCapabilities.endpoints.count_tokens.hostedTools = ["web_search"]; },
    manifest => { manifest.models.entries[0].nativeCapabilities.endpoints.messages.sources = ["https://example.org"]; },
    manifest => { manifest.models.entries[0].nativeCapabilities.endpoints.messages.sources = [searchSource + "-copy"]; },
    manifest => { delete manifest.endpoints.messages.toolPricing; },
    manifest => { manifest.endpoints.messages.toolPricing.webSearchMicrosPerCall = 0; },
  ]) {
    const manifest = structuredClone(original); mutate(manifest);
    assert.throws(() => compileProviderSnapshot([manifest]), /nativeCapabilities|toolPricing/);
  }
});

test("compiler binds the Claude search tariff only to a Messages generation endpoint", () => {
  function compile(mutate = () => {}) {
    const manifest = structuredClone(original);
    // Isolate hosted-tool endpoint validation from the independent modifier-card
    // guard, which also rejects a changed Messages wire format.
    for (const model of manifest.models.entries) delete model.pricing.anthropicModifiers;
    mutate(manifest);
    return compileProviderSnapshot([manifest]);
  }
  const provider = compile().providers[0];
  assert.deepEqual(provider.endpoints.find(endpoint => endpoint.id === "messages").toolPricing, original.endpoints.messages.toolPricing);
  assert.equal(provider.endpoints.find(endpoint => endpoint.id === "count_tokens").toolPricing, undefined);
  for (const mutate of [
    manifest => { manifest.endpoints.messages.method = "GET"; },
    manifest => { manifest.endpoints.messages.responseFormat = "openai.responses"; },
    manifest => { manifest.endpoints.count_tokens.toolPricing = manifest.endpoints.messages.toolPricing; delete manifest.endpoints.messages.toolPricing; },
    manifest => { manifest.endpoints.messages.toolPricing.previewMicrosPerCallByModel = { "claude-opus-5-5": 10000 }; },
  ]) {
    assert.throws(() => compile(mutate), /toolPricing|schema validation/);
  }
});
