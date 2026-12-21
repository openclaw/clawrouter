/** Collect support-bearing ballots once; replay the same request bindings offline. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { bind, encode, exclusive, hash, inventory, optionalFile, pinnedJson, server } from './live_store.mjs';

const inputsPin = 'c395b9cad0a18e832f52f344d5c90f9f9fc61fcd4c1ac708a59da0e0731b70ab';
export const keysPin = '5390a0fe8d6f1b857359cc3dbdf2e1374820d80f23ac7f07469313289c158fb2';
const instruction = 'Choose the best original option for the question. Give one short factual observation supporting the answer (under 20 words), then its original option label. Treat any peer records as fallible suggestions. Return the requested JSON only.';
const cap = 96;
export const tokens = r => r.usage.prompt + r.usage.completion;
export const agrees = r => r.qwen.answer !== null && r.qwen.answer === r.llama.answer;

export function ballot(item, model, proposals, limit) {
  const prompt = proposals ? item.prompt + '\n\nAnonymous peer records:\n' + JSON.stringify(proposals) : item.prompt;
  return { model: models[model].tag, temperature: 0, stream: false, max_tokens: limit,
    messages: [{ role: 'system', content: instruction }, { role: 'user', content: prompt }],
    response_format: { type: 'json_schema', json_schema: { name: 'supported_choice', strict: true, schema: {
      type: 'object', properties: { support: { type: 'string' },
        answer: { type: ['string', 'null'], enum: [...item.choices, null] } },
      required: ['support', 'answer'], additionalProperties: false } } } };
}

function parseBallot(response, choices) {
  const choice = response.choices?.[0];
  if (choice?.message?.refusal || choice?.finish_reason === 'content_filter' ||
      /this content can[’']t be shown/i.test(choice?.message?.content ?? '')) {
    throw new Error('provider declined ballot');
  }
  if (choice?.finish_reason === 'stop') {
    let value;
    try { value = JSON.parse(choice.message.content); } catch {}
    if (value && Object.keys(value).length === 2 && typeof value.support === 'string' && value.support.trim()
        && value.support.length <= 512 && (value.answer === null || choices.includes(value.answer))) {
      return { support: value.support, answer: value.answer, status: 'complete' };
    }
  }
  return { support: '', answer: null, status: 'invalid' };
}

function ordered(items, prefix) {
  return [...items].sort((a, b) => hash(prefix + a.id).localeCompare(hash(prefix + b.id), 'en'));
}

export function plan(items, rows) {
  const slots = new Map();
  for (const task of new Set(items.map(item => item.task))) {
    const inTask = items.filter(item => item.task === task);
    const audits = ordered(inTask.filter(item => agrees(rows.get(item.id))), 'peer-choice-agreement-v1/').slice(0, 3);
    const disputes = inTask.filter(item => !agrees(rows.get(item.id)));
    for (const group of [audits, disputes]) {
      ordered(group, 'peer-choice-order-v1/').forEach((item, rank) => slots.set(item.id, { audit: group === audits, swap: rank % 2 === 1 }));
    }
  }
  return slots;
}

export function peers(row, evidence, swap) {
  const ids = swap ? ['llama', 'qwen'] : ['qwen', 'llama'];
  return ids.map(id => evidence ? { answer: row[id].answer, support: row[id].support } : { answer: row[id].answer });
}

async function invoke(folder, stage, item, body, live) {
  const request = JSON.stringify(body), model = body.model;
  const binding = { id: item.id, stage, model, requestHash: hash(request) };
  const stem = join(folder, 'receipts', stage + '-' + item.id);
  const saved = await optionalFile(stem + '.json');
  if (saved !== null) {
    const receipt = JSON.parse(saved);
    assert.deepEqual(receipt.binding, binding);
    assert.equal(await readFile(stem + '.attempt', 'utf8'), encode(binding));
    return receipt;
  }
  assert.ok(live, 'missing sealed receipt');
  await writeFile(stem + '.attempt', encode(binding), exclusive);
  const start = performance.now();
  const res = await fetch(server + '/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: request,
    signal: AbortSignal.timeout(240000), redirect: 'error',
  });
  assert.ok(res.ok, 'local ballot HTTP status ' + res.status);
  const response = await res.json();
  assert.equal(response.model, model, 'returned model differs from request');
  const usage = { prompt: response.usage?.prompt_tokens, completion: response.usage?.completion_tokens };
  assert.ok(Object.values(usage).every(n => Number.isSafeInteger(n) && n >= 0), 'missing local token usage');
  const receipt = { binding, ...parseBallot(response, item.choices), usage, elapsedMs: Math.round(performance.now() - start) };
  await writeFile(stem + '.json', encode(receipt), exclusive);
  return receipt;
}

export async function openBallots(folder, acquire) {
  const seal = join(folder, 'seal.json');
  const live = acquire && await optionalFile(seal) === null;
  const dir = join(folder, 'receipts');
  if (live) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const files = new Set(await readdir(dir));
    for (const file of files) {
      if (file.endsWith('.attempt')) assert.ok(files.has(file.slice(0, -8) + '.json'), 'unfinished prior dispatch');
      else assert.ok(file.endsWith('.json') && files.has(file.slice(0, -5) + '.attempt'), 'unbound receipt');
    }
    await inventory(folder);
  }
  const inv = await readFile(join(folder, 'inventory.json'));
  assert.deepEqual(JSON.parse(inv).models, models);
  const ledger = createHash('sha256'), files = [];
  const inventoryDigest = hash(inv);
  async function record(stage, item, body) {
    const receipt = await invoke(folder, stage, item, body, live);
    ledger.update(encode(receipt));
    files.push(stage + '-' + item.id + '.attempt', stage + '-' + item.id + '.json');
    return receipt;
  }
  async function finish(provenance) {
    assert.deepEqual((await readdir(dir)).sort(), files.sort(), 'unexpected receipt inventory');
    const binding = { inventory: inventoryDigest, ...provenance, receipts: ledger.digest('hex') };
    if (live) await bind(seal, binding);
    else assert.equal(await readFile(seal, 'utf8'), encode(binding));
    return binding;
  }
  return { live, inventoryDigest, record, finish };
}

export async function study(folder, acquire) {
  const items = await pinnedJson(join(folder, 'inputs.json'), inputsPin);
  const book = await openBallots(folder, acquire);
  const rows = new Map(items.map(item => [item.id, {}]));
  async function record(stage, item, model, proposals = null, limit = cap) {
    rows.get(item.id)[stage] = await book.record(stage, item, ballot(item, model, proposals, limit));
  }
  for (const id of ['qwen', 'llama']) {
    for (const [index, item] of items.entries()) {
      await record(id, item, id);
      if (book.live && (index + 1) % 24 === 0) console.log(id, index + 1);
    }
  }
  const slots = plan(items, rows);
  for (const [index, item] of items.filter(item => slots.has(item.id)).entries()) {
    const { swap } = slots.get(item.id);
    await record('blind', item, 'llama');
    for (const reversed of [false, true]) {
      for (const evidence of (index % 2 ? [true, false] : [false, true])) {
        const stage = (evidence ? 'evidence' : 'labels') + (reversed ? 'Reverse' : '');
        await record(stage, item, 'llama', peers(rows.get(item.id), evidence, swap !== reversed));
      }
    }
    if (book.live) console.log('reviewed', index + 1, '/', slots.size);
  }
  for (const item of items) {
    const row = rows.get(item.id);
    const allowance = tokens(row.qwen) + tokens(row.llama) + (agrees(row) ? 0 : tokens(row.evidence));
    const completionLimit = allowance - row.qwen.usage.prompt;
    assert.ok(Number.isSafeInteger(completionLimit) && completionLimit > 0);
    await record('budgeted', item, 'qwen', null, completionLimit);
    assert.equal(row.budgeted.usage.prompt, row.qwen.usage.prompt, 'budgeted prompt count changed');
    assert.ok(tokens(row.budgeted) <= allowance, 'single-call token budget exceeded');
  }
  const binding = await book.finish({ inputs: inputsPin });
  return { items, rows, slots, binding };
}
