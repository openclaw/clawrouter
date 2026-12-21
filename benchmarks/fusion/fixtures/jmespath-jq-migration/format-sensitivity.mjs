import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { select } from './score.mjs';

export function applySpan(score, candidate) {
  assert.equal(candidate.request, score.request);
  assert.equal(score.public.length, candidate.public.length);
  assert.equal(score.held.length, candidate.held.length);
  const lost = score.public.some((pass, i) => pass && !candidate.public[i]);
  const gained = score.public.some((pass, i) => !pass && candidate.public[i]);
  return gained && !lost ? { ...score, public: candidate.public, held: candidate.held } : score;
}

export async function compare(grades, spans) {
  assert.deepEqual(grades.seals, spans.seals);
  const remaining = new Map(spans.observations.map((s) => [s.id + '/' + s.arm, s]));
  assert.equal(remaining.size, spans.observations.length);
  const baseline = {}, routes = {};
  for (const arm of ['qwen', 'llama', 'gemma']) {
    baseline[arm] = {
      spans: 0,
      selected: 0,
      rawFull: 0,
      full: 0,
      held: 0,
      heldGains: [],
      heldLosses: [],
      fullGains: [],
      fullLosses: [],
    };
  }
  for (const arm of ['qwenBlind', 'llama', 'gemma']) {
    routes[arm] = {
      calls: 0,
      publicPass: 0,
      full: 0,
      held: 0,
      promptTokens: 0,
      outputTokens: 0,
      elapsedNs: 0,
      wins: [],
      losses: [],
    };
  }
  const full = (s) => s.public.every(Boolean) && s.held.every(Boolean);
  for (const { id, scores } of grades.rows) {
    const updated = { ...scores };
    for (const arm of Object.keys(scores)) {
      const key = id + '/' + arm, candidate = remaining.get(key);
      if (candidate) {
        updated[arm] = applySpan(scores[arm], candidate);
        remaining.delete(key);
      }
      if (!(arm in baseline)) continue;
      const raw = scores[arm], s = updated[arm], b = baseline[arm];
      b.spans += Number(Boolean(candidate));
      b.selected += Number(raw !== s);
      b.rawFull += Number(full(raw));
      b.full += Number(full(s));
      b.held += Number(s.held.every(Boolean));
      if (full(s) !== full(raw)) (full(s) ? b.fullGains : b.fullLosses).push(id);
      if (s.held.every(Boolean) !== raw.held.every(Boolean)) {
        (s.held.every(Boolean) ? b.heldGains : b.heldLosses).push(id);
      }
    }
    for (const [arm, route] of Object.entries(routes)) {
      const { selected, charged } = await select(updated, 4, arm);
      const s = updated[selected];
      route.calls += charged.length;
      route.publicPass += Number(s.public.every(Boolean));
      route.held += Number(s.held.every(Boolean));
      route.full += Number(full(s));
      for (const leg of charged) {
        for (const field of ['promptTokens', 'outputTokens', 'elapsedNs']) {
          route[field] += updated[leg][field];
        }
      }
      if (full(s) !== full(updated.qwen)) (full(s) ? route.wins : route.losses).push(id);
    }
  }
  assert.equal(remaining.size, 0);
  return { tasks: grades.rows.length, baseline, routes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
  console.log(JSON.stringify(await compare(read('grades.json'), read('span-observations.json')), null, 2));
}
