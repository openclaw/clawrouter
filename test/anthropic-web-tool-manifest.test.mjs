import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Validator } from "@cfworker/json-schema";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../scripts/provider-compiler.mjs";

const searchSource = "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool";
const fetchSource = "https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool";
const webTools = ["web_search", "web_fetch"];
const webModels = ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5", "claude-fable-5-2", "claude-fable-5-1", "claude-fable-5", "claude-mythos-5", "claude-opus-4-8", "claude-sonnet-4-6", "claude-haiku-4-5", "claude-sonnet-5-6", "claude-opus-5-6"];
const manifestFor = id => parse(readFileSync(new URL(`../providers/${id}.provider.yaml`, import.meta.url), "utf8"));
const original = manifestFor("anthropic");

test("only documented first-party Messages models declare both sourced web tools", () => {
  const { providers: [provider], model_index } = compileProviderSnapshot([original]);
  assert.deepEqual(provider.models.filter(model => model.nativeCapabilities?.endpoints.messages?.hostedTools).map(model => model.upstream).sort(), [...webModels].sort());
  for (const model of provider.models) {
    const native = model_index[model.id].nativeCapabilities;
    assert.equal(native.version, "clawrouter.native-capabilities.v1");
    assert.deepEqual(native.endpoints.messages.hostedTools, webTools);
    for (const url of [searchSource, fetchSource]) assert.ok(native.endpoints.messages.sources.some(source => source === url));
    assert.equal(native.endpoints.count_tokens?.hostedTools, undefined);
  }
  for (const mutate of [
    manifest => { manifest.baseUrls.default = "https://example.org"; },
    manifest => { manifest.endpoints.messages.path = "/v1/other"; },
    manifest => { const facts = manifest.models.entries[0].nativeCapabilities.endpoints.count_tokens; facts.hostedTools = ["web_fetch"]; facts.sources.push(fetchSource); },
    manifest => { manifest.models.entries[0].nativeCapabilities.endpoints.messages.sources = ["https://example.org"]; },
    manifest => { manifest.models.entries[0].nativeCapabilities.endpoints.messages.sources = [fetchSource, searchSource + "-copy"]; },
    manifest => { manifest.models.entries[0].nativeCapabilities.endpoints.messages.sources = [searchSource, fetchSource + "-copy"]; },
    manifest => { delete manifest.endpoints.messages.toolPricing; },
    manifest => { manifest.endpoints.messages.toolPricing.webSearchMicrosPerCall = 0; },
  ]) {
    const manifest = structuredClone(original); mutate(manifest);
    assert.throws(() => compileProviderSnapshot([manifest]), /schema validation|nativeCapabilities|toolPricing/);
  }
});

test("v1 still compiles search-only declarations; fetch-only needs its own source, not a search tariff", () => {
  for (const [tool, source] of [["web_search", searchSource], ["web_fetch", fetchSource]]) {
    const manifest = structuredClone(original);
    for (const model of manifest.models.entries) {
      const facts = model.nativeCapabilities.endpoints.messages;
      facts.hostedTools = [tool];
      facts.sources = [source];
    }
    if (tool === "web_fetch") delete manifest.endpoints.messages.toolPricing;
    const { providers: [provider] } = compileProviderSnapshot([manifest]);
    for (const model of provider.models) {
      assert.equal(model.nativeCapabilities.version, "clawrouter.native-capabilities.v1");
      assert.deepEqual(model.nativeCapabilities.endpoints.messages.hostedTools, [tool]);
    }
  }
});

test("OpenAI and xAI Responses declarations remain search-only, even with a Claude fetch source", () => {
  const validator = new Validator(JSON.parse(readFileSync(new URL("../providers/_schema/service-provider.schema.json", import.meta.url), "utf8")), "2020-12");
  for (const id of ["openai", "xai"]) {
    const manifest = manifestFor(id);
    const { providers: [provider] } = compileProviderSnapshot([manifest]);
    const supported = provider.models.filter(model => model.nativeCapabilities?.endpoints.responses?.hostedTools);
    assert.ok(supported.length > 0);
    for (const model of supported) assert.deepEqual(model.nativeCapabilities.endpoints.responses.hostedTools, ["web_search"]);
    const facts = manifest.models.entries.find(model => model.id === supported[0].id).nativeCapabilities.endpoints.responses;
    facts.sources.push(fetchSource);
    assert.equal(validator.validate(manifest).valid, true);
    for (const declaration of [["web_fetch"], webTools]) {
      facts.hostedTools = declaration;
      assert.throws(() => compileProviderSnapshot([manifest]), /schema validation|nativeCapabilities|hosted tools/);
      assert.equal(validator.validate(manifest).valid, false, id + " schema accepted " + declaration.join(","));
    }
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
