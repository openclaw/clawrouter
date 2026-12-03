import assert from 'node:assert/strict';

// Offline evaluation: strong is an independent fallback, so both calls are charged.
export function scoreFallbackDecisions(rows, decisions) {
  assert.ok(Array.isArray(rows) && rows.length > 0);
  assert.ok(Array.isArray(decisions) && decisions.length === rows.length);
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  const indexed = new Map(decisions.map(decision => [decision.id, decision]));
  assert.equal(indexed.size, decisions.length);
  const total = { trials: rows.length, stopped: 0, fallback: 0, invalid: 0,
    successes: 0, tinySuccesses: 0, strongSuccesses: 0, lostStrongSuccesses: 0,
    normalizedMicros: 0, tinyNormalizedMicros: 0, strongNormalizedMicros: 0,
    routerNormalizedMicros: 0 };
  for (const row of rows) {
    assert.equal(typeof row.id, 'string'); assert.ok(row.id.length);
    for (const key of ['publicPassed', 'draftPassed', 'strongPassed'])
      assert.equal(typeof row[key], 'boolean');
    for (const key of ['draftNormalizedMicros', 'strongNormalizedMicros'])
      assert.ok(Number.isSafeInteger(row[key]) && row[key] >= 0);
    const decision = indexed.get(row.id);
    assert.ok(decision, 'missing_fallback_decision');
    assert.ok(['stop', 'fallback'].includes(decision.decision));
    assert.equal(typeof decision.valid, 'boolean');
    assert.ok(Number.isSafeInteger(decision.routerNormalizedMicros) && decision.routerNormalizedMicros >= 0);
    const stop = decision.valid && decision.decision === 'stop' && row.publicPassed;
    const passed = stop ? row.draftPassed : row.strongPassed;
    total.stopped += Number(stop);
    total.fallback += Number(!stop);
    total.invalid += Number(!decision.valid);
    total.successes += Number(passed);
    total.tinySuccesses += Number(row.draftPassed);
    total.strongSuccesses += Number(row.strongPassed);
    total.lostStrongSuccesses += Number(row.strongPassed && !passed);
    total.tinyNormalizedMicros += row.draftNormalizedMicros;
    total.strongNormalizedMicros += row.strongNormalizedMicros;
    total.routerNormalizedMicros += decision.routerNormalizedMicros;
    total.normalizedMicros += row.draftNormalizedMicros + decision.routerNormalizedMicros
      + (stop ? 0 : row.strongNormalizedMicros);
    for (const value of Object.values(total)) assert.ok(Number.isSafeInteger(value));
  }
  return { total, developmentLead: total.lostStrongSuccesses === 0
    && total.successes >= total.strongSuccesses && total.successes > total.tinySuccesses
    && total.normalizedMicros <= .8 * total.strongNormalizedMicros,
  productionQualified: false };
}
