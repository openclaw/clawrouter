import { compactCandidateContext } from './fusion-candidate-context.mjs';
import { taskSandbox, validatePreservationProbes, validateEdits, writeFiles, probe, hash, command } from './fusion-workloads.mjs';

function checkCompleteSource(value) {
  if (typeof value !== 'boolean') throw new Error('invalid_complete_candidate_source');
}

// Candidate source stays in memory; every phase charges the same trial ledger.
export async function runCandidateEnsemble(task, image, trialId, config, invoke, engine, runAgent,
  { completeCandidateSource = false, firstWorker = 'strong', onSubmittedCandidates } = {}) {
  checkCompleteSource(completeCandidateSource);
  if (!['strong', 'claude'].includes(firstWorker)) throw new Error('invalid_candidate_worker');
  if (onSubmittedCandidates !== undefined && typeof onSubmittedCandidates !== 'function') throw new Error('invalid_candidate_observer');
  const probes = validatePreservationProbes(task.preservationProbes);
  if (probes.length) task = { ...task, preservationProbes: [...probes] };
  const probeRegressionGate = probes.length > 0;
  const workers = [firstWorker, 'claude'];
  const started = performance.now();
  const signal = AbortSignal.timeout(config.deadlineMs);
  const workerTurns = Math.floor(config.maxTurns / 3);
  if (workerTurns < 1) throw new Error('ensemble_requires_three_turns');
  const remaining = () => Math.max(1, config.deadlineMs - Math.ceil(performance.now() - started));
  const results = [];
  for (const strategy of workers) {
    if (signal.aborted) throw new Error('ensemble_deadline');
    results.push(await runAgent(task, image, strategy, trialId,
      { ...config, maxTurns: workerTurns, deadlineMs: remaining() }, invoke, engine, { signal, probeRegressionGate }));
  }
  if (signal.aborted) throw new Error('ensemble_deadline');
  const used = results.reduce((sum, result) => sum + result.turns, 0);
  const final = await runAgent(task, image, 'claude', trialId,
    { ...config, maxTurns: config.maxTurns - used, deadlineMs: remaining() }, invoke, engine,
    { signal, probeRegressionGate, candidates: results.map(result => result.files), completeCandidateSource });
  const agentMs = Math.round(performance.now() - started);
  await onSubmittedCandidates?.(results.map(result => result.files));
  return { ...final, turns: used + final.turns,
    actions: [...results.flatMap((result, candidate) => result.actions.map(action => ({ ...action, phase: `candidate-${candidate + 1}` }))),
      ...final.actions.map(action => ({ ...action, phase: 'synthesis' }))],
    invalidActions: final.invalidActions + results.reduce((sum, result) => sum + result.invalidActions, 0),
    adviserFailures: final.adviserFailures + results.reduce((sum, result) => sum + result.adviserFailures, 0),
    toolMs: final.toolMs + results.reduce((sum, result) => sum + result.toolMs, 0),
    agentMs,
    candidates: results.map((result, index) => ({ strategy: workers[index],
      outcome: result.outcome, turns: result.turns, patchDigest: result.patchDigest, publicPassed: result.publicPassed })) };
}

// Each probe starts from a fresh candidate snapshot, never the final agent's edits.
export async function compareCandidates(task, image, candidates, script, timeout,
  { run = command, now = () => performance.now(), includeAssertionFailure = false, filterLoaderAssertions = false, onResult } = {}) {
  if (!Number.isSafeInteger(timeout) || timeout < 1) throw new Error('command_timeout');
  const started = now(), results = [];
  const cleanupReserve = Math.min(2000, Math.floor(timeout / 4));
  const remaining = () => {
    const ms = timeout - Math.ceil(now() - started);
    if (ms <= 0) throw new Error('command_timeout');
    return ms;
  };
  const boundedRun = (program, args, options = {}) => {
    // Always attempt owned-container cleanup, even after the budget expires.
    const cleanup = args[0] === 'rm';
    const budget = cleanup ? Math.max(1, timeout - Math.ceil(now() - started)) : remaining() - cleanupReserve;
    if (budget <= 0) throw new Error('command_timeout');
    return run(program, args, { ...options, timeout: Math.min(options.timeout ?? budget, budget) });
  };
  for (const [index, files] of candidates.entries()) {
    validateEdits(task, files);
    remaining();
    const box = await taskSandbox(task, image, boundedRun);
    try {
      await writeFiles(box, files, remaining());
      const result = await probe(box, script, remaining(), { filterLoaderAssertions });
      const observation = { candidate: index + 1, passed: result.passed, feedback: result.feedback,
        ...(includeAssertionFailure ? { assertionFailed: result.assertionFailed } : {}) };
      results.push(observation);
      onResult?.(observation);
    } finally { await box.close(); }
    remaining();
  }
  return results;
}

const candidateContextBytes = 24000;

export function candidateSummaries(baseline, candidates) {
  const originals = new Map(baseline.map(file => [file.path, file.content]));
  const count = candidates.reduce((sum, files) => sum + files.length, 0);
  const budget = Math.floor(12000 / Math.max(1, count * 2));
  const preview = text => {
    const bytes = Buffer.from(text);
    if (bytes.length <= budget) return { head: text, tail: '', omittedBytes: 0 };
    const half = Math.floor(budget / 2);
    return { head: bytes.subarray(0, half).toString(), tail: bytes.subarray(bytes.length - half).toString(),
      omittedBytes: bytes.length - half * 2 };
  };
  let summaries = candidates.map((files, index) => ({ candidate: index + 1, files: files.map(file => {
    const before = originals.get(file.path), after = file.content;
    if (typeof before !== 'string') throw new Error('invalid_candidate_baseline');
    const metadata = { path: file.path, digest: hash(after), bytes: Buffer.byteLength(after), unchanged: before === after };
    if (metadata.unchanged) return metadata;
    let start = 0, endBefore = before.length, endAfter = after.length;
    while (start < endBefore && start < endAfter && before[start] === after[start]) start++;
    while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) { endBefore--; endAfter--; }
    const contextStart = Math.max(0, start - 120);
    return { ...metadata, changeStartLine: before.slice(0, start).split('\n').length,
      before: preview(before.slice(contextStart, endBefore + 120)), after: preview(after.slice(contextStart, endAfter + 120)) };
  }) }));
  if (Buffer.byteLength(JSON.stringify(summaries)) > candidateContextBytes) summaries = summaries.map(summary => ({ ...summary,
    files: summary.files.map(({ before, after, ...metadata }) => ({ ...metadata, previewOmitted: true })) }));
  if (Buffer.byteLength(JSON.stringify(summaries)) > candidateContextBytes) throw new Error('candidate_summary_too_large');
  return summaries;
}

export function candidateHandoff(baseline, candidates, completeSource = false) {
  checkCompleteSource(completeSource);
  if (completeSource && candidates.length === 2) {
    const paths = new Set(baseline.map(file => file.path));
    const complete = candidates.every(files => files.length === paths.size
      && new Set(files.map(file => file.path)).size === paths.size && files.every(file => paths.has(file.path)));
    if (complete) {
      const [candidate1, second] = candidates.map(files => files.map(({ path, content }) => ({ path, content })));
      if (Buffer.byteLength(JSON.stringify(candidate1)) <= candidateContextBytes) {
        const payload = { candidate1, candidate2: compactCandidateContext(candidate1, second) };
        if (Buffer.byteLength(JSON.stringify(payload)) <= candidateContextBytes) {
          return { mode: 'complete-source', payload, instructions: 'The two candidate repairs follow. Candidate 1 includes every editable file. Candidate 2 is either a full file list or exact edits to candidate 1. For each edit, replace search at offsetUtf16 in its original file with replace. Other content is identical.' };
        }
      }
    }
  }
  return { mode: completeSource ? 'summary-fallback' : 'summary', payload: candidateSummaries(baseline, candidates),
    instructions: 'Bounded change summaries of two independent candidate repairs follow. These previews can omit code. Inspect the relevant candidate source before deciding.' };
}

// A completed trial may separately grade its original proposals after recording delivery latency.
export async function gradeSubmittedCandidates(candidates, finalFiles, finalGrade, oracle, verifyFiles) {
  const key = files => hash(JSON.stringify(files.map(({ path, content }) => [path, content])
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
  const verdict = grade => {
    if (!grade?.valid || grade.tests !== oracle.tests || grade.skipped !== oracle.skipped) return 'unavailable';
    if (grade.passed) return 'passed';
    return grade.failures > 0 ? 'failed' : 'unavailable';
  };
  const submitted = key(finalFiles);
  const grades = new Map([[submitted, verdict(finalGrade)]]);
  const proposals = [];
  for (const [index, files] of candidates.entries()) {
    const digest = key(files);
    if (!grades.has(digest)) {
      let grade;
      try { grade = await verifyFiles(files); }
      catch { /* An unavailable grader cannot establish a failed repair. */ }
      grades.set(digest, verdict(grade));
    }
    proposals.push({ candidate: index + 1, matchesSubmission: digest === submitted, verdict: grades.get(digest) });
  }
  return { verdict: grades.get(submitted), proposals };
}
