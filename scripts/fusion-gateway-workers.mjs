import { randomUUID } from 'node:crypto';
import { SpendLedger } from './fusion-agent-benchmark.mjs';
import { safeProviderErrorMetadata } from './fusion-gateway-error-metadata.mjs';

const queues = new WeakMap();
const count = value => Number.isSafeInteger(value) && value >= 0;
const identity = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,128}$/.test(value);
const summary = (worker, attempt) => ({ id: worker.id, model: worker.call.model,
  reservationMicros: attempt.reservationMicros, costMicros: attempt.costMicros,
  costBasis: 'gateway_client_estimate', metadata: { ...attempt.gateway } });
function failure(code, attempts = []) {
  const error = new Error(code);
  error.attempts = structuredClone(attempts);
  return error;
}

// Only these estimator diagnostics may enter a persisted attempt.
const estimateFailureCodes = new Set([
  'gateway_pricing_model_unpinned', 'gateway_pricing_identity_unqualified',
  'gateway_pricing_tier_unqualified', 'gateway_pricing_usage_unqualified', 'gateway_pricing_overflow',
  'pricing_timeout', 'pricing_aborted',
]);

function estimateFailureCode(error) {
  try {
    const code = error?.message;
    if (estimateFailureCodes.has(code)) return code;
  } catch { /* An estimator can reject with an arbitrary object. */ }
  return 'estimate_failed';
}

async function boundedPrice(callback, signal, timeoutMs) {
  const value = callback();
  if (!value || typeof value.then !== 'function') return value;
  let timer, onAbort;
  const stopped = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('pricing_timeout')), timeoutMs);
    onAbort = () => reject(new Error('pricing_aborted'));
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
  try { return await Promise.race([value, stopped]); }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}

// A surrounding workflow may reject on abort before its adapter finishes
// accounting. Await this barrier before shutting down or reading final totals.
export async function drainGatewayWorkers(ledger) {
  if (!(ledger instanceof SpendLedger)) throw new Error('invalid_gateway_ledger');
  await queues.get(ledger);
}

/** One accounting owner per ledger. Groups sharing a ledger are serialized;
 * members of an admitted group run concurrently and all reach settlement. */
export function createGatewayWorkerInvoker({ transport, ledger, trialId, quote, estimate, pricingTimeoutMs = 30000 }) {
  if (!(ledger instanceof SpendLedger) || !identity(trialId) || typeof transport?.prepare !== 'function'
    || typeof transport?.send !== 'function' || typeof quote !== 'function' || typeof estimate !== 'function'
    || !Number.isSafeInteger(pricingTimeoutMs) || pricingTimeoutMs < 1 || pricingTimeoutMs > 300000) {
    throw new Error('invalid_gateway_worker_adapter');
  }
  return async (requests, { signal } = {}) => {
    let snapshot;
    try { snapshot = structuredClone(requests); } catch { throw failure('gateway_group_preflight_failed'); }
    if (!Array.isArray(snapshot) || !snapshot.length || snapshot.length > 8
      || snapshot.some(worker => !identity(worker?.id)) || new Set(snapshot.map(worker => worker.id)).size !== snapshot.length
      || signal !== undefined && !(signal instanceof AbortSignal)) throw failure('gateway_group_preflight_failed');
    const run = async () => {
      if (ledger.blocked) throw failure('gateway_group_accounting_blocked');
      if (signal?.aborted) throw failure('gateway_group_aborted');
      let workers;
      try {
        workers = snapshot.map(worker => ({ id: worker.id, attemptId: randomUUID(), call: transport.prepare(worker.body) }));
        for (const worker of workers) {
          if (signal?.aborted) throw new Error('aborted');
          worker.reservationMicros = await boundedPrice(() => quote(worker.call, worker.id), signal, pricingTimeoutMs);
          if (!count(worker.reservationMicros)) throw new Error('invalid_quote');
        }
        if (!count(workers.reduce((sum, worker) => sum + worker.reservationMicros, 0))) throw new Error('invalid_group_quote');
      } catch { throw failure('gateway_group_preflight_failed'); }

      const start = ledger.attempts.length;
      try {
        for (const worker of workers) {
          if (signal?.aborted) throw new Error('aborted');
          const attempt = await ledger.reserve(trialId, worker.call.model, worker.reservationMicros);
          attempt.costBasis = 'gateway_client_estimate';
          attempt.gateway = { attemptId: worker.attemptId, workerId: worker.id, requestSha256: worker.call.requestSha256 };
        }
        // Persist request bindings as well as every reservation before dispatch.
        await ledger.persist();
      } catch {
        let failed = false;
        // Nothing was dispatched. Undo only this group's reservations, including
        // an entry appended by reserve() before a failed persistence callback.
        for (const [index, attempt] of ledger.attempts.slice(start).entries()) {
          const worker = workers[index];
          attempt.gateway = { attemptId: worker.attemptId, workerId: worker.id, requestSha256: worker.call.requestSha256, attempted: false };
          try { await ledger.settle(attempt, 0, null); } catch { failed = true; }
        }
        if (failed) { ledger.blocked = true; try { await ledger.persist(); } catch {} }
        throw failure(failed ? 'gateway_group_accounting_failed' : 'gateway_group_reservation_failed');
      }

      const attempts = ledger.attempts.slice(start);
      const outcomes = await Promise.allSettled(workers.map(worker => Promise.resolve().then(() => transport.send(worker.call, { signal, attemptId: worker.attemptId }))));
      // Start independent estimates together, so one stalled callback cannot
      // prevent a successful sibling from reaching its own settlement.
      const prices = outcomes.map((outcome, index) => outcome.status === 'fulfilled'
        ? boundedPrice(() => {
          const receipt = outcome.value;
          return estimate(structuredClone({ model: receipt.model, reportedModel: receipt.reportedModel,
            serviceTier: receipt.serviceTier, usage: receipt.usage, metadata: receipt.metadata }), workers[index].id);
        }, signal, pricingTimeoutMs).then(
          value => count(value) ? { value } : { failure: 'invalid_estimate' },
          error => ({ failure: estimateFailureCode(error) }),
        )
        : null);
      let unknown = false, failed = false;
      const receipts = [];
      for (let index = 0; index < workers.length; index++) {
        const worker = workers[index], attempt = attempts[index], outcome = outcomes[index];
        let cost = null, status = null;
        if (outcome.status === 'fulfilled') {
          const receipt = outcome.value;
          attempt.gateway = { ...attempt.gateway, ...receipt.metadata, serviceTier: receipt.serviceTier,
            attemptId: worker.attemptId, workerId: worker.id, requestSha256: worker.call.requestSha256, attempted: true };
          status = receipt.metadata.httpStatus;
          const price = await prices[index];
          if (price.failure) {
            attempt.gateway.estimateFailure = price.failure;
            unknown = true;
          } else {
            cost = price.value;
            receipts.push({ id: worker.id, attemptId: worker.attemptId, receipt, costMicros: cost, costBasis: 'gateway_client_estimate' });
          }
        } else {
          failed = true;
          const error = outcome.reason;
          attempt.gateway = { ...attempt.gateway, attempted: error?.attempted !== false };
          // Only the known transport's explicit no-dispatch result is free.
          if (error?.attempted === false) cost = 0;
          else unknown = true;
          if (error?.metadata) {
            const { httpStatus, routerRequestId, provider } = error.metadata;
            attempt.gateway = { ...attempt.gateway, httpStatus, routerRequestId, provider,
              ...safeProviderErrorMetadata(error.metadata) };
            status = httpStatus ?? null;
          }
        }
        if (cost !== null) {
          try { await ledger.settle(attempt, cost, status); } catch { unknown = true; }
        } else attempt.httpStatus = status;
      }
      if (unknown) ledger.blocked = true;
      try { await ledger.persist(); } catch { ledger.blocked = true; unknown = true; }
      const summaries = workers.map((worker, index) => summary(worker, attempts[index]));
      if (unknown || failed) throw failure(unknown ? 'gateway_group_accounting_failed' : 'gateway_group_failed', summaries);
      return { receipts, attempts: summaries, costMicros: receipts.reduce((sum, receipt) => sum + receipt.costMicros, 0),
        costBasis: 'gateway_client_estimate' };
    };
    const pending = (queues.get(ledger) ?? Promise.resolve()).then(run);
    queues.set(ledger, pending.catch(() => {}));
    return pending;
  };
}
