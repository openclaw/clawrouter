import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {applyAnchoredEdits} from '../../../../scripts/fusion-anchored-edits.mjs';
import {hiddenCases, qualify} from './panel.mjs';
import {evaluate, hash, sourceAt} from './runner.mjs';

const models = ['sol','astra'];
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const passes = verdicts => Object.values(verdicts).every(Boolean);

function treeHash(root) {
  const files = [];
  function walk(dir) {
    for (const entry of readdirSync(join(root, dir), {withFileTypes: true})) {
      const name = dir ? dir + '/' + entry.name : entry.name;
      if (entry.isDirectory()) walk(name);
      else { assert.ok(entry.isFile()); files.push(name); }
    }
  }
  walk('');
  return hash(files.sort().map(name => name + '\0' + hash(readFileSync(join(root, name))) + '\n').join(''));
}

function inputKey(task, c) {
  return JSON.stringify(task === 'merge' ? [c.entry, c.kind, c.custom] : [c.format, c.values, c.indirect]);
}

function choose(rows, votes) {
  return [...rows].sort((a,b) => votes[b.who] - votes[a.who] || a.costMicros - b.costMicros ||
    a.who.localeCompare(b.who))[0]?.who ?? null;
}

export function measure(study, exportsDir, modules) {
  assert.equal(JSON.parse(readFileSync(join(modules, 'tape/package.json'))).version, '5.7.5');
  const used = new Set(), results = {};
  for (const [task, meta] of Object.entries(study.tasks)) {
    const root = join(exportsDir, meta.parent), reference = join(exportsDir, meta.reference);
    assert.equal(treeHash(root), meta.parentTree);
    const original = sourceAt(root, meta.sourceHash);
    const call = (role, who) => {
      const id = [task,role,who].join('-'), row = study.calls[id];
      assert.equal(row.id, id); assert.equal(row.who, who); assert.equal(row.role, role);
      for (const n of [row.costMicros,row.inputTokens,row.outputTokens]) assert.ok(Number.isSafeInteger(n) && n > 0);
      used.add(id);
      return row;
    };
    const authors = models.map(m => call('author', m));
    const drafts = models.map(m => call('draft', m));
    const panels = authors.map(a => {
      if (a.invalid || a.disposition !== 'complete') return [];
      const cases = qualify(task, a.proposals);
      assert.deepEqual(cases, a.qualified);
      return cases;
    });
    const publicCases = panels.flat();
    const outputs = {};
    for (const d of drafts) {
      if (d.invalid || d.disposition !== 'complete') continue;
      const files = [{path: 'index.js', content: original}];
      const updated = d.edits.length ? applyAnchoredEdits({editPaths: ['index.js']}, files,
        {'index.js': meta.sourceHash}, d.edits, {relocateUniqueSearch: true}) : files;
      const source = updated[0].content;
      assert.equal(hash(source), d.sha256);
      const run = (suites,cases) => evaluate({root, source, task, suites, cases, modules});
      const first = run(meta.suites, []), second = run(meta.suites, []);
      const originalPass = passes(first.verdicts) && passes(second.verdicts);
      const evidence = panels.map(cases => {
        const a = run([], cases).observed, b = run([], cases).observed;
        return {observed:a, stable:Array.isArray(a) && equal(a,b)};
      });
      outputs[d.who] = {source, first, eligible:originalPass, evidence};
    }
    const eligible = drafts.filter(d => outputs[d.who]?.eligible);
    const pairCost = drafts.reduce((sum,d) => sum + d.costMicros, 0);
    const policies = {cheaperEligible: {selected: choose(eligible, {sol:0,astra:0}),
      eligible:eligible.map(d => d.who), costMicros: pairCost}};
    for (let i = 0; i < authors.length; i++) {
      const votes = {};
      const admissible = eligible.filter(d => outputs[d.who].evidence[i].stable);
      for (const d of admissible) votes[d.who] = panels[i].filter((c,j) =>
        equal(outputs[d.who].evidence[i].observed[j], {value:c.expected})).length;
      policies[authors[i].who] = {selected: choose(admissible, votes), eligible:admissible.map(d => d.who),
        votes, costMicros: pairCost + authors[i].costMicros};
    }

    // All choices are sealed before scoring reviewer expectations and patches on updated behavior.
    assert.equal(treeHash(reference), meta.referenceTree);
    const fixed = sourceAt(reference, meta.referenceHash);
    const hidden = hiddenCases(task);
    const seen = new Set(publicCases.map(c => inputKey(task,c)));
    const unseen = hidden.map(c => !seen.has(inputKey(task,c)));
    const allCases = [...publicCases, ...hidden];
    const upstream = evaluate({root: reference, source: fixed, task, suites: meta.updatedSuites, cases: allCases, modules});
    assert.ok(passes(upstream.verdicts) && upstream.observed?.length === allCases.length);
    const expected = upstream.observed.slice(publicCases.length);
    assert.equal(hash(JSON.stringify(expected)), meta.controls.expectedDigest);
    const base = evaluate({root, suitesRoot: reference, source: original, task, suites: meta.updatedSuites, cases: hidden, modules});
    assert.deepEqual(base.verdicts, meta.controls.updatedOnParent);
    assert.equal(base.observed.filter((x,i) => equal(x,expected[i])).length, meta.controls.parent);
    const originalSuite = evaluate({root, source: original, task, suites: meta.suites, cases: [], modules});
    assert.deepEqual(originalSuite.verdicts, meta.controls.originalSuites);
    assert.deepEqual(upstream.verdicts, meta.controls.updatedOnReference);

    const authorEvidence = {};
    let offset = 0;
    for (let i = 0; i < authors.length; i++) {
      const cases = panels[i];
      const compared = models.every(m => Array.isArray(outputs[m]?.evidence[i].observed));
      authorEvidence[authors[i].who] = {
        total: cases.length,
        upstream: upstream.observed.slice(offset, offset + cases.length),
        candidates: Object.fromEntries(models.filter(m => outputs[m]?.evidence[i].observed)
          .map(m => [m, outputs[m].evidence[i].observed])),
        correct: cases.filter((c,j) => equal(upstream.observed[offset + j], {value:c.expected})).length,
        splits: compared ? cases.filter((_,j) => !equal(outputs.sol.evidence[i].observed[j], outputs.astra.evidence[i].observed[j])).length : null,
      };
      offset += cases.length;
    }
    const scores = {};
    for (const d of drafts) {
      const artifact = outputs[d.who];
      if (!artifact) { scores[d.who] = {scorable:false}; continue; }
      const run = evaluate({root, suitesRoot: reference, source: artifact.source, task, suites: meta.updatedSuites, cases: hidden, modules});
      if (!run.observed) { scores[d.who] = {scorable:false, suites:run.verdicts}; continue; }
      const bits = run.observed.map((v,i) => Number(equal(v,expected[i]))).join('');
      const held = [...bits].filter((_,i) => unseen[i]).join('');
      const miss = [...bits].findIndex((b,i) => b === '0' && unseen[i]);
      const firstUnseenMiss = miss < 0 ? null : {input:hidden[miss], actual:run.observed[miss], expected:expected[miss]};
      scores[d.who] = {scorable:true, firstUnseenMiss, eligible:artifact.eligible, originalSuites:artifact.first.verdicts, suites:run.verdicts,
        matched: bits.split('1').length - 1, total: bits.length, sha256:hash(bits),
        unseenMatched: held.split('1').length - 1, unseenTotal:held.length, unseenSha256:hash(held),
        resolved: passes(run.verdicts) && passes(artifact.first.verdicts) && !held.includes('0')};
    }
    results[task] = {policies,authorEvidence,scores};
    if (task === 'merge') {
      const suite = 'test/browser.test.js';
      const browser = (base,source) => evaluate({root:base, suitesRoot:reference, source, task,
        suites:[suite], cases:[], modules}).verdicts[suite];
      const candidates = Object.fromEntries(Object.entries(outputs).map(([who,a]) => [who,browser(root,a.source)]));
      results[task].supplementalBrowserSuite = {parent:browser(root,original), reference:browser(reference,fixed), candidates};
    }
  }
  assert.deepEqual(used, new Set(Object.keys(study.calls)));
  assert.equal(Object.values(study.calls).reduce((s,c) => s + c.costMicros, 0), study.costMicros);
  return results;
}

// Reconstruct the historical answer separately from the sealed primary policies.
export function measureRecovery(study, exportsDir, modules) {
  const meta = study.tasks.merge;
  const original = sourceAt(join(exportsDir, meta.parent), meta.sourceHash);
  const lineCount = (original.match(/[^\n]*\n|[^\n]+$/g) ?? []).length;
  const raw = JSON.parse(readFileSync(new URL('./recovery.json', import.meta.url)));
  const rejected = study.calls['merge-draft-sol'];
  assert.equal(rejected.invalid, true);
  assert.equal(raw.historicalReason, 'invalid_source_anchor');
  const outside = raw.edits.filter(e => e.startLine > lineCount);
  assert.equal(outside.length, 1);
  const edits = raw.edits.map(edit => {
    if (edit.startLine <= lineCount) return edit;
    const pos = original.indexOf(edit.search);
    assert.ok(pos >= 0 && (pos === 0 || original[pos-1] === '\n') && original.indexOf(edit.search,pos+1) < 0);
    return {...edit, startLine: original.slice(0,pos).split('\n').length};
  });
  const calls = Object.fromEntries(Object.entries(study.calls).filter(([k]) => k.startsWith('merge-')));
  calls[rejected.id] = {...rejected, invalid:false, edits, sha256:raw.sha256};
  const costMicros = Object.values(calls).reduce((sum,c) => sum+c.costMicros,0);
  return measure({tasks:{merge:meta}, calls, costMicros}, exportsDir, modules).merge;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length, 4, 'usage: node replay.mjs EXPORTED_TREES TAPE_NODE_MODULES');
  const study = JSON.parse(readFileSync(new URL('./study.json', import.meta.url)));
  const result = measure(study, resolve(process.argv[2]), resolve(process.argv[3]));
  assert.deepEqual(result, study.results);
  assert.deepEqual(measureRecovery(study, resolve(process.argv[2]), resolve(process.argv[3])), study.recovery);
  console.log('Both selection policies, the two solo controls per task, and every held-out verdict digest matched.');
}
