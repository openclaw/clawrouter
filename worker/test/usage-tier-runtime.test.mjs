import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startWorkerdFixture } from "../../test/helpers/workerd.mjs";

test(
  "workerd compacts through the ledger alarm and recognizes redelivery after reopening",
  { timeout: 60_000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "tier-runtime-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const mf = await startWorkerdFixture(
      dir,
      `
    export * from './worker/index.ts';
    import { UsageLedgerObject as Owner } from './worker/ledgers.ts';
    export class UsageLedgerObject extends Owner {
      constructor(state) { super(state); this.s = state; }
      async fetch(request) {
        if (new URL(request.url).pathname !== '/compact') return super.fetch(request);
        this.s.storage.sql.exec('UPDATE usage_tier_transition SET activate_ms=0');
        await super.alarm();
        return new Owner(this.s).fetch(new Request('https://ledger/snapshot?events=admin&policy_id=policy'));
      }
    }
    export default {fetch(r,env){return env.USAGE_LEDGER.get(env.USAGE_LEDGER.idFromName('policy:tenant:policy')).fetch(r)}};
  `,
      `export default {fetch(){throw Error('unexpected upstream')}};`,
    );
    t.after(() => mf.dispose());
    const now = Date.now();
    const send = (id) =>
      mf
        .dispatchFetch("https://router.example/ingest", {
          method: "POST",
          body: JSON.stringify({
            id,
            occurred_at_ms: now - 2 * 86400000,
            tenant_id: "tenant",
            policy_id: "policy",
            provider: "openai",
            model: "test",
            principal_id: "user@example.com",
            credential_id: "key",
            status: "success",
            total_tokens: 42,
            input_tokens: 40,
            output_tokens: 2,
            actual_cost_micros: 5,
          }),
        })
        .then((r) => r.json());
    for (const id of ["one", "two"]) assert.equal((await send(id)).outcome, "stored");
    const r = await mf.dispatchFetch("https://router.example/compact");
    assert.equal(r.status, 200);
    const snapshot = await r.json();
    assert.deepEqual(snapshot.events, []);
    assert.equal(snapshot.summary.requestCount, 2);
    assert.equal(snapshot.summary.actualCostMicros, 10);
    assert.equal((await send("one")).outcome, "duplicate");
  },
);
