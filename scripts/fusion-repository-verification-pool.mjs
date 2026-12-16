import assert from 'node:assert/strict';

export async function runRepositoryPool(workers, items, execute, {signal} = {}) {
  assert.ok(Array.isArray(workers) && workers.length >= 1 && workers.length <= 3);
  assert.ok(Array.isArray(items) && typeof execute === 'function');
  assert.ok(signal === undefined || signal instanceof AbortSignal);
  const pool = [...workers], tasks = [...items], results = new Array(tasks.length);
  let next = 0, failed = false, failure;
  const stop = error => { if (!failed) { failed = true; failure = error; } };
  await Promise.all(pool.map(async (worker, workerIndex) => {
    while (!failed && next < tasks.length) {
      if (signal?.aborted) { stop(signal.reason); break; }
      const index = next++;
      try { results[index] = await execute(worker, tasks[index], index, workerIndex); }
      catch (error) { stop(error); }
    }
  }));
  if (failed) throw failure;
  signal?.throwIfAborted();
  return results;
}
