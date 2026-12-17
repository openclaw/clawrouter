# Automatic localization and a fresh cheap-first stop

Candidate localization now completes without a human-selected function or line
range. On the known readiness task, six Luna planning calls followed by one
Luna correction passed 8 public checks and 58 original regressions. On a new,
smaller route-catalog task, the first Luna draft passed all 46 checks; the
adaptive policy stopped immediately at about 94% lower cache-neutral model cost
than an independent Sol call.

These are different findings. The first establishes an automatic repair path
on a previously studied task. The second supports stopping after a successful
cheap draft on one fresh task. Neither establishes a general multi-model repair
advantage. Default production routing is unchanged.

The [machine-readable report](../../benchmarks/fusion/automatic-localization-report.json)
contains costs, input hashes, request hashes, selected windows and native
outcomes. Estimates are client-side token-price calculations, not invoices.
Review and orchestration costs are outside the figures.

## What made the planner finish

The readiness task previously needed a human to identify the failing function.
The new helper supplies only the current candidate, original public task,
read-only context and public failure summary. It validates the source binding
before handing selected windows to the anchored editor.

| Planner variant | Calls | Observed model cost | Outcome |
| --- | ---: | ---: | --- |
| Three turns, low effort | 3 | $0.000252 | Oversized read, no selection |
| Fitted pages, six turns, low effort | 6 | $0.001398 | Invalid selection windows |
| Fitted pages, six turns, medium effort | 6 | $0.001825 | Read useful source, exhausted calls |
| Same limits, explicit remaining-call guidance | 6 | $0.004180 | Valid selection |

The final variant supplies the remaining call count and asks the model to
reserve its last call for selection. It preserves all selection constraints;
invalid output still fails. The earlier page-fitting and turn-count changes
were tested together, so their individual effects are not isolated.

The selected candidate ranges were 17–30, 35–65 and 103–125 in
`scripts/native-rehearsal-client.mjs`. One subsequent low-effort Luna call used
those ranges unchanged, without adding human hints or read-only producer
lines. It cost $0.000687 and passed the full 66-check gate. Including the original
Luna draft and successful planner, the eight-call lineage cost $0.007161.
All four planner experiments and the repair cost $0.008342, excluding that older
draft. The failed experiments remain in campaign accounting.

The [resulting candidate](../../benchmarks/fusion/candidates/automatic-readiness-luna.json)
still has broader provenance gaps: metadata can be lost on unexpected HTTP 200
responses, and version, transport or JSON failures can escape without origin.
Independent source review found those gaps; the expanded native diagnostics
were not rerun on this candidate. It is not promoted under the broader contract.

## Fresh task and fixed stopping policy

[Task #1685](https://github.com/openclaw/clawrouter/pull/1685) requires each route's
sample to come from the eligible model list actually returned. Eligibility can
change while reading the clock. The task also preserves ordering, metadata,
identity exclusions, native protocol rules, legacy projections and inputs.
Its source and task ID were absent from the retained experiment metadata scan
before selection. Public fixtures were frozen before reading reference source.

The base passed 6/10 public checks and 36/36 original tests. The reference passed
10/10 and 36/36. A frozen adaptive policy allowed a cheap draft, up to six
localization calls, one cheap repair and a strong fallback. A separate Sol call
provided the control. All candidates were sealed before original-test grading.

| Arm | Public + original checks | Model calls in arm | Observed estimate | Cache-neutral estimate | Generation + public verification |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct Luna | 46/46 | 1 | $0.000531 | $0.000470 | 5.40 s |
| Adaptive Fusion | 46/46 | 1 | $0.000531 | $0.000470 | 5.40 s |
| Independent Sol | 46/46 | 1 | $0.009061 | $0.007848 | 7.21 s |

Direct Luna and Fusion share the exact same draft. Each logical arm is charged
its full cost and latency; the campaign pays for that request once. Fusion did
not call the planner, repair model or fallback. Consequently this result is a
94.0% cache-neutral saving versus Sol, and no improvement over direct Luna.
It is a single small task, not a population estimate.

Published [Luna](../../benchmarks/fusion/candidates/automatic-route-catalog-luna.json)
and [Sol](../../benchmarks/fusion/candidates/automatic-route-catalog-sol.json)
candidates can be inspected against base
`baa9d2d806c7ef3dfdae5609b23a7afec6a55e78`. Both filter once and derive the sample
from the returned list. The
[public fixture](../../benchmarks/fusion/probes/automatic-localization/route-consistency.test.mjs)
imports `../shared/route-catalog.ts`; reproduce it by placing it at
`test/route-consistency.test.mjs` in a source tree at that revision and overlaying
the candidate's allowed file. Use the included loader with Node 24 or newer:
`node --experimental-loader=./canonical-loader.mjs --test --test-concurrency=1 test/route-consistency.test.mjs`.
The four original test paths are listed in the source repository and the
report's task context; public checks do not replace them.

## Implementation and remaining work

[PR #1941](https://github.com/openclaw/clawrouter/pull/1941) adds source-bound
candidate localization; [#1942](https://github.com/openclaw/clawrouter/pull/1942)
fits read pages to byte limits; [#1943](https://github.com/openclaw/clawrouter/pull/1943)
adds explicit call-budget guidance. Focused tests cover binding, read-only
ownership, whole-line pagination, final-call behavior and accounting.

This cycle used 24 model calls costing $0.017934. All prior unknown-cost holds
remain reserved. The next useful test is a fresh, harder task that actually
enters localization and repair. Repeating easy tasks or tuning this known
readiness example cannot establish that gain.
