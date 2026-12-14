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
