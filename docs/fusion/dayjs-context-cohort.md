# Completed fresh Day.js critic-context cohort

Neither critic mode improved a selected candidate in this cohort. Three eligible
cases used one cheap draft, separate changed-region and full-after reviews, and
an independent strong control. All six reviews were empty. One additional fixed
row was excluded before inference because its frozen edit scope could not
qualify the reference.

Every evaluated path passed its visible original/public checks. Raw official
acceptance was 2/3 for every path. The first case's extra relative-time
requirement remains a failure; its scope explanation does not rewrite the score.
The [cohort data](../../benchmarks/fusion/dayjs-context-cohort.json) and
[frozen four-row order](../../benchmarks/fusion/dayjs-context-selection.json)
retain these boundaries.

## Results

| Fixed row | Cheap / failure-only | Changed-region review | Full-after review | Strong | Raw official result |
| --- | ---: | ---: | ---: | ---: | --- |
| Bulgarian ordinals | $0.000811 | $0.004300 | $0.005325 | $0.015284 | all 162/163, failed |
| Weekday ordering | $0.001507 | $0.008183 | $0.008178 | $0.018366 | all 153/153 |
| Zero-offset timezone | — | — | — | — | excluded before inference |
| Invalid-date text | $0.001792 | $0.005178 | $0.016998 | $0.032621 | all 59/59 |
| Logical total | $0.004110 | $0.017661 | $0.030501 | $0.066271 | all 2/3 tasks accepted |

Logical paths overlap: both reviewed paths include the same cheap draft. Twelve
physical calls cost $0.110323; summing table columns would double-count those
shared calls. Each critic had at most one revision opportunity, but none used
it. Critic order alternated by fixed row ordinal. All selections were sealed
before official grading, and model inputs excluded reference code, official
tests, other-arm outputs and human findings.

The [ordinal report](dayjs-ordinal-results.md) records the first failure and
scope mismatch. The [weekday report](dayjs-order-results.md) records both the
second result and the third-row exclusion. Its secondary missing-`weekStart`
probe was selected from a reference audit before model inference; both initial
candidates already passed it, so it supplies no fusion gain.

## Final row: invalid-date text

[Day.js #1470](https://github.com/iamkun/dayjs/pull/1470), at
`0fdac93ff2531542301b76952be9b084b2e2dfa0`, requests a locale override for invalid
date strings. Cheap and strong candidates both passed 58 untouched original
checks, 10 public checks and 59 official checks. The counts overlap. Independent
source review found no P0–P2 issue within the nonempty-string override contract.
Empty-string and non-string overrides remain outside qualification.

The [case report](../../benchmarks/fusion/dayjs-invalid-report.json) binds the
[cheap](../../benchmarks/fusion/dayjs-invalid-cheap.patch),
[strong](../../benchmarks/fusion/dayjs-invalid-strong.patch) and
[reference](../../benchmarks/fusion/dayjs-invalid-reference.patch) patches,
[public fixture](../../benchmarks/fusion/dayjs-invalid-public.test.js) and
[official tests](../../benchmarks/fusion/dayjs-invalid-official-tests.patch).
Its edit scope included the core formatter, English locale and updateLocale
plugin before reference access.

Use the pinned source and the same isolated dependency manifest/lock and Jest
configuration from the [ordinal reproduction guide](dayjs-ordinal-results.md#reproduction-and-artifacts).
For this row, select `test/display.test.js test/parse.test.js
test/plugin/updateLocale.test.js`. Copy the public fixture into the source root
as `fusion_public.test.js` and run it separately. Apply the official patch and
repeat the original file list for official grading. The compiler phase checked
all three editable source files. Tests used Node 24.22.1 on Linux/arm64, read-only
source/dependencies and no network. All 17 container attempts were retired.

Before gold access, fixture review corrected its cleanup to preserve a
candidate's initially supplied English default rather than always deleting it.
Only the changed public phase was repeated. The existing qualified dependencies
were reused. The larger core-file request required a $4.10 reservation ceiling;
10¢ was reassigned from the excluded row's allowance, with the $16 cohort cap
unchanged. Actual spend for this row was $0.053005.

## Interpretation

The earlier [Express full-context diagnostic](express-full-context-result.md)
repaired a real missed edge case, but this fresh cohort does not establish a
general quality gain from broader review. Extra review cost more than cheap-only
execution and changed none of these candidates. Keep the current default and
test materially different model pairings before promoting another policy.

This is a small historical-source experiment, not an official benchmark score,
training-contamination guarantee, full-repository qualification or latency study.
Costs are gateway usage estimates, not invoices; local execution and source
reviews are excluded. Raw captures stay private, so hashes do not independently
reproduce billing. All new charges settled; the campaign balance after this
cohort is $38.345748. Day.js-derived material retains its
[MIT license](dayjs-LICENSE.txt).
