import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { priceBound } from './fusion-benchmark-accounting.mjs';
import { nativeModels } from './fusion-native-provider.mjs';

const fail = () => { throw new Error('invalid_trajectory_checkpoint'); };
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function checkpointSection(message) {
  if (message?.role !== 'user') fail();
  const content = message.content;
  const text = typeof content === 'string' ? content : Array.isArray(content)
    && content.length === 1 && content[0]?.type === 'input_text' && content[0].text;
  if (typeof text !== 'string') fail();
  let section;
  try { section = JSON.parse(text); } catch { fail(); }
  if (!section || typeof section !== 'object' || Array.isArray(section)) fail();
  return section;
}

function checkedWorkspace(input) {
  if (!Array.isArray(input) || input[0]?.role !== 'system' || typeof input[0].content !== 'string') fail();
  const state = {}, workspace = {}, files = [];
  for (const section of input.slice(1).map(checkpointSection)) {
    if (!section.workspace || typeof section.workspace !== 'object' || Array.isArray(section.workspace)) fail();
    for (const key of ['task', 'tools', 'history', 'segment']) {
      if (!Object.hasOwn(section, key)) continue;
      if (Object.hasOwn(state, key)) fail();
      state[key] = section[key];
    }
    for (const key of ['context', 'revision', 'publicCheck']) {
      if (!Object.hasOwn(section.workspace, key)) continue;
      if (Object.hasOwn(workspace, key)) fail();
      workspace[key] = section.workspace[key];
    }
    if (Object.hasOwn(section.workspace, 'files')) {
      if (!Array.isArray(section.workspace.files)) fail();
      files.push(...section.workspace.files);
    }
  }
  const { history, segment, tools, task } = state, { context, publicCheck, revision } = workspace;
  if (typeof task !== 'string' || !task.trim() || !Array.isArray(tools) || !tools.length
    || !Number.isSafeInteger(revision) || revision < 1 || !Array.isArray(context) || !files.length
    || !Array.isArray(segment) || segment.length || !Array.isArray(history)
    || typeof publicCheck?.passed !== 'boolean' || typeof publicCheck.feedback !== 'string') fail();
  const sources = [...context, ...files];
  if (sources.some(f => typeof f?.path !== 'string' || !f.path || typeof f.content !== 'string')
    || new Set(sources.map(f => f.path)).size !== sources.length) fail();
  const last = history.at(-1);
  if (last?.action?.type !== 'tool' || last.action.name !== 'run_tests'
    || last.observation?.passed !== publicCheck.passed
    || !(last.observation.feedback === publicCheck.feedback
      || last.observation.feedback === undefined && last.observation.feedbackRef === 'workspace.publicCheck.feedback')
    || !history.some(s => s?.action?.type === 'tool' && ['edit_source', 'edit_sources'].includes(s.action.name)
      && s.observation?.applied === true)) fail();
  return { revision, passed: publicCheck.passed, editableFiles: files.length };
}

const bodyKeys = new Set(['model', 'input', 'max_output_tokens', 'reasoning', 'service_tier', 'store', 'text', 'prompt_cache_options']);

export function prepareTrajectoryCheckpointPair(record, alternative) {
  const model = record?.model, body = record?.body;
  if (![model, alternative].every(id => typeof id === 'string' && Object.hasOwn(nativeModels, id) && nativeModels[id].provider === 'openai')
    || model === alternative) throw new Error('invalid_checkpoint_models');
  if (typeof record.id !== 'string' || !record.id || !body || body.model !== nativeModels[model].upstream
    || Object.keys(body).some(k => !bodyKeys.has(k)) || body.store !== false || body.service_tier !== 'default'
    || !Number.isSafeInteger(body.max_output_tokens) || body.max_output_tokens < 1 || body.max_output_tokens > 16384
    || body.text?.format?.name !== 'trajectory_action' || body.text.format.type !== 'json_schema'
    || body.text.format.strict !== true) fail();
  const checkpoint = checkedWorkspace(body.input);
  const { model: _upstream, ...settings } = body;
  const requests = [model, alternative].map((id, index) => ({
    id: record.id, arm: index ? 'alternative' : 'recorded', model: id,
    body: { ...structuredClone(body), model: nativeModels[id].upstream },
  }));
  const arms = requests.map(({ arm, model, body }) => {
    const price = nativeModels[model].price;
    const reservationMicros = priceBound(body, { ...price, input: Math.max(price.input, price.write) });
    return { arm, model, reservationMicros };
  });
  return { summary: { checkpoint, settingsSha256: hash(settings), arms,
    pairReservationMicros: arms[0].reservationMicros + arms[1].reservationMicros }, requests };
}

async function main(args) {
  if (![2, 4].includes(args.length) || args.length === 4 && args[2] !== '--write-requests') {
    throw new Error('usage: node scripts/fusion-trajectory-checkpoint-pair.mjs STAGE.json ALTERNATIVE [--write-requests NEW.json]');
  }
  const source = await readFile(args[0], 'utf8');
  let stage;
  try { stage = JSON.parse(source); } catch { fail(); }
  if (!Array.isArray(stage?.requests) || stage.requests.length !== 1) fail();
  const { requests, summary } = prepareTrajectoryCheckpointPair(stage.requests[0], args[1]);
  if (args.length === 4) await writeFile(args[3], JSON.stringify(requests) + '\n', { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify(summary));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
