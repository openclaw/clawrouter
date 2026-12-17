# Fresh weekday-order comparison and scope exclusion

The second fixed Day.js case passed on every path, with no change from either
critic. Cheap, both reviewed paths and strong passed 152 untouched originals,
13 public checks and 153 official checks. They also passed all three separate
audit checks. Four physical calls cost $0.033220. This is another no-gain result
for review, not evidence for enabling it by default.

The task is [Day.js #938](https://github.com/iamkun/dayjs/pull/938), based on
`72cdb20552dd5af6c2295bf52075ba19cceb000f`: optionally order weekday lists from the
locale's first day of week. The [first case](dayjs-ordinal-results.md) and
[four-row selection](../../benchmarks/fusion/dayjs-context-selection.json) remain
unchanged. This report covers the second result and third-row exclusion; the
fourth row remains pending.

## Results and accounting

| Logical path | Original | Public | Official | Estimated cost |
| --- | ---: | ---: | ---: | ---: |
| Cheap | 152/152 | 13/13 | 153/153 | $0.001507 |
| Changed-region review | 152/152 | 13/13 | 153/153 | $0.008183 |
| Full-after review | 152/152 | 13/13 | 153/153 | $0.008178 |
| Strong | 152/152 | 13/13 | 153/153 | $0.018366 |

Counts overlap, and both review paths include the same cheap call. Do not sum
these logical costs as physical spending. The actual calls were one Luna draft,
one full-after Sol review, one changed-region Sol review and one independent Sol
control. Both critics returned empty findings; no revision ran. Critic order was
reversed from the first case according to the frozen ordinal rule.

All new usage settled. The remaining campaign balance after this case is
$38.398753. Costs are gateway estimates, not invoices; local tests and source
reviews are excluded. No dependency installation was needed: the first case's
qualified graph and Babel configuration also satisfy this source's requirements,
including its broader Moment range.

The [structured report](../../benchmarks/fusion/dayjs-order-report.json) records
coverage, costs, hashes and scope. Independent source review found no relevant
P0–P2 issue in either candidate. Cheap additionally supports boolean ordering in
instance methods; that behavior is outside the frozen global-API checks and is
not credited as a gain.

## Separate reference-audit probe

Before inference, source audit found that the reference produces undefined list
entries when a locale lacks `weekStart`. A separately frozen three-check fixture
uses English's omitted field. Reference passes 0/3; cheap and strong both pass
3/3 by defaulting to Sunday. The fixture and its outputs never entered model
inputs or feedback. Selections were sealed before official and audit grading.

This is an audit-selected secondary probe, not an independently sampled task or
an adjustment to the official score. It demonstrates a useful candidate property
beyond this reference, but there is no fusion gain: cheap already passes.

## Reproduce

Apply the [cheap](../../benchmarks/fusion/dayjs-order-cheap.patch),
[strong](../../benchmarks/fusion/dayjs-order-strong.patch) or
[reference](../../benchmarks/fusion/dayjs-order-reference.patch) patch to the
pinned source. Reuse the isolated dependency manifest/lock and Jest command in
the [first-case reproduction guide](dayjs-ordinal-results.md#reproduction-and-artifacts).
The original file list is unchanged:
`test/locale.test.js test/locale/keys.test.js test/plugin/localeData.test.js`.

Copy the [public fixture](../../benchmarks/fusion/dayjs-order-public.test.js) into
the source root as `fusion_public.test.js` and select that file for public checks.
Apply the [official test patch](../../benchmarks/fusion/dayjs-order-official-tests.patch)
and rerun the original list for official checks. Copy and select the separate
[audit fixture](../../benchmarks/fusion/dayjs-order-audit.test.js) for its three
checks. Tests used Node 24.22.1 on Linux/arm64, read-only source/dependency mounts,
disabled networking and exact owned-container cleanup. All 19 container attempts
were retired. No full-repository or latency result is claimed; private raw
captures are bound by hashes, which do not independently reproduce billing.

## Third fixed row: excluded before inference

[Day.js #2399](https://github.com/iamkun/dayjs/pull/2399) concerns a zero-offset
timezone instance changing when cloned or assigned a locale. Our frozen edit
scope covered only `src/plugin/timezone/index.js`; the reference instead changes
`src/index.js`. We therefore could not qualify the reference within that profile.
The [exclusion record](../../benchmarks/fusion/dayjs-timezone-exclusion.json) and
[reference scope witness](../../benchmarks/fusion/dayjs-timezone-scope-reference.patch)
retain the evidence.

This was a scope-planning limitation: the issue mentioned cloning, and the
profile was too narrow. The row remains selected and excluded, with zero model
calls and no replacement. It does not imply a plugin-only solution is impossible
or the reference is defective. Baseline qualification passed 76 originals and
6/15 public checks. Its three test containers and one dependency-install
container were retired. The dependency graph differed from the first two cases,
so it was installed separately using the existing package cache.

Day.js-derived material retains the [MIT license](dayjs-LICENSE.txt). Earlier
scores, default routing and the prior Express diagnostic are unchanged.
