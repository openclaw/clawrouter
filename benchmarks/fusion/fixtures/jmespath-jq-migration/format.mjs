import { readFileSync } from 'node:fs';
import { repairMessages } from '../../../../scripts/fusion-checked-text-repair.mjs';

const rows = JSON.parse(readFileSync(0, 'utf8'));
const result = rows.map(({ messages, original, feedback }) =>
  repairMessages(
    messages,
    original,
    feedback,
    'Return only the replacement jq filter.',
  )
);
console.log(JSON.stringify(result));
