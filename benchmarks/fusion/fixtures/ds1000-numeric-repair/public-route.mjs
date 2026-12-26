import assert from 'node:assert/strict';
import { runPublicCheckCascade } from '../../../../scripts/fusion-verified-workflow.mjs';

export async function replayNumericRoute(first, models, publicRows) {
  if (!models.length) return { selected: first, charged: [first] };
  const result = await runPublicCheckCascade({
    artifact: first,
    models,
    invoke: ({ model }) => {
      assert.ok(publicRows[model], 'missing triggered attempt');
      return { artifact: publicRows[model].available ? model : null, costMicros: null };
    },
    verify: ({ artifact }) => ({ 'case-1': publicRows[artifact].public }),
  });
  return { selected: result.artifact, charged: [first, ...result.steps.map((s) => s.model)] };
}
