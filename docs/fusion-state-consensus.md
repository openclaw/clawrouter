# Fusion state-consensus diagnostic

A deterministic Git-state probe detected compatibility regressions in all 12
saved mirror drafts. The earlier public tests had accepted every draft. The probe
made no model calls. This improves rejection on one exposed historical task; it
does not repair a draft or establish a general Fusion advantage.

## Reuse the audit

```sh
node scripts/fusion-state-consensus.mjs input.json
```

Supply a JSON object with `cases`, `original`, `reference` and `candidates`.
Each original/reference observation contains a `case` and JSON `outcome`.
Each candidate contains a unique `id` and its `observations` array. Every role
must report every declared case exactly once. Outcomes may be objects, arrays or
JSON primitives. Missing outcomes, repeated cases, invalid IDs and incomplete
coverage fail validation. The CLI reports mismatches in `rejectedCandidates`;
its exit status signals input or execution errors, not a candidate verdict.

For example, a minimal input is:

```json
{
  "cases": ["remote-deleted"],
  "original": [{"case": "remote-deleted", "outcome": {"error": true}}],
  "reference": [{"case": "remote-deleted", "outcome": {"error": true}}],
  "candidates": [{"id": "draft", "observations": [
    {"case": "remote-deleted", "outcome": {"error": false}}
  ]}]
}
```

The audit scores only cases where the original and reference agree. It reports
all disagreements separately and rejects inputs with no preservation consensus.
`preservesConsensus` means only that the observed outcomes match those cases.
It is not a correctness or production qualification verdict. Callers must verify
that observations came from successful, isolated executions of the intended
sources; this analyzer does not execute code or authenticate measurements.

The bundled [evidence](fusion-state-consensus.json) includes both the input and
computed result. Recompute it without extracting a temporary file:

```sh
node --input-type=module -e 'import {readFile} from "node:fs/promises"; import {summarizeStateConsensus} from "./scripts/fusion-state-consensus.mjs"; const data=JSON.parse(await readFile("docs/fusion-state-consensus.json","utf8")); console.log(JSON.stringify(summarizeStateConsensus(data.input),null,2));'
```

## Eight-state mirror experiment

The [mirror task](https://github.com/openclaw/crawlkit/commit/82bf1826da3f4ef61a5f9df17a044cce0dc3ffe9)
must preserve unpublished local branches while rejecting a deleted tracked
remote branch. The probe varies remote-branch presence, local upstream tracking
and unpublished local commits: eight combinations. Each fixture initializes a
local bare remote and a local clone, applies the selected state, calls
`PullCurrent`, and records its error status and whether HEAD was preserved.

The original, reference and 11 distinct candidate sources ran once each in the
existing network-disabled Linux sandbox, using the pinned Go 1.27.3 toolchain.
Two saved drafts had identical source, so 13 executions covered all 12 draft
identities: 104 state observations. Every execution passed the fixture setup and
coverage checks, with one parent test and eight subtests. No timeout or failed
setup was counted as a behavioral mismatch.

| Remote branch | Local tracking | Original | Reference | All saved drafts | Interpretation |
| --- | --- | --- | --- | --- | --- |
| present | either | success | success | success | four preservation cases |
| deleted | tracked | error | error | success | two detected regressions |
| deleted | untracked | error | success | success | two intentional control disagreements |

Each row covers both local-commit states. HEAD remained unchanged in all 104
observations. All 12 drafts disagreed with both controls in exactly the two
deleted/tracked cases. The untracked cases were not scored as regressions.

## Limits and next use

This is a post-hoc diagnostic designed after the mirror failure was exposed.
The drafts come from the existing requirements/control-flow review study; they
are correlated, not 12 new tasks or independent trials. Control agreement can
also preserve a shared bug. The small state matrix does not test every Git
failure, branch layout, filesystem condition or full task requirement.

The concrete result is a zero-inference rejection signal that the earlier public
checks missed. Future experiments can test whether state probes designed before
inference improve acceptance quality on fresh tasks. The current result cannot
support repair, cost-saving, false-positive-rate or production-routing claims.

The experiment added $0 in model charges. Campaign spending remains
$338.219694 of the $400 limit, with $61.780306 unspent and no outstanding model
reservations at settlement. A separate in-memory replay through
`vincentkoc/autoresearch-swarm`'s native `BudgetLedger` matched the 12 review-call
charges and final balance, rejected overspending and changed settlement payloads,
and preserved idempotent replays. That validates this accounting replay; it does
not make the unfinished swarm campaign runner the execution controller.

No production routing, provider behavior or deployment changed.
