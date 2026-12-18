import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { selectProbeCandidate } from '../../../../scripts/fusion-probe-selection.mjs';

const workers = ['opus', 'sol'];
const emptyPatch = createHash('sha256').digest('hex');
const statuses = new Set(['passed', 'assertion_failed', 'invalid']);

function repeated(observations) {
  if (!Array.isArray(observations) || observations.length !== 2 || observations.some(s => !statuses.has(s))) {
    throw new Error('invalid_probe_observations');
  }
  return observations[0] === observations[1] ? observations[0] : 'invalid';
}

export function choose(parent, primary, peer) {
  const checks = [parent, primary, peer];
  const [base, first, second] = checks.map(row => repeated(row.regression));
  const preservation = checks.map(row => repeated(row.preservation));
  if (preservation.some(s => s !== 'passed')) return { outcome: 'preservation_unconfirmed', selected: 'primary' };
  const decision = selectProbeCandidate(base, [first, second]);
  return { outcome: decision.outcome, selected: decision.index === 1 ? 'peer' : 'primary' };
}

export function selectPanel(rows) {
  const byIssue = new Map();
  for (const row of rows) {
    if (typeof row.issue !== 'string' || !row.issue.length) throw new Error('invalid_issue');
    if (row.model === 'parent') {
      if (row.draw !== null || row.patch !== null) throw new Error('invalid_parent');
    } else if (!workers.includes(row.model) || !Number.isInteger(row.draw) || row.draw < 0 || row.draw > 4
      || typeof row.patch !== 'string' || (row.patch !== 'null' && !/^[a-f0-9]{64}$/.test(row.patch))) {
      throw new Error('invalid_candidate');
    }
    const grid = byIssue.get(row.issue) ?? new Map();
    const key = row.model === 'parent' ? 'parent' : row.model + row.draw;
    if (grid.has(key)) throw new Error('duplicate_observation');
    grid.set(key, row);
    byIssue.set(row.issue, grid);
  }
  if (!byIssue.size) throw new Error('empty_panel');
  const choices = [];
  for (const [issue, grid] of byIssue) {
    if (grid.size !== 11) throw new Error('incomplete_issue');
    for (let draw = 0; draw < 5; draw++) {
      const primary = grid.get('opus' + draw), peerDraw = (draw + 1) % 5;
      for (const model of workers) {
        const peer = grid.get(model + peerDraw);
        const observed = choose(grid.get('parent'), primary, peer);
        const decision = observed.selected === 'peer' && (peer.patch === 'null' || peer.patch === emptyPatch)
          ? { outcome: 'missing_peer_patch', selected: 'primary' } : observed;
        choices.push({ issue, draw, arm: model === 'sol' ? 'mixed' : 'same', peerDraw,
          primarySha256: primary.patch, peerSha256: peer.patch, ...decision });
      }
    }
  }
  return choices;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2] ?? new URL('./observations.json', import.meta.url);
  const receipt = JSON.parse(readFileSync(path));
  const probe = readFileSync(new URL('./probe.py', import.meta.url));
  if (createHash('sha256').update(probe).digest('hex') !== receipt.probeSha256) throw new Error('probe_hash_mismatch');
  console.log(JSON.stringify(selectPanel(receipt.observations), null, 2));
}
