/** Acquire local fixed-choice answers once, then replay the exact wire requests offline. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runFusionVote } from '../../../../scripts/run-fusion-vote.mjs';
import { models } from '../live-ordinal-instructions/cases.mjs';

export const inputsDigest = 'd352b475a58861b2294780edb21e14a26f4091494a35c952e753e6f19f4bfd74';
export const keysDigest = '30a553de8b9eaa34f700033a531c6882b29df0f433c8fb24cd47ea539928e426';
const instruction = 'Compare the allowed options against the question. Check the most plausible alternative before choosing your final answer.';
const server = 'http://127.0.0.1:11434';
const config = { endpoint: server + '/v1/chat/completions', apiKey: 'ollama', deadlineMs: 240000, requestTimeoutMs: 210000 };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const exclusive = { flag: 'wx', mode: 0o600, flush: true };
const encode = data => JSON.stringify(data) + '\n';

export async function pinnedJson(path, digest) {
  const bytes = await readFile(path);
  assert.equal(hash(bytes), digest, 'input checksum mismatch');
  return JSON.parse(bytes);
}

function worker(id, priority) {
  return { id, model: models[id === 'qwen' ? 'qwen' : 'llama'].tag, priority, weight: 1,
    ...(id === 'review' && { instruction }) };
}

async function optionalFile(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function bind(path, value) {
  const expected = encode(value);
  const saved = await optionalFile(path);
  if (saved === null) await writeFile(path, expected, exclusive);
  else assert.equal(saved, expected, 'existing study binding differs');
}

function recordedResponse(receipt) {
  const { answer, usage } = receipt;
  return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ answer }) } }],
    usage: { prompt_tokens: usage.promptTokens, completion_tokens: usage.completionTokens } });
}

async function single(folder, item, id, acquire) {
  const stem = join(folder, 'receipts', id + '-' + item.id);
  const saved = await optionalFile(stem + '.json');
  const receipt = saved === null ? null : JSON.parse(saved);
  const member = worker(id, 0);
  const start = performance.now();
  let bodyHash;
  const result = await runFusionVote({ version: 1, choices: item.choices, prompt: item.prompt, workers: [member] }, {
    ...config, fetcher: async (url, request) => {
      bodyHash = hash(request.body);
      const binding = { id, caseId: item.id, model: member.model, bodyHash };
      if (receipt) {
        assert.equal(await readFile(stem + '.attempt', 'utf8'), encode(binding));
        for (const [key, value] of Object.entries(binding)) assert.equal(receipt[key], value);
        return recordedResponse(receipt);
      }
      assert.ok(acquire, 'missing sealed receipt');
      // An interrupted dispatch leaves its exclusive reservation for reconciliation.
      await writeFile(stem + '.attempt', encode(binding), exclusive);
      return fetch(url, request);
    },
  });
  assert.equal(result.status, 'ok', id + '/' + item.id + ' ' + (result.error ?? ''));
  assert.equal(result.calls.length, 1);
  assert.ok(result.usageComplete);
  if (receipt) return receipt;
  const fresh = { id, caseId: item.id, model: member.model, bodyHash, answer: result.answer,
    usage: result.calls[0].usage, elapsedMs: Math.round(performance.now() - start) };
  await writeFile(stem + '.json', encode(fresh), exclusive);
  return fresh;
}

export async function replayPanel(item, row, last) {
  const ids = ['qwen', 'llama', last];
  let used = 0;
  const result = await runFusionVote({ version: 1, prompt: item.prompt, choices: item.choices,
    workers: ids.map((id, i) => worker(id, [1, 2, 0][i])) }, {
    ...config, fetcher: async (_, request) => {
      const receipt = row[ids[used++]];
      assert.equal(hash(request.body), receipt.bodyHash);
      return recordedResponse(receipt);
    },
  });
  assert.equal(result.status, 'ok');
  assert.equal(used, agreed(row) ? 2 : 3);
  return { answer: result.answer, calls: ids.slice(0, used) };
}

const agreed = row => row.qwen.answer !== null && row.qwen.answer === row.llama.answer;

async function inventory(folder) {
  const [tags, version] = await Promise.all(['/api/tags', '/api/version'].map(async path => {
    const res = await fetch(server + path, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    assert.ok(res.ok);
    return res.json();
  }));
  for (const { tag, digest } of Object.values(models)) {
    assert.equal(tags.models.find(row => row.name === tag)?.digest, digest, 'local model missing or changed');
  }
  await bind(join(folder, 'inventory.json'), { models, version: version.version });
}

export async function runStudy(folder, acquire) {
  const inputs = await pinnedJson(join(folder, 'inputs.json'), inputsDigest);
  const seal = join(folder, 'seal.json');
  if (await optionalFile(seal) !== null) acquire = false;
  if (acquire) {
    await inventory(folder);
    await mkdir(join(folder, 'receipts'), { recursive: true, mode: 0o700 });
  }
  const inventoryBytes = await readFile(join(folder, 'inventory.json'));
  assert.deepEqual(JSON.parse(inventoryBytes).models, models);
  const rows = inputs.map(() => ({}));
  const ledger = createHash('sha256');
  const expectedFiles = [];
  for (const id of ['qwen', 'llama', 'review', 'repeat']) {
    let n = 0;
    for (const [i, item] of inputs.entries()) {
      if (id === 'repeat' && agreed(rows[i])) continue;
      const receipt = await single(folder, item, id, acquire);
      rows[i][id] = receipt;
      const stem = id + '-' + item.id;
      expectedFiles.push(stem + '.json', stem + '.attempt');
      ledger.update(encode(receipt));
      n++;
      if (acquire && n % 20 === 0) console.log(id, n);
    }
    if (acquire) console.log(id, 'complete', n);
  }
  assert.deepEqual((await readdir(join(folder, 'receipts'))).sort(), expectedFiles.sort(), 'unexpected receipt inventory');
  const binding = { inventory: hash(inventoryBytes), inputs: inputsDigest, receipts: ledger.digest('hex') };
  if (acquire) await bind(seal, binding);
  else assert.equal(await readFile(seal, 'utf8'), encode(binding));
  return { inputs, rows, binding };
}
