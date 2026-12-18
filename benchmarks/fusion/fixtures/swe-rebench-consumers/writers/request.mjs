import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGatewayTransport } from '../../../../../scripts/fusion-gateway-transport.mjs';

const [arm, source, inputs] = process.argv.slice(2);
const study = JSON.parse(readFileSync(new URL('./study.json', import.meta.url), 'utf8'));
const variant = study.results[arm];
if (!source || !inputs || variant?.kind !== 'model') {
  throw new Error('Usage: node request.mjs <directA|sameA|mixedA|mixedB|sameB|directB> <WTForms Git repo> <input directory>');
}
const hash = value => createHash('sha256').update(value).digest('hex');
const issue = readFileSync(join(inputs, 'statement.txt'), 'utf8');
assert.equal(hash(issue), study.issue_sha256);
const numbered = [];
const paths = Object.keys(study.source_sha256);
for (const path of paths) {
  const text = execFileSync('git', ['-C', source, 'show', study.base_commit + ':' + path], {encoding: 'utf8'});
  assert.equal(hash(text), study.source_sha256[path]);
  const lines = text.replace(/\n$/, '').split('\n');
  const spans = path.endsWith('/widgets/core.py') ? [[1,87],[151,205],[284,330]] : [[1,lines.length]];
  for (const [start, end] of spans) {
    numbered.push({path, numbered: lines.slice(start - 1, end).map((line, i) => (start + i) + ' | ' + line).join('\n')});
  }
}
const drafts = variant.drafts.map(id => {
  const diff = readFileSync(join(inputs, id + '.diff'), 'utf8');
  assert.equal(hash(diff), study.donor_inputs[id].patch_sha256);
  return diff.split(/(?=^diff --git )/m).filter(chunk => {
    const match = /^diff --git a\/(\S+) b\/(\S+)\n/.exec(chunk);
    return match && match[1] === match[2] && paths.includes(match[1]);
  }).join('');
});
const content = arm.endsWith('A') ? {issue, source: numbered, drafts} : {drafts, source: numbered, issue};
const body = {model: study.worker, messages: [{role:'system',content:study.worker_prompt},
  {role:'user',content:JSON.stringify(content)}], max_completion_tokens:4096, reasoning_effort:'medium'};
const prepared = createGatewayTransport({baseUrl:'https://offline.invalid',apiKey:'fixture',maxRequestBytes:64000}).prepare(body);
assert.equal(prepared.requestSha256, variant.request_sha256);
process.stdout.write(JSON.stringify(body) + '\n');
