import { readFile } from 'node:fs/promises';

const usage = [
  'node scripts/fusion-swe-patch-fallback.mjs plan <primary.jsonl>',
  'node scripts/fusion-swe-patch-fallback.mjs apply <primary.jsonl> <fallback.jsonl> <run-name>',
].join('\n');

async function readPredictions(file) {
  const rows = new Map();
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(file)).split('\n');
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line, (_key, value, context) =>
        typeof value === 'number' ? JSON.rawJSON(context.source) : value);
    } catch {
      throw new Error('invalid prediction JSON on line ' + (index + 1));
    }
    if (typeof row?.instance_id !== 'string' || !row.instance_id.trim()
      || !(typeof row.model_patch === 'string' || row.model_patch === null)) {
      throw new Error('invalid prediction fields on line ' + (index + 1));
    }
    if (rows.has(row.instance_id)) throw new Error('duplicate prediction on line ' + (index + 1));
    rows.set(row.instance_id, row);
  }
  return rows;
}

function needsFallback(row) {
  return row.model_patch === '' || row.model_patch === null;
}

async function main(args) {
  const [mode, primaryPath, fallbackPath, runName] = args;
  if (mode === '--help' && args.length === 1) return usage + '\n';
  if (mode === 'plan' && args.length === 2) {
    const primary = await readPredictions(primaryPath);
    const ids = [...primary.values()].filter(needsFallback).map(row => row.instance_id);
    return JSON.stringify(ids) + '\n';
  }
  if (mode !== 'apply' || args.length !== 4 || !runName.trim()) throw new Error(usage);
  const primary = await readPredictions(primaryPath);
  const fallback = await readPredictions(fallbackPath);
  const lines = [];
  for (const row of primary.values()) {
    const selected = needsFallback(row) ? fallback.get(row.instance_id) : row;
    if (!selected) throw new Error('missing fallback prediction for ' + JSON.stringify(row.instance_id));
    lines.push(JSON.stringify({ ...selected, model_name_or_path: runName }));
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}

try {
  process.stdout.write(await main(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
