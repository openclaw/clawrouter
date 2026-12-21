import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runExactVote } from '../../../../scripts/fusion-exact-vote.mjs';

const anchor = 'mixtral-8x22b-instruct-v0.1';
const peer = 'palmyra-creative-122b';
const referee = 'deepseek-r1_think';
const secondView = anchor + '_think';

async function vote(row, models, thirdPriority, earlyStop = true) {
  const workers = models.map((id, i) => ({
    id,
    priority: thirdPriority ? (i + 1) % 3 : i,
    weight: 1,
  }));
  const result = await runExactVote(
    { version: 1, choices: row.choices, workers },
    model => row.arms[model].answer,
    { earlyStop },
  );
  return { answer: result.answer, used: result.called };
}

function replaceOnAmbiguity(row, alternate) {
  const first = row.arms[anchor];
  if (first.answer !== null && !first.multiple) return { answer: first.answer, used: [anchor] };
  return { answer: row.arms[alternate].answer ?? first.answer, used: [anchor, alternate] };
}

const rows = JSON.parse(readFileSync(0, 'utf8'));
const output = [];
for (const row of rows) {
  const models = [anchor, peer, referee];
  const routes = Object.fromEntries(Object.entries(row.arms).map(([id, response]) => [
    id, { answer: response.answer, used: [id] },
  ]));
  routes.peer_referee = await vote(row, models, true);
  routes.same_family_referee = await vote(row, [anchor, peer, secondView], true);
  routes.first_priority = await vote(row, models, false);
  routes.same_family_first_pair = await vote(row, [anchor, secondView, referee], true);
  routes.full_vote = await vote(row, models, true, false);
  routes.ambiguity_peer = replaceOnAmbiguity(row, referee);
  routes.ambiguity_second_view = replaceOnAmbiguity(row, secondView);
  assert.deepEqual(routes.peer_referee.used.slice(0, 2), [anchor, peer]);
  assert.equal(routes.peer_referee.used.length, routes.same_family_referee.used.length);
  assert.equal(routes.peer_referee.answer, routes.full_vote.answer);
  output.push({ id: row.id, routes });
}
process.stdout.write(JSON.stringify(output));
