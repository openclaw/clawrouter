import assert from 'node:assert/strict';
import { appendFile, mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { reviewPendingChoicesByStrength } from '../../../../scripts/fusion-action-review.mjs';
import { choice, cohort, hash, models, nativeRequest, smoke } from './cases.mjs';

const [root, destination] = process.argv.slice(2);
if (!root || !destination) throw new Error('Usage: node acquire.mjs /path/to/LLMBar /path/to/private-run');
const cases = await cohort(root);
await mkdir(destination, { recursive: true, mode: 0o700 });
const output = path.join(destination, 'judgments.jsonl'), lock = path.join(destination, 'acquire.lock');
const endpoint = 'http://127.0.0.1:11434';
const inventory = await (await fetch(endpoint + '/api/tags')).json();
for (const { tag, digest } of Object.values(models)) assert.equal(inventory.models.find(m => m.name === tag)?.digest, digest);
const cache = new Map();

async function runCase(item, firstPresentedIndex, model) {
  return reviewPendingChoicesByStrength({ ...item, firstPresentedIndex, structuredOutput: true, reviewers: [model.tag, model.tag],
    async complete(body) {
      const displayed = JSON.parse(body.messages[1].content);
      const order = item.candidates.findIndex(c => c.message.content === displayed.A.text);
      assert.ok(order >= 0 && displayed.B.text === item.candidates[1 - order].message.content);
      const request = nativeRequest(body);
      const requestHash = hash(request);
      let r = cache.get(requestHash);
      if (!r) {
        const inFlight = path.join(destination, 'in-flight.json');
        await writeFile(inFlight, JSON.stringify({ requestHash, model: model.tag, subset: item.subset, id: item.id, order }), { flag: 'wx', mode: 0o600 });
        const res = await fetch(endpoint + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request), signal: AbortSignal.timeout(240000) });
        if (!res.ok) throw new Error('Local model returned HTTP ' + res.status);
        const data = await res.json();
        assert.equal(data.model, model.tag);
        if (!data.done || data.message?.role !== 'assistant') throw new Error('Incomplete local model receipt');
        const content = data.message.content;
        const refused = data.message.refusal != null || data.done_reason === 'content_filter' || content === "This content can't be shown";
        if (refused) {
          await writeFile(path.join(destination, 'declined.json'), JSON.stringify({ requestHash, model: model.tag, subset: item.subset, id: item.id, order }),
            { flag: 'wx', mode: 0o600 });
          await unlink(inFlight);
          throw new Error('Local reviewer declined; stop acquisition');
        }
        const unexpectedCall = data.message.tool_calls != null || data.message.function_call != null;
        const strict = typeof content === 'string' && /^\s*\{\s*"choice"\s*:\s*"(?:strong_[AB]|slight_[AB]|insufficient)"\s*\}\s*$/u.test(content);
        for (const field of ['prompt_eval_count', 'eval_count', 'total_duration', 'load_duration']) {
          assert.ok(Number.isSafeInteger(data[field]) && data[field] >= 0);
        }
        r = { subset: item.subset, id: item.id, order, model: model.tag, digest: model.digest, requestHash,
          messagesHash: hash(body.messages), done: data.done_reason, label: !unexpectedCall && strict && data.done_reason === 'stop' ? JSON.parse(content).choice : null,
          promptTokens: data.prompt_eval_count, outputTokens: data.eval_count, totalNs: data.total_duration, loadNs: data.load_duration };
        await appendFile(output, JSON.stringify(r) + '\n', { mode: 0o600, flush: true });
        cache.set(requestHash, r);
        await unlink(inFlight);
      }
      assert.equal(r.digest, model.digest);
      assert.equal(r.order, order);
      return r.label === null ? { choices: [] } : { choices: [choice(JSON.stringify({ choice: r.label }))] };
    },
  });
}

const handle = await open(lock, 'wx', 0o600);
try {
  await handle.writeFile(String(process.pid));
  try {
    await readFile(path.join(destination, 'declined.json'));
    throw new Error('Recorded reviewer decline; stop acquisition');
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  try {
    for (const line of (await readFile(output, 'utf8')).trim().split('\n').filter(Boolean)) {
      const r = JSON.parse(line);
      assert.ok(!cache.has(r.requestHash), 'duplicated receipt');
      if (r.declined) throw new Error('Recorded reviewer decline; stop acquisition');
      cache.set(r.requestHash, r);
    }
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const model of Object.values(models)) {
    const checked = await runCase(smoke, 0, model);
    assert.equal(checked.index, 0, 'ungraded weekday smoke failed');
    console.log(model.tag, 'passed smoke');
    let completed = 0;
    for (const item of cases) {
      await runCase(item, item.start, model);
      await runCase(item, 1 - item.start, model);
      if (++completed % 8 === 0) console.log(model.tag, completed + '/' + cases.length, 'pairs');
    }
  }
  console.log('sealed', hash([...cache.values()]), cache.size, 'unique receipts');
} finally {
  await handle.close();
  await unlink(lock);
}
