import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire, syncBuiltinESMExports } from "node:module";
const zlib = createRequire(import.meta.url)("node:zlib");
import { nativeProviderSnapshotPlugin } from "../scripts/large-http-provider-snapshot.mjs";

for (const [name, value] of [
  ["empty", {}],
  ["nested", { providers: [{ name: "a", models: [1, null, true] }] }],
  ["unicode", { text: "你好🦊\n\u0000", property: "quoted\"value" }],
  ["large", { entries: Array.from({ length: 1000 }, (_, i) => ({ id: i, repeated: "fixture" })) }],
]) {
  test(`public snapshot ${name}`, async () => {
    let loader;
    const plugin = nativeProviderSnapshotPlugin();
    plugin.setup({ onLoad(options, callback) {
      assert.ok(options.filter.test("/root/worker/generated/provider-snapshot.json"));
      loader = callback;
    } });
    assert.equal(typeof loader, "function");
    const directory = await mkdtemp(join(tmpdir(), "snapshot-public-"));
    try {
      const path = join(directory, "provider-snapshot.json");
      await writeFile(path, JSON.stringify(value, null, 2));
      const first = await loader({ path });
      const second = await loader({ path });
      assert.equal(first.loader, "js");
      assert.equal(first.contents, second.contents);
      const originalGunzip = zlib.gunzipSync;
      let captured;
      try {
        zlib.gunzipSync = function(data, ...options) {
          captured = Buffer.from(data);
          return Reflect.apply(originalGunzip, this, [data, ...options]);
        };
        syncBuiltinESMExports();
        const loaded = await import("data:text/javascript;base64," + Buffer.from(first.contents).toString("base64"));
        assert.ok(captured, "native loader must decompress a gzip payload");
        assert.equal(captured[0], 0x1f); assert.equal(captured[1], 0x8b);
        assert.equal(captured[9], 19, "gzip OS metadata matches the existing deployed encoding");
        assert.deepEqual(JSON.parse(originalGunzip(captured).toString("utf8")), value);
        assert.deepEqual(loaded.default, value);
      } finally {
        zlib.gunzipSync = originalGunzip;
        syncBuiltinESMExports();
      }
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
}
