import assert from 'node:assert/strict';

export function taskWorkflow(instruction) {
  assert.ok(typeof instruction === 'string' && instruction.trim().length > 0
    && Buffer.byteLength(instruction) <= 65536, 'invalid_task_instruction');
  const numericRisk = /\b(?:u?int(?:32|64)|overflow|underflow|precision)\b/i.test(instruction)
    || /\b(?:exact|lossless)\s+(?:decimal|integer|arithmetic)\b/i.test(instruction);
  const allocationBound = /\b(?:zero|no)\s+(?:heap\s+)?allocations?\b/i.test(instruction);
  return {strategy: numericRisk || allocationBound ? 'strong-only' : 'cheap-cascade',
    numericRisk, allocationBound, version: 'request-risk-v1'};
}
