import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { cases, factsFor } from './cases.mjs';
import { models } from '../live-ordinal-instructions/cases.mjs';

export function summarize(study, items) {
  const { receipts, results } = study;
  const ledger = new Map(receipts.map(receipt => [receipt.key, receipt]));
  assert.equal(ledger.size, receipts.length);
  assert.deepEqual(results.map(r => r.id), Array.from({length:16}, (_,i) => i));
  const counts = {};
  const used = new Set();
  const extended = Object.hasOwn(results[0],'independentPeer');
  const names = ['draft','direct','self','peer', ...(extended ? ['independentSelf','independentPeer'] : [])];
  for (const arm of names) {
    const t = { rank:0, format:0, facts:0, joint:0, rescued:0, regressed:0, calls:0, input:0, output:0, omittedReviews:0 };
    for (const item of results) {
      const result = item[arm];
      const verified = factsFor(result.rows,items[item.id]);
      assert.equal(verified.facts,result.facts);
      t.rank += Number(verified.rank);
      for (const key of ['facts','format','joint']) { assert.equal(typeof result[key],'boolean'); t[key] += Number(result[key]); }
      assert.equal(result.joint, result.facts && result.format);
      if (result.joint && !item.draft.joint) t.rescued++;
      if (!result.joint && item.draft.joint) t.regressed++;
      const reads = result.reads.map(key => { assert.ok(ledger.has(key)); used.add(key); return ledger.get(key); });
      const isPanel = arm !== 'draft' && arm !== 'direct';
      const draft = ledger.get(item.draft.reads[0]);
      assert.equal(reads.length, arm !== 'draft' && !draft.available ? 0 : isPanel ? 2 : 1);
      if (reads.length) {
        const final = reads.at(-1);
        assert.equal(final.model, models.llama.tag);
        if (!final.available) assert.ok(!result.facts && !result.format);
        if (isPanel) {
          assert.equal(reads[0].model, (['peer','independentPeer'].includes(arm) ? models.qwen : models.llama).tag);
          if (!reads[0].available) {
            t.omittedReviews++;
            assert.equal(final.key,item.direct.reads[0]);
          }
        }
      }
      for (const r of reads) { t.calls++; t.input += r.input; t.output += r.output; }
    }
    counts[arm] = t;
  }
  assert.equal(used.size, receipts.length);
  const matched = {};
  const pairs = [['peer','self'],['peer','direct'],['self','direct']];
  if (extended) pairs.push(['independentPeer','independentSelf'], ['independentPeer','peer'], ['independentSelf','self']);
  for (const [a,b] of pairs) {
    const wins = results.filter(r => r[a].joint && !r[b].joint).map(r => r.id);
    const losses = results.filter(r => !r[a].joint && r[b].joint).map(r => r.id);
    matched[a+'Vs'+b] = { wins, losses };
  }
  return { counts, matched, uniqueCalls:receipts.length, uniqueTokens:receipts.reduce((s,r) => s+r.input+r.output,0) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const study = JSON.parse(await readFile(process.argv[2], 'utf8'));
  console.log(JSON.stringify(summarize(study, await cases(process.argv[3])), null, 2));
}
