# Fresh Day.js comparison: no review gain

The first of four fixed-order Day.js cases produced no gain from either critic
mode. Cheap, changed-region-reviewed, full-candidate-reviewed and strong paths
all passed 160 untouched original tests and 18 public checks, then scored
162/163 on official tests. Both critics returned empty findings. Four physical
calls cost $0.024098.

The official failure exposed an extra requirement absent from the written
ordinal task. The reference also changes relative-time wording from
`преди 2 дни` to `преди 2 дена`. Both candidates preserve the original wording,
and that is their one failing official assertion. Independent source review
confirmed the mismatch. The raw official result remains a failure; this audit
does not turn it into a pass or remove the case.

## Frozen comparison

The task is [Day.js #1502](https://github.com/iamkun/dayjs/pull/1502), based on
`06f88f425828b1ce96b737332d25145a95a4ee9d`. Its linked
[issue](https://github.com/iamkun/dayjs/issues/1501) asks for Bulgarian ordinals,
with `25-ти` as the example. The editable scope was `src/locale/bg.js`.

All 56 Day.js dataset rows were ordered by a fixed seed before task or patch
access; [the selected four](../../benchmarks/fusion/dayjs-context-selection.json)
remain fixed, including any later exclusions. This is the first result, not a
completed cohort average. A scoped search of prior experiment artifacts and
`.spec` found no prior instance/base match; that does not establish absence from
model training.

One Luna medium-effort draft was shared by cheap-only and both review paths.
Changed-region and full-after critics each used Sol at low effort, the same task
and public-test source, and the same original cheap candidate. Neither saw the
other review, reference, official tests, human findings or strong output. Each
allowed one revision, but neither requested one. A separate Sol medium-effort
control produced the strong candidate. Selections were sealed before official
grading.

## Results and costs

| Logical path | Original | Public | Official | Estimated cost |
| --- | ---: | ---: | ---: | ---: |
| Cheap | 160/160 | 18/18 | 162/163 | $0.000811 |
| Changed-region review | 160/160 | 18/18 | 162/163 | $0.004300 |
| Full-after review | 160/160 | 18/18 | 162/163 | $0.005325 |
| Strong | 160/160 | 18/18 | 162/163 | $0.015284 |

Test counts overlap. The review costs include the shared cheap call; summing
logical paths would double-count spending. The four physical calls cost
$0.024098, with no revision call or unresolved new charge. Costs are gateway
usage estimates, not invoices; local execution and source reviews are excluded.
The campaign balance after this case is $38.431973.

The baseline passed all originals, 3/18 public checks and 161/163 official checks.
The reference passed all three suites. That numerical qualification did not
catch the reference's extra relative-time change. From the second case onward,
reference qualification also includes a semantic scope audit before inference;
public tests will not be expanded using oracle content. This methodology change
is explicit, and the first case remains recorded unchanged.

## Reproduction and artifacts

The [structured report](../../benchmarks/fusion/dayjs-ordinal-report.json) links
hashes, context coverage and cost accounting. Apply one of the
[cheap](../../benchmarks/fusion/dayjs-ordinal-cheap.patch),
[strong](../../benchmarks/fusion/dayjs-ordinal-strong.patch) or
[reference](../../benchmarks/fusion/dayjs-ordinal-reference.patch) patches to the
pinned source. Install the
[manifest](../../benchmarks/fusion/dayjs-ordinal-deps.package.json) and
[lock](../../benchmarks/fusion/dayjs-ordinal-deps.package-lock.json) in an isolated
directory using `npm ci --ignore-scripts --omit=dev --omit=optional --no-audit
--no-fund`, then expose that directory's `node_modules` to the source. Copy the
[public fixture](../../benchmarks/fusion/dayjs-ordinal-public.test.js) into the
source root as `fusion_public.test.js`.

Use Node 24.22.1 on Linux/arm64. The original test runner configuration is
adapted only for isolated paths, the source package alias and JSON output:

```sh
node --check src/locale/bg.js
BABEL_ENV=test TZ=UTC node node_modules/jest/bin/jest.js --runInBand --no-cache --json \
  --config '{"rootDir":".","testEnvironment":"node","cacheDirectory":"./jest-cache","testRegex":".*\\.test\\.js$","moduleNameMapper":{"^dayjs$":"<rootDir>/src/index.js"},"transform":{"^.+\\.js$":"<rootDir>/node_modules/babel-jest"},"collectCoverage":false}' \
  test/locale.test.js test/locale/keys.test.js test/plugin/localeData.test.js
```

Use the same command with `fusion_public.test.js` for public checks. Apply the
[official patch](../../benchmarks/fusion/dayjs-ordinal-official-tests.patch) and
add `test/locale/bg.test.js` to the original-suite command for official grading.
All benchmark tests used read-only source/dependencies and no network. One
initial public harness attempt used the wrong filename extension; it was fixed
before reference access or inference, and only that failed phase was repeated.
All 17 test/qualification container attempts and the dependency-install container
were retired. No full Day.js suite or latency result is claimed. Raw captures
remain private; hashes do not independently reproduce billing.

The earlier [Express diagnostic gain](express-full-context-result.md) remains
useful, but this fresh case supplies no evidence for promoting full-after review.
Day.js-derived material retains its [MIT license](dayjs-LICENSE.txt).
