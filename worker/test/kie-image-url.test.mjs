import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { prepareKieKlingWire } from "../kie-kling.ts";
import { prepareKieGrokWire } from "../kie-grok.ts";
import { prepareKieWanWire } from "../kie-wan.ts";
import { prepareKieHailuoWire } from "../kie-hailuo.ts";
import { prepareKieSeedanceFrozenWire } from "../kie-seedance.ts";

const fixture = name => JSON.parse(readFileSync(new URL(`../../providers/_fixtures/kie/${name}.json`, import.meta.url)));
const cases = [
  [prepareKieKlingWire, fixture("kling-video").image, "image_urls", "kie_kling"],
  [prepareKieGrokWire, fixture("grok-video").image, "image_urls", "kie_grok"],
  [prepareKieWanWire, fixture("wan-video").image, "image_urls", "kie_wan"],
  ...fixture("hailuo-video").requests.filter(value => value.input.image_url).map(value => [prepareKieHailuoWire, value, "image_url", "kie_hailuo"]),
  [prepareKieSeedanceFrozenWire, fixture("seedance-frozen-video").image, "input_urls", "kie_seedance_frozen"],
];
const withUrl = (body, field, url) => ({ ...body, input: { ...body.input, [field]: field === "image_url" ? url : [url] } });
const prefix = "https://assets.example/";

test("every Kie image wire preserves accepted URL spelling at the exact length boundary", () => {
  for (const [prepare, request, field] of cases) {
    for (const url of ["HTTPS://ASSETS.example:443/image.png?size=large", "https://例.example/image.png", prefix + "a".repeat(2048 - prefix.length)]) {
      const body = withUrl(request, field, url), result = prepare(body);
      assert.deepEqual(result.body, body, request.model);
      assert.notEqual(result.body, body);
      assert.equal(result.mode, "image");
      assert.equal(result.upstreamCostMicros, null);
    }
  }
});

test("every Kie image wire retains its own error for rejected URL boundaries", () => {
  for (const [prepare, request, field, family] of cases) {
    for (const url of [prefix + "a".repeat(2049 - prefix.length), prefix + "a b", prefix + "a\\b", "https://assets.example:444/image.png", "https://assets.example/image.png#fragment", "https://user:synthetic@assets.example/image.png"]) {
      assert.throws(() => prepare(withUrl(request, field, url)), { message: `invalid_${family}_image_url` }, request.model);
    }
  }
});
