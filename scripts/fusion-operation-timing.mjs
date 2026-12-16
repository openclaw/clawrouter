export class FusionTimingError extends AggregateError {
  constructor(phase, operationStatus, elapsedMs, errors) {
    super(errors, `fusion_operation_${phase}_failed`, {cause: errors.at(-1)});
    this.name = 'FusionTimingError';
    this.phase = phase;
    this.operationStatus = operationStatus;
    this.elapsedMs = elapsedMs;
  }
}

export async function measureFusionOperation(operation, record, {now = () => performance.now()} = {}) {
  if (typeof operation !== 'function' || typeof record !== 'function' || typeof now !== 'function') {
    throw new TypeError('invalid_fusion_timing_callbacks');
  }
  const started = now();
  if (!Number.isFinite(started)) throw new RangeError('invalid_fusion_start_time');
  let completed = false, value, failure;
  try { value = await operation(); completed = true; }
  catch (error) { failure = error; }
  const status = completed ? 'completed' : 'failed';
  let elapsedMs;
  try {
    const ended = now();
    elapsedMs = ended - started;
    if (!Number.isFinite(ended) || !Number.isFinite(elapsedMs) || elapsedMs < 0) {
      throw new RangeError('invalid_fusion_end_time');
    }
  } catch (error) {
    throw new FusionTimingError('clock', status, null, completed ? [error] : [failure, error]);
  }
  const event = Object.freeze({status, elapsedMs});
  try { await record(event); }
  catch (error) {
    throw new FusionTimingError('record', status, elapsedMs, completed ? [error] : [failure, error]);
  }
  if (!completed) throw failure;
  return value;
}
