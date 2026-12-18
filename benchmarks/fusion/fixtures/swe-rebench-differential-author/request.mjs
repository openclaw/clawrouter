import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [project, family, inputs] = process.argv.slice(2);
const study = JSON.parse(readFileSync(new URL('./study.json', import.meta.url)));
const author = JSON.parse(readFileSync(new URL('./author.json', import.meta.url)));
if (!['fromager', 'canvasapi'].includes(project) || !['mixed', 'same'].includes(family) || !inputs) {
  throw new Error('Usage: node request.mjs <fromager|canvasapi> <mixed|same> <input-directory>');
}

const data = study.projects[project];
const receipt = data.author[family];
const hash = text => createHash('sha256').update(text).digest('hex');
const issue = readFileSync(join(inputs, 'issue.txt'), 'utf8');
assert.equal(hash(issue), data.issue_sha256);
const prefix = project === 'fromager' ? 'src/fromager/' : 'canvasapi/';
const patches = receipt.order.map(({ arm, production_sha256 }) => {
  const raw = readFileSync(join(inputs, arm + '.diff'), 'utf8');
  assert.equal(hash(raw), data.proposals[arm].patch_sha256);
  const production = raw.split(/(?=^diff --git )/m).filter(block => block.startsWith('diff --git a/' + prefix)).join('');
  assert.equal(hash(production), production_sha256);
  return production;
});
const checks = data.inputs.slice(0, 2).map((input, i) => ({
  input, expected: author.baseline_expected[project][i], observed: receipt.order.map(({ arm }) => data.observations[arm][i]),
}));
// Bind the exact issue, anonymous production patches and baseline evidence to the real call.
const payload = { issue, input_schema: author.schemas[project], patches, existing_checks: checks };
const body = { model: receipt.model, messages: [
  { role: 'system', content: author.instruction }, { role: 'user', content: JSON.stringify(payload) },
], max_completion_tokens: author.max_completion_tokens, reasoning_effort: author.reasoning_effort };
const wire = JSON.stringify({ ...body, stream: false });
assert.equal(hash(wire), receipt.request_sha256);
process.stdout.write(wire);
