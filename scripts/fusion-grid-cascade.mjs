import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const usage = 'node scripts/fusion-grid-cascade.mjs plan LEADS.jsonl\n' +
  'node scripts/fusion-grid-cascade.mjs apply LEADS.jsonl PEERS.jsonl';

function validGrid(value) {
  if (!Array.isArray(value) || !value.length || value.length > 30) return false;
  const width = value[0]?.length;
  if (!Number.isInteger(width) || width < 1 || width > 30) return false;
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== width) return false;
    for (const cell of row) {
      if (!Number.isInteger(cell) || cell < 0 || cell > 9) return false;
    }
  }
  return true;
}

function records(rows) {
  const byId = new Map();
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id.trim() || byId.has(row.id)) {
      throw new Error('missing or duplicate request id');
    }
    const { id, slots, boards } = row;
    if (!Array.isArray(slots) || !slots.length || new Set(slots).size !== slots.length ||
        !Array.from(slots).every(slot => typeof slot === 'string' && slot.trim())) {
      throw new Error('expected distinct nonempty slot names for ' + id);
    }
    if (!Object.hasOwn(row, 'boards')) throw new Error('missing response for ' + id);
    const aligned = Array.isArray(boards) && boards.length === slots.length;
    const parsed = slots.map((_, i) => aligned && validGrid(boards[i]) ? boards[i] : null);
    byId.set(id, { id, slots, parsed });
  }
  return byId;
}

export function planGridFallback(leads) {
  const pending = [];
  for (const { id, slots, parsed } of records(leads).values()) {
    const missing = slots.filter((_, i) => parsed[i] === null);
    if (missing.length) pending.push({ id, slots, missing });
  }
  return pending;
}

export function applyGridFallback(leads, peers) {
  const available = records(peers);
  const output = [];
  for (const { id, slots, parsed } of records(leads).values()) {
    const needsPeer = parsed.includes(null);
    const peer = available.get(id);
    if (needsPeer && !peer) throw new Error('missing peer response for ' + id);
    if (peer) {
      if (!needsPeer) throw new Error('unexpected peer response for ' + id);
      if (peer.slots.length !== slots.length || peer.slots.some((name, i) => name !== slots[i])) {
        throw new Error('peer slot order differs for ' + id);
      }
      available.delete(id);
    }
    const boards = peer ? parsed.map((board, i) => board ?? peer.parsed[i]) : parsed;
    output.push({ id, slots, boards, responses_used: needsPeer ? 2 : 1 });
  }
  if (available.size) throw new Error('peer response for an unknown request');
  return output;
}

function parseRow(line) {
  return JSON.parse(line, (_key, value, context) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 9) return value;
    const mantissa = context.source.split(/[eE]/, 1)[0];
    const significant = mantissa.replace(/[-.]/g, '').replace(/^0+|0+$/g, '');
    return significant === (value === 0 ? '' : String(value)) ? value : null;
  });
}

async function readRows(path) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path));
  return text.split('\n').filter(line => line.trim()).map(parseRow);
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return usage + '\n';
  const [mode, leads, peers] = args;
  if (mode === 'plan' && args.length === 2) return JSON.stringify(planGridFallback(await readRows(leads))) + '\n';
  if (mode !== 'apply' || args.length !== 3) throw new Error(usage);
  const outcomes = applyGridFallback(await readRows(leads), await readRows(peers));
  return outcomes.map(row => JSON.stringify(row) + '\n').join('');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
