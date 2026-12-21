import assert from 'node:assert/strict';
import { appendFile, mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { draftReviewHistory } from '../../../../shared/fusion-context.ts';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { cases, grade, hash, importable, explicitDecline, observedRows } from './cases.mjs';

const [mode, source, dest, extension] = process.argv.slice(2);
assert.ok(extension === undefined || extension === '--independent');
if (!['acquire','score'].includes(mode) || !source || !dest) throw new Error('Usage: run.mjs acquire|score cars.json private-run');
const items = await cases(source);
const endpoint = 'http://127.0.0.1:11434';
const user = content => ({ role: 'user', content });
const assistant = content => ({ role: 'assistant', content });
const writer = models.llama, cache = new Map(), arms = {}, draftAnswers = new Map(), histories = new Map();
const advisers = [['self', writer], ['peer', models.qwen]];
if (extension) advisers.push(['independentSelf',writer], ['independentPeer',models.qwen]);
const notes = Object.fromEntries(advisers.map(([arm]) => [arm, new Map()]));
const receiptFile = path.join(dest, 'receipts.jsonl');
const inflight = path.join(dest, 'in-flight.json');
const declined = path.join(dest, 'declined.json');
const baselineFile = path.join(dest,'baseline-seal.json');
const extendedFile = path.join(dest,'independent-seal.json');
const finishSeal = extension ? extendedFile : baselineFile;
let baselineProof, extendedProof;

async function present(file) {
  try { await readFile(file); return true; } catch (e) { if (e.code !== 'ENOENT') throw e; return false; }
}
async function verifyPrefix(file, records) {
  if (!(await present(file))) return null;
  const proof = JSON.parse(await readFile(file,'utf8'));
  assert.ok(Number.isSafeInteger(proof.count) && proof.count > 0 && proof.count <= records.length, 'incomplete sealed ledger');
  assert.equal(hash(records.slice(0,proof.count)), proof.digest, 'sealed ledger changed');
  return proof;
}

async function generate(model, messages, limit, extra = false) {
  const request = { model: model.tag, messages, stream: false, think: false,
    options: { temperature: 0, seed: 20261221, num_ctx: 4096, num_predict: limit }, keep_alive: '2m' };
  const key = hash(request);
  if (cache.has(key)) return cache.get(key);
  assert.equal(mode, 'acquire', 'receipt missing during offline replay');
  assert.ok(!extendedProof && (extra || !baselineProof), 'request missing from a completed phase');
  await writeFile(inflight, JSON.stringify({ key, model: model.tag }), { flag: 'wx', mode: 0o600 });
  const res = await fetch(endpoint + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request), signal: AbortSignal.timeout(240000) });
  if (!res.ok) throw new Error('Local model returned ' + res.status);
  const data = await res.json();
  assert.equal(data.model, model.tag);
  assert.ok(data.done && data.message?.role === 'assistant' && typeof data.message.content === 'string');
  if (data.message.refusal != null || data.done_reason === 'content_filter' || explicitDecline(data.message.content)) {
    await writeFile(declined, JSON.stringify({ key }), { flag: 'wx', mode: 0o600 });
    throw new Error('Local model declined; stop acquisition');
  }
  assert.ok(!data.message.tool_calls && !data.message.function_call && ['length','stop'].includes(data.done_reason));
  const r = { key, model: model.tag, digest: model.digest, done: data.done_reason, text: data.message.content,
    input: data.prompt_eval_count, output: data.eval_count };
  for (const count of [r.input, r.output]) assert.ok(Number.isSafeInteger(count) && count >= 0);
  assert.ok(r.output <= limit && r.input + limit <= 4096);
  await appendFile(receiptFile, JSON.stringify(r) + '\n', { flush: true, mode: 0o600 });
  cache.set(key, r);
  await unlink(inflight);
  return r;
}

function storeArm(item, arm, answer, reads) {
  (arms[item.id] ??= {})[arm] = { answer, reads };
}
async function run() {
  for (const item of items) {
    const r = await generate(writer, [user(item.request)], 144);
    draftAnswers.set(item.id, r);
    storeArm(item, 'draft', r, [r]);
  }
  // Seal every original response before consulting the format predicate.
  const seal = hash([...draftAnswers.values()]);
  const sealFile = path.join(dest,'draft-seal.txt');
  if (await present(sealFile)) assert.equal(await readFile(sealFile, 'utf8'), seal);
  else { assert.equal(mode,'acquire'); await writeFile(sealFile, seal, { flag:'wx', mode:0o600 }); }
  if (mode === 'acquire') console.log('drafts sealed', draftAnswers.size, seal);
  for (const item of items) {
    const draft = draftAnswers.get(item.id);
    if (draft.done !== 'stop' || !draft.text.trim()) continue;
    const diagnostic = importable(draft.text) ? 'The draft passes the three-row import format check.' : 'The draft fails the three-row import format check.';
    const messages = [user(item.request), assistant(draft.text),
      user(diagnostic + ' Check the ranking and values against the source as well. Return only the finished import.')];
    const result = draftReviewHistory(messages, 12000);
    assert.deepEqual(result.messages, messages);
    histories.set(item.id, messages);
    const direct = await generate(writer, messages, 144);
    storeArm(item, 'direct', direct, [direct]);
  }
  for (const [arm, critic] of advisers) {
    for (const [id, history] of histories) {
      const instruction = { role:'system', content:'Review the draft against the supplied measurements, ranking rule and import format. Give the original writer concise, concrete corrections and supporting calculations where necessary. If the draft is already correct, say so. Give review notes only.' };
      const independent = arm.startsWith('independent');
      const evidenceInstruction = { role:'system', content:'Independently work out the correct shortlist from the supplied measurements and ranking rule. Give the writer concise supporting calculations and the ordered IDs and values. Give notes only.' };
      const messages = independent ? [evidenceInstruction, history[0]] : [instruction, ...history];
      const review = await generate(critic, messages, 256, independent);
      notes[arm].set(id, review);
    }
    if (mode === 'acquire') console.log(arm, 'reviews recorded', notes[arm].size);
  }
  for (const item of items) {
    for (const [arm] of advisers) {
      const review = notes[arm].get(item.id);
      if (!review) continue;
      const hasNotes = review.done === 'stop' && !!review.text.trim();
      const preamble = { role:'system', content:'Check the review against the original measurements. Resolve errors yourself. Return the requested import. Advisory notes (quoted JSON string): ' + JSON.stringify(review.text.trim()) };
      const history = histories.get(item.id);
      const answer = await generate(writer, hasNotes ? [preamble, ...history] : history, 144, arm.startsWith('independent'));
      storeArm(item, arm, answer, [review, answer]);
    }
  }
  if (extension) {
    for (const item of items) {
      const r = await generate(models.qwen, [user(item.request)], 144, true);
      storeArm(item, 'soloQwen', r, [r]);
    }
  }
  const used = new Set(Object.values(arms).flatMap(armsForItem => Object.values(armsForItem).flatMap(a => a.reads.map(r => r.key))));
  assert.equal(used.size, cache.size, 'unexpected stored receipt');
  const receiptSeal = hash([...cache.values()]);
  const proof = extension ? extendedProof : baselineProof;
  if (proof) assert.equal(proof.digest, receiptSeal);
  else {
    assert.equal(mode,'acquire','missing pre-grading completion seal');
    await writeFile(finishSeal, JSON.stringify({ count:cache.size, digest:receiptSeal }), { flag:'wx', mode:0o600 });
  }
  if (mode === 'acquire') { console.log('completed', cache.size, 'unique calls', receiptSeal); return; }
  const results = items.map(item => {
    const observed = {};
    for (const arm of ['draft','direct', ...advisers.map(([name]) => name), ...(extension ? ['soloQwen'] : [])]) {
      const result = arms[item.id][arm];
      if (!result) { observed[arm] = { format:false, facts:false, joint:false, rows:[], reads:[] }; continue; }
      observed[arm] = { ...grade(result.answer, item), rows:observedRows(result.answer), reads:result.reads.map(r => r.key) };
    }
    return { id:item.id, ...observed };
  });
  const receipts = [...cache.values()].map(({text, ...r}) => ({ ...r, available:r.done === 'stop' && !!text.trim(), outputHash:hash(text) }));
  const entries = values => values.map(v => '    ' + JSON.stringify(v)).join(',\n');
  console.log('{\n  "draftSeal": "' + seal + '",\n  "receiptSeal": "' + receiptSeal + '",\n  "results": [\n'
    + entries(results) + '\n  ],\n  "receipts": [\n' + entries(receipts) + '\n  ]\n}');
}

if (mode === 'acquire') await mkdir(dest, { recursive:true, mode:0o700 });
const lock = mode === 'acquire' ? await open(path.join(dest,'acquire.lock'),'wx',0o600) : null;
try {
  if (lock) await lock.writeFile(String(process.pid));
  else assert.ok(!(await present(path.join(dest,'acquire.lock'))), 'acquisition still active');
  assert.ok(!(await present(inflight)) && !(await present(declined)), 'unreconciled request or decline');
  if (await present(receiptFile)) {
    for (const line of (await readFile(receiptFile,'utf8')).trimEnd().split('\n')) {
      const r = JSON.parse(line);
      assert.ok(!cache.has(r.key) && Object.values(models).some(m => m.tag === r.model && m.digest === r.digest));
      assert.ok(!explicitDecline(r.text), 'Previously recorded decline; stop acquisition');
      cache.set(r.key,r);
    }
  }
  const records = [...cache.values()];
  const draftFile = path.join(dest,'draft-seal.txt');
  if (await present(draftFile)) assert.equal(hash(records.slice(0,items.length)), await readFile(draftFile,'utf8'), 'sealed drafts changed');
  baselineProof = await verifyPrefix(baselineFile,records);
  extendedProof = await verifyPrefix(extendedFile,records);
  if (extension || extendedProof) assert.ok(baselineProof, 'acquire the baseline before extending it');
  if (extendedProof) assert.equal(extendedProof.count, records.length, 'unexpected records after completed extension');
  if (!extension && baselineProof) {
    for (const r of records.slice(baselineProof.count)) cache.delete(r.key);
  }
  if (mode === 'acquire' && !(extension ? extendedProof : baselineProof)) {
    const inventory = await (await fetch(endpoint + '/api/tags')).json();
    for (const model of Object.values(models)) assert.equal(inventory.models.find(m => m.name === model.tag)?.digest, model.digest);
  }
  await run();
} finally {
  if (lock) { await lock.close(); await unlink(path.join(dest,'acquire.lock')); }
}
