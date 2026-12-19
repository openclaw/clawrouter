import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import templates from './fusion-prompts/llmbar-evidence.json' with { type: 'json' };

function text(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('expected nonblank ' + name);
  return value;
}

function candidates(pair) {
  if (!Array.isArray(pair?.candidates) || pair.candidates.length !== 2) throw new Error('expected two candidates');
  return pair.candidates.map(candidate => text(candidate, 'candidate'));
}

function render(stage, values) {
  // Interpolate only into existing message content. Values are never parsed as templates or roles.
  return templates[stage].map(({ role, content }) => ({
    role,
    content: content.replace(/\{(\w+)\}/g, (_, field) => text(values[field], field)).trim(),
  }));
}

export function prepareEvidence(instruction) {
  const values = { input: text(instruction, 'instruction') };
  return { checklist: render('checklist', values), reference: render('reference', values) };
}

export function compareWithEvidence(pair, evidence) {
  const [first, second] = candidates(pair);
  return render('comparison', {
    input: text(pair.instruction, 'instruction'), output_1: first, output_2: second,
    auxiliary_input_0: text(evidence?.checklist, 'checklist').trim(),
    auxiliary_input_1: text(evidence?.reference, 'reference').trim(),
  });
}

export function parseEvidenceChoice(completion) {
  if (typeof completion !== 'string') return null;
  const match = /^Output \(([ab])\)$/.exec(completion.trim());
  return match ? match[1].toUpperCase() : null;
}

export async function runEvidenceJudge(pair, invoke) {
  if (typeof invoke !== 'function') throw new Error('expected a model caller');
  const frozenPair = { instruction: text(pair?.instruction, 'instruction'), candidates: candidates(pair) };
  const inputs = prepareEvidence(frozenPair.instruction);
  const checklist = text(await invoke('checklist', inputs.checklist), 'checklist');
  const reference = text(await invoke('reference', inputs.reference), 'reference');
  const messages = compareWithEvidence(frozenPair, { checklist, reference });
  return parseEvidenceChoice(await invoke('comparison', messages));
}

const usage = 'node scripts/fusion-evidence-judge.mjs <prepare|compare|pick> <input.json>';
async function main(args) {
  if (args.length === 1 && args[0] === '--help') return usage;
  const [mode, path] = args;
  if (args.length !== 2 || !['prepare', 'compare', 'pick'].includes(mode)) throw new Error(usage);
  const input = JSON.parse(await readFile(path, 'utf8'));
  if (mode === 'prepare') return JSON.stringify(prepareEvidence(input.instruction));
  if (mode === 'compare') return JSON.stringify(compareWithEvidence(input, input));
  return JSON.stringify(parseEvidenceChoice(input.completion));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await main(process.argv.slice(2)));
  } catch (error) {
    // JSON syntax diagnostics may contain fragments of the input file.
    console.error(error instanceof SyntaxError ? 'invalid input JSON' : error.message);
    process.exitCode = 1;
  }
}
