import {createHash} from 'node:crypto';

const requireValue = (condition, code) => { if (!condition) throw new Error(code); };
const count = value => Number.isSafeInteger(value) && value >= 0;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const identity = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,256}$/.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const add = (left, right) => {
  const value = left + right;
  requireValue(count(value), 'comparison_cost_overflow');
  return value;
};
const addTime = (left, right) => {
  const value = left + right;
  requireValue(Number.isFinite(value), 'comparison_time_overflow');
  return value;
};
const key = (pair, arm) => JSON.stringify([pair, arm]);

export function comparisonArtifactDigest(files) {
  requireValue(Array.isArray(files) && files.length > 0 && files.length <= 8, 'invalid_comparison_artifact');
  const seen = new Set();
  let bytes = 0;
  const entries = files.map(file => {
    const path = file?.path;
    requireValue(typeof path === 'string' && path.length > 0 && path.length <= 512
      && !/^[A-Za-z]:/.test(path) && !/[\\\0\r\n]/.test(path)
      && path.split('/').every(part => part && part !== '.' && part !== '..')
      && !seen.has(path) && typeof file.content === 'string', 'invalid_comparison_artifact');
    seen.add(path);
    bytes += Buffer.byteLength(file.content);
    requireValue(bytes <= 2 * 1024 * 1024, 'comparison_artifact_too_large');
    return {path, sha256: sha256(file.content)};
  });
  entries.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return sha256(JSON.stringify(entries));
}

export function auditGatewayComparison({protocol, rows, ledger, calls, verifications, price}) {
  requireValue(object(protocol) && digest(protocol.sha256) && count(protocol.pairs)
    && protocol.pairs >= 2 && protocol.pairs <= 64 && count(protocol.expectedTests) && protocol.expectedTests > 0
    && count(protocol.priorCostMicros) && count(protocol.campaignBudgetMicros)
    && protocol.priorCostMicros <= protocol.campaignBudgetMicros, 'invalid_comparison_protocol');
  const frozen = {...protocol};
  requireValue(typeof price === 'function', 'invalid_comparison_price');
  requireValue(Array.isArray(rows) && rows.length === frozen.pairs * 2, 'incomplete_comparison_rows');
  const rowMap = new Map();
  const validKey = row => row && count(row.pair) && row.pair >= 1 && row.pair <= frozen.pairs
    && ['candidate', 'control'].includes(row.arm);
  for (const row of rows) {
    requireValue(validKey(row) && !rowMap.has(key(row.pair, row.arm)), 'invalid_comparison_row');
    requireValue(typeof row.publicPassed === 'boolean' && Number.isFinite(row.elapsedMs) && row.elapsedMs >= 0
      && Array.isArray(row.attemptIds) && row.attemptIds.length <= 4096
      && row.attemptIds.every(identity), 'invalid_comparison_row');
    const artifactSha256 = row.publicPassed ? comparisonArtifactDigest(row.files) : null;
    requireValue(row.publicPassed || row.files == null, 'invalid_comparison_failed_artifact');
    requireValue(row.artifactSha256 === undefined || row.artifactSha256 === artifactSha256,
      'comparison_artifact_mismatch');
    rowMap.set(key(row.pair, row.arm), {pair: row.pair, arm: row.arm, publicPassed: row.publicPassed,
      elapsedMs: row.elapsedMs, attemptIds: [...row.attemptIds], artifactSha256,
      claims: {costMicros: row.costMicros, normalizedMicros: row.normalizedMicros, calls: row.calls, passed: row.passed}});
  }
  requireValue(Array.isArray(verifications) && verifications.length <= rows.length, 'invalid_comparison_verifications');
  const grades = new Map();
  for (const verification of verifications) {
    const id = key(verification?.pair, verification?.arm), row = rowMap.get(id);
    requireValue(row?.publicPassed && !grades.has(id) && verification.protocolSha256 === frozen.sha256
      && verification.complete === true && verification.valid === true && typeof verification.passed === 'boolean'
      && verification.assertions === frozen.expectedTests
      && ['skipped', 'cancelled', 'todo'].every(field => verification[field] === undefined || verification[field] === 0),
    'incomplete_comparison_verification');
    requireValue(verification.artifactSha256 === row.artifactSha256, 'comparison_verification_artifact_mismatch');
    grades.set(id, verification.passed);
  }
  for (const [id, row] of rowMap) requireValue(!row.publicPassed || grades.has(id), 'missing_comparison_verification');
  requireValue(object(ledger) && ledger.pin === frozen.sha256 && ledger.blocked === false
    && count(ledger.spentOrReservedMicros) && Array.isArray(ledger.attempts) && ledger.attempts.length <= 4096,
  'incomplete_comparison_ledger');
  const reportedTotal = ledger.spentOrReservedMicros;
  const attempts = new Map();
  for (const attempt of ledger.attempts) {
    const metadata = attempt?.gateway;
    requireValue(identity(metadata?.attemptId) && !attempts.has(metadata.attemptId)
      && digest(metadata.requestSha256) && identity(attempt.model) && typeof metadata.attempted === 'boolean'
      && count(attempt.reservationMicros) && count(attempt.costMicros)
      && attempt.costMicros <= attempt.reservationMicros, 'unsettled_comparison_attempt');
    requireValue(metadata.attempted ? Number.isInteger(attempt.httpStatus) && attempt.httpStatus >= 200 && attempt.httpStatus <= 599
      : attempt.costMicros === 0 && attempt.httpStatus === null, 'invalid_comparison_attempt_status');
    attempts.set(metadata.attemptId, {attemptId: metadata.attemptId, requestSha256: metadata.requestSha256,
      model: attempt.model, attempted: metadata.attempted, httpStatus: attempt.httpStatus, costMicros: attempt.costMicros});
  }
  const owners = new Set();
  for (const row of rowMap.values()) for (const id of row.attemptIds) {
    requireValue(attempts.has(id) && !owners.has(id), 'comparison_attempt_coverage');
    owners.add(id);
  }
  requireValue(owners.size === attempts.size, 'comparison_attempt_coverage');
  requireValue(Array.isArray(calls) && calls.length <= 4096, 'invalid_comparison_calls');
  let snapshotCalls;
  try { snapshotCalls = structuredClone(calls); }
  catch { throw new Error('invalid_comparison_calls'); }
  const priced = new Map();
  for (const call of snapshotCalls) {
    const attempt = attempts.get(call?.attemptId);
    requireValue(attempt?.attempted && !priced.has(call.attemptId) && validKey(call)
      && rowMap.get(key(call.pair, call.arm)).attemptIds.includes(call.attemptId)
      && call.model === attempt.model && call.requestSha256 === attempt.requestSha256
      && call.httpStatus === attempt.httpStatus, 'comparison_call_mismatch');
    let value;
    try {
      const result = price(structuredClone(call));
      if (typeof result?.then === 'function') {
        Promise.resolve(result).catch(() => {});
        throw new Error('invalid_comparison_price');
      }
      value = {costMicros: result?.costMicros, normalizedMicros: result?.normalizedMicros};
    }
    catch { throw new Error('invalid_comparison_price'); }
    requireValue(object(value) && count(value.costMicros) && count(value.normalizedMicros), 'invalid_comparison_price');
    requireValue(value.costMicros === attempt.costMicros, 'comparison_cost_mismatch');
    priced.set(call.attemptId, {costMicros: value.costMicros, normalizedMicros: value.normalizedMicros});
  }
  for (const [id, attempt] of attempts) requireValue(!attempt.attempted || priced.has(id), 'missing_comparison_call');
  const totals = Object.fromEntries(['candidate', 'control'].map(arm => [arm,
    {costMicros: 0, normalizedMicros: 0, elapsedMs: 0, fullPassed: 0, calls: 0}]));
  const outputRows = [];
  for (let pair = 1; pair <= frozen.pairs; pair++) for (const arm of ['candidate', 'control']) {
    const row = rowMap.get(key(pair, arm));
    let costMicros = 0, normalizedMicros = 0, callCount = 0;
    for (const id of row.attemptIds) {
      costMicros = add(costMicros, attempts.get(id).costMicros);
      if (priced.has(id)) { normalizedMicros = add(normalizedMicros, priced.get(id).normalizedMicros); callCount++; }
    }
    requireValue(!row.publicPassed || callCount > 0, 'invalid_comparison_empty_success');
    const passed = row.publicPassed && grades.get(key(pair, arm));
    for (const [field, value] of Object.entries({costMicros, normalizedMicros, calls: callCount, passed})) {
      requireValue(row.claims[field] === undefined || row.claims[field] === value, 'comparison_row_mismatch');
    }
    const total = totals[arm];
    total.costMicros = add(total.costMicros, costMicros);
    total.normalizedMicros = add(total.normalizedMicros, normalizedMicros);
    total.elapsedMs = addTime(total.elapsedMs, row.elapsedMs);
    total.fullPassed += Number(passed); total.calls += callCount;
    outputRows.push({pair, arm, publicPassed: row.publicPassed, passed, artifactSha256: row.artifactSha256,
      costMicros, normalizedMicros, calls: callCount, elapsedMs: row.elapsedMs});
  }
  const newCostMicros = add(totals.candidate.costMicros, totals.control.costMicros);
  const spentOrReservedMicros = add(frozen.priorCostMicros, newCostMicros);
  requireValue(spentOrReservedMicros === reportedTotal
    && spentOrReservedMicros <= frozen.campaignBudgetMicros, 'comparison_budget_mismatch');
  let fasterPairs = 0;
  for (let pair = 1; pair <= frozen.pairs; pair++) {
    if (rowMap.get(key(pair, 'candidate')).elapsedMs < rowMap.get(key(pair, 'control')).elapsedMs) fasterPairs++;
  }
  return {version: 'fusion.gateway-comparison.v1', protocolSha256: frozen.sha256, pairs: frozen.pairs,
    expectedTests: frozen.expectedTests, rows: outputRows, ...totals, newCostMicros, spentOrReservedMicros,
    remainingMicros: frozen.campaignBudgetMicros - spentOrReservedMicros, fasterPairs,
    smokeGatePassed: totals.candidate.fullPassed === frozen.pairs && totals.control.fullPassed === frozen.pairs
      && totals.candidate.costMicros < totals.control.costMicros
      && totals.candidate.normalizedMicros < totals.control.normalizedMicros && fasterPairs === frozen.pairs};
}
