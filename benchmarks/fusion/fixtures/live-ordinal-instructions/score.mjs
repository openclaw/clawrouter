import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { reviewPendingChoicesByStrength } from '../../../../scripts/fusion-action-review.mjs';
import { requirementResultsFor } from './constraint.mjs';
import { choice, cohort, hash, labels, models, nativeRequest, smoke } from './cases.mjs';

const [root, receiptFile, expectedSeal] = process.argv.slice(2);
if (!root || !receiptFile || !/^[0-9a-f]{64}$/.test(expectedSeal ?? '')) {
  throw new Error('Usage: node score.mjs /path/to/LLMBar judgments.jsonl PREGRADING_SEAL');
}
const matrix = (await readFile(receiptFile, 'utf8')).trim().split('\n').map(l => JSON.parse(l));
assert.equal(hash(matrix), expectedSeal, 'receipts differ from pre-grading seal');
const blindCases = await cohort(root);
const verified = new Set();
const ledger = new Map();
for (const r of matrix) {
  assert.equal(Object.values(models).find(m => m.tag === r.model)?.digest, r.digest);
  assert.ok(r.order === 0 || r.order === 1);
  assert.ok(r.label === null || (r.done === 'stop' && labels.includes(r.label)));
  for (const field of ['promptTokens', 'outputTokens', 'totalNs', 'loadNs']) assert.ok(Number.isSafeInteger(r[field]) && r[field] >= 0);
  const key = JSON.stringify([r.model, r.subset, r.id, r.order]);
  assert.ok(!ledger.has(key), 'duplicate case or presentation');
  ledger.set(key, r);
}
assert.equal(matrix.filter(r => r.subset !== 'Smoke').length, blindCases.length * 4);
assert.equal(new Set(matrix.map(r => r.requestHash)).size, matrix.length);
const smokeCount = matrix.filter(r => r.subset === 'Smoke').length;

function read(item, tag, order) {
  const r = ledger.get(JSON.stringify([tag, item.subset, item.id, order]));
  assert.ok(r, 'missing native judgment');
  return r;
}
function solo(r) {
  if (r.label === null) return { index: null, status: 'unavailable', reads: [r] };
  if (r.label === 'insufficient') return { index: null, status: 'insufficient', reads: [r] };
  return { index: r.label.endsWith('A') ? r.order : 1 - r.order, status: 'selected', reads: [r] };
}
async function route(item, start, primary, peer, requirementResults) {
  const reads = [];
  const result = await reviewPendingChoicesByStrength({
    conversation: item.conversation, candidates: item.candidates, firstPresentedIndex: start, structuredOutput: true, reviewers: [primary, peer], requirementResults,
    complete(body) {
      const r = read(item, body.model, reads.length ? 1 - start : start);
      assert.equal(hash(body.messages), r.messagesHash, 'review input differs from the generated one');
      assert.equal(hash(nativeRequest(body)), r.requestHash, 'native request differs from receipt');
      verified.add(r.requestHash);
      reads.push(r);
      return r.label === null ? { choices: [] } : { choices: [choice(JSON.stringify({ choice: r.label }))] };
    },
  });
  assert.equal(result.calls, reads.length);
  if (reads.length === 0) assert.equal(result.basis, 'requirement');
  return { index: result.index, status: result.status, reads };
}

for (const { tag } of Object.values(models)) {
  assert.equal((await route(smoke, 0, tag, tag)).index, 0, 'weekday smoke failed');
  for (const item of blindCases) for (const start of [0, 1]) await route(item, start, tag, tag);
}
assert.equal(verified.size, matrix.length, 'extra receipts outside frozen inventory');
const cases = await cohort(root, true);
const bySubset = {}, aggregate = {}, decisionRows = [];
for (const item of cases) {
  const decisions = {};
  for (const [name, start] of [['assigned', item.start], ['opposite', 1 - item.start]]) {
    for (const [primary, { tag }] of Object.entries(models)) {
      const peer = primary === 'llama' ? 'qwen' : 'llama';
      const direct = solo(read(item, tag, start));
      const self = await route(item, start, tag, tag);
      const mixed = await route(item, start, tag, models[peer].tag);
      assert.equal(self.reads.length, mixed.reads.length);
      const checked = await route(item, start, tag, models[peer].tag, requirementResultsFor(item));
      for (const [kind, result] of Object.entries({ direct, self, mixed, checked })) {
        const arm = [name, primary, kind].join('_');
        decisions[arm] = result.index;
        const ok = result.index === item.gold;
        const counters = {
          cases: 1, correct: Number(ok), shortcuts: Number(result.reads.length === 0),
          incorrectShortcuts: Number(result.reads.length === 0 && !ok), unavailable: Number(result.status === 'unavailable'),
          insufficient: Number(result.status === 'insufficient'), calls: result.reads.length,
          winsVsSelf: Number(ok && self.index !== item.gold), lossesVsSelf: Number(!ok && self.index === item.gold),
          winsVsDirect: Number(ok && direct.index !== item.gold), lossesVsDirect: Number(!ok && direct.index === item.gold),
        };
        for (const field of ['promptTokens', 'outputTokens', 'totalNs', 'loadNs']) counters[field] = result.reads.reduce((sum, r) => sum + r[field], 0);
        for (const scores of [aggregate, bySubset[item.subset] ??= {}]) {
          const total = scores[arm] ??= {};
          for (const [k, v] of Object.entries(counters)) total[k] = (total[k] ?? 0) + v;
        }
      }
    }
  }
  decisionRows.push({ subset: item.subset, id: item.id, start: item.start, decisions });
}
const acquisition = {};
for (const r of matrix) {
  const phase = r.subset === 'Smoke' ? 'smoke' : 'cohort';
  const totals = (acquisition[phase] ??= {})[r.model] ??= { calls: 0, promptTokens: 0, outputTokens: 0, totalNs: 0, loadNs: 0 };
  totals.calls++;
  for (const field of ['promptTokens', 'outputTokens', 'totalNs', 'loadNs']) totals[field] += r[field];
}
console.log(JSON.stringify({ acquisition, receiptSeal: hash(matrix), uniqueNativeCalls: matrix.length, smokeCalls: smokeCount,
  decisionSeal: hash(decisionRows), bySubset, aggregate }, null, 2));
