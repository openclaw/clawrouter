# Audit complementary Fusion outcomes before adding calls

`summarizeFusionComplementarity` compares the saved strong, cheap and cascade
workflows for every declared task and repeat. It separates control successes,
public false accepts and cascade failures where a saved control succeeded.
It makes no model calls and does not change routing.

This helps distinguish three different research targets:

- A public false accept needs better verification; retrying only after a public
  failure will never reach it.
- A failed cascade with a successful saved control is a recovery opportunity.
  The `escalated` flag shows whether that cascade already invoked its fallback.
- Failure of both saved controls supplies no successful answer for a selector
  to choose. Improving generation or evidence may still recover the task.

The function reports workflow acceptance, not semantic correctness of a
publicly rejected patch. Missing full grading is allowed only for public
rejections and is counted in `rejectedWithoutFullGrading`. An accepted patch
without valid full grading rejects the audit. Missing pairs, duplicate outcomes,
unknown tasks and contradictory verdicts also reject it.

## Replay of published evidence

| Study | Unique tasks / paired draws | Both controls pass | Only strong passes | Only cheap passes | Both controls fail | Cascade passes | Cascade losses with a successful control |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Three-repeat confirmation](fusion-final-confirmation-study.md) | 30 / 90 | 70 | 15 | 0 | 5 | 81 | 4 |
| [Anchored edits](fusion-anchored-transfer30.md) | 30 / 30 | 22 | 7 | 0 | 1 | 29 | 0 |
| [First-failure feedback](fusion-first-failure-transfer30.md) | 30 / 30 | 19 | 10 | 0 | 1 | 29 | 0 |

These studies reuse the same task cohort. Their rows must not be added together
as independent tasks. All three have zero observed cascade public false accepts
and zero cascade successes where both controls failed. This does not cover the
separate Go studies that did contain false accepts.

In the three-repeat confirmation, three of the four missed recoveries already
invoked a fallback. None had accepted a public-passing patch. Simply adding an
escalation trigger would not explain those three losses. This is evidence for
investigating recovery quality on that recorded study, not a causal comparison
of new policies.

`savedControlUnionPasses` counts pairs where either saved control passed. It is
not an achievable routing score or an upper bound on future generation: an
actual selector does not see withheld grades, and a new cascade can produce a
different answer. The helper reports neither hypothetical cost savings nor a
production gain.

## Use

Supply the independently declared task roster and repeat labels. Each record
needs `caseId`, `repeat`, `strategy` (`strong`, `cascade`, or `cheap`),
`publicPassed`, `fullValid`, and `fullPassed`. Cascade records also need the
boolean `escalated`. An optional `passed` must match the verdict fields.

For the published three-repeat confirmation:

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarizeFusionComplementarity } from './scripts/fusion-complementarity.mjs';

const report = JSON.parse(readFileSync('docs/fusion-final-confirmation-study.json', 'utf8'));
const taskIds = report.workflowOutcomes
  .filter(row => row.trial === 1 && row.strategy === 'strong')
  .map(row => row.caseId);
assert.equal(taskIds.length, report.cohort.qualified);
const records = report.workflowOutcomes.map(row => ({ ...row, repeat: row.trial }));
console.log(summarizeFusionComplementarity(records, taskIds, [1, 2, 3]));
```

This replay checks the published outcomes. It does not rerun the native tests,
verify private runtime provenance or establish performance on unseen tasks.
