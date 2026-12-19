import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [stageName, arm, checkout] = process.argv.slice(2);
const requests = JSON.parse(readFileSync(new URL('./requests.json', import.meta.url)));
const stage = requests.stages[stageName];
const receipt = stage?.calls[arm];
if (!receipt || !checkout) throw new Error('Usage: node request.mjs <stage> <arm> <anchor-checkout>');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const {issue} = JSON.parse(readFileSync(new URL('./anchor.json', import.meta.url)));
assert.equal(hash(issue), requests.issue_sha256);
const spans = receipt.expanded ? [...stage.source, ...stage.additional] : stage.source;
const source = spans.map(({path, start, lines, sha256}) => {
  const contents = readFileSync(join(checkout, path), 'utf8');
  const slice = (contents.match(/[^\n]*\n|[^\n]+$/g) ?? []).slice(start - 1, start - 1 + lines).join('');
  assert.equal(hash(slice), sha256);
  return {path, numbered: slice.trimEnd().split('\n').map((line, i) => (start + i) + ' | ' + line).join('\n')};
});
const input = {issue, source};
if (receipt.observed) input.observed = stage.witness;
if (receipt.review) input.review = stage.reviews[receipt.review];
const body = {
  model: receipt.model,
  messages: [{role: 'system', content: stage.instructions[receipt.role]}, {role: 'user', content: JSON.stringify(input)}],
  max_completion_tokens: receipt.output_tokens,
};
if (receipt.reasoning_effort) body.reasoning_effort = receipt.reasoning_effort;
const wire = JSON.stringify({...body, stream: false});
assert.equal(hash(wire), receipt.sha256);
process.stdout.write(wire);
