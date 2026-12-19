import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { compileProviderSnapshot } from "../../scripts/provider-compiler.mjs";

const compile = manifest => compileProviderSnapshot([structuredClone(manifest)]);

test("Fireworks keeps the stopped serverless identity without a tariff or request contract", () => {
  const snapshot = compile(parse(readFileSync("providers/fireworks.provider.yaml", "utf8")));
  const model = snapshot.model_index["fireworks/gpt-oss-120b"];
  assert.equal(model.availability.status, "stopped");
  assert.deepEqual(model.availability.sources, ["https://fireworks.ai/models/fireworks/gpt-oss-120b"]);
  assert.deepEqual(model.capabilities, []);
  assert.equal(model.upstream, "accounts/fireworks/models/gpt-oss-120b");
  assert.equal(model.pricing, null);
  assert.equal(model.pricing_ref, null);
  assert.equal(model.requestParameters, undefined);
  assert.equal(model.supportedReasoningEfforts, undefined);
  assert.equal(snapshot.providers[0].endpoints[0].modelPassthrough.pricing, null);
});

test("pricing verification dates are optional, validated, and do not qualify request fees", () => {
  const manifest = parse(readFileSync("providers/perplexity.provider.yaml", "utf8"));
  const pricing = manifest.models.entries[0].pricing;
  pricing.checkedAt = "2026-11-03";
  const compiled = compile(manifest).model_index["perplexity/sonar-pro"].pricing;
  assert.equal(compiled.checkedAt, pricing.checkedAt);
  assert.deepEqual(compiled.unpricedCosts, ["request_fee"]);
  pricing.checkedAt = "not-a-date";
  assert.throws(() => compile(manifest), /invalid manifest/);
  delete pricing.checkedAt;
  assert.equal(Object.hasOwn(compile(manifest).model_index["perplexity/sonar-pro"].pricing, "checkedAt"), false);
});
