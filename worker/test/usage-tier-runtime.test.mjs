import { execFileSync } from "node:child_process";
import { requireBaselineCommit } from "../../test/helpers/personal-usage-baseline.mjs";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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
        await super.alarm();
        this.s.storage.sql.exec('UPDATE usage_report_cell_state SET target_at=0');
        await super.alarm();
        if ([...this.s.storage.sql.exec('SELECT SUM(calls) AS n FROM usage_report_cells')][0].n !== 2) throw Error('expected folded cache');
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

test(
  "persisted pre-tier receipts survive compaction, recovery owner and forward restart",
  { timeout: 90000 },
  async (t) => {
    const base = "275e2ff0c6b0b51380a78ac534f0c736304f46e7";
    if (!requireBaselineCommit(t, base)) return;
    const dir = await mkdtemp(join(tmpdir(), "usage-upgrade-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const prior = join(dir, "prior");
    await mkdir(prior);
    const bytes = execFileSync(
      "git",
      ["archive", base, "worker", "shared", "package.json", "packages/provider-plugin-contract"],
      { maxBuffer: 64 * 1024 * 1024 },
    );
    execFileSync("tar", ["-xf", "-", "-C", prior], { input: bytes });
    await symlink(resolve("node_modules"), join(prior, "node_modules"), "dir");
    const at = Date.now() - 2 * 86400000;
    for (const phase of ["prior", "candidate", "recovery", "forward"]) {
      const entry = phase === "prior" ? join(prior, "worker/index.ts") : resolve("worker/index.ts");
      const mf = await startWorkerdFixture(
        dir,
        `
   export * from ${JSON.stringify(entry)};
   import {UsageLedgerObject as Owner} from ${JSON.stringify(entry)};
   export class UsageLedgerObject extends Owner {
    constructor(s) {super(s);this.s=s}
    async fetch(r){
     if(new URL(r.url).pathname!=='/maintain')return super.fetch(r);
     this.s.storage.sql.exec('UPDATE usage_tier_transition SET activate_ms=0');
     await super.alarm();return new Response('ok');
    }
   }
   export default {fetch(r,env){return env.USAGE_LEDGER.get(env.USAGE_LEDGER.idFromName('policy:tenant:policy')).fetch(r)}};
  `,
        `export default {fetch(){throw Error('unexpected upstream')}}`,
        { persistencePath: join(dir, "state") },
      );
      try {
        const send = async (id, amount = 7) =>
          (
            await (
              await mf.dispatchFetch("https://router.example/ingest", {
                method: "POST",
                body: JSON.stringify({
                  id,
                  occurred_at_ms: at,
                  tenant_id: "tenant",
                  policy_id: "policy",
                  provider: "openai",
                  model: "test",
                  principal_id: "alice@example.com",
                  credential_id: "key",
                  status: "success",
                  total_tokens: 5,
                  input_tokens: 3,
                  output_tokens: 2,
                  actual_cost_micros: amount,
                }),
              })
            ).json()
          ).outcome;
        if (phase === "prior") {
          assert.equal(await send("lost"), "stored");
          assert.equal(await send("acked"), "stored");
        } else {
          assert.equal((await mf.dispatchFetch("https://router.example/maintain")).status, 200);
          assert.equal(await send("lost", 999), "duplicate");
          if (phase === "candidate") assert.equal(await send("late"), "stored");
          if (phase === "recovery") assert.equal(await send("recovered"), "stored");
        }
        const snap = await (
          await mf.dispatchFetch(
            "https://router.example/snapshot?events=principal&event_owner=alice%40example.com&policy_id=policy",
          )
        ).json();
        const calls = phase === "prior" ? 2 : phase === "candidate" ? 3 : 4;
        assert.equal(snap.personal.summary.requestCount, calls);
        assert.equal(snap.summary.actualCostMicros, calls * 7);
        if (phase === "forward") assert.equal(snap.events.length, 0);
      } finally {
        await mf.dispose();
      }
    }
  },
);
