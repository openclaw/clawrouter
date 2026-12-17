# Cheap-first file creation passed this fresh task

Luna and Sol both created all six requested files and passed 80 visible checks
plus 11 official tests on the fresh fixed-order
[Day.js #857 task](https://github.com/iamkun/dayjs/pull/857). Luna cost
$0.000751 and Sol $0.010771 on the frozen gateway estimate basis. The predefined
public-gated policy selected Luna. This supports cheap-first routing on this
case; it does not establish a benefit from model collaboration.

[Machine report](../../benchmarks/fusion/dayjs-created-report.json).

| Arm | Original tests | Public runtime | Type checks | Official | Logical cost, USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Luna, complete-file generation | 8/8 | 66/66 | 6/6 | 11/11 | 0.000751 |
| Sol, complete-file generation | 8/8 | 66/66 | 6/6 | 11/11 | 0.010771 |
| Public-gated Luna-first policy | 8/8 | 66/66 | 6/6 | 11/11 | 0.000751 |

Two physical calls cost **$0.011522**. Logical arms share those calls: do not add
the table. These are client estimates, not provider invoices. Both prompts
contained the same task and source context, with 2,281 reported input tokens.
Luna produced 931 output tokens including 365 reasoning tokens; Sol produced
507 including 61 reasoning tokens. The full report retains reported cache-write
counts. No candidate repair or model retry occurred.

## Scope and validation

The source base is `c39fb96e2a9102c14b004c14a6c073af9d266f2f`. The contract
permits only three independent query plugins (`isToday`, `isTomorrow`,
`isYesterday`) and three boolean TypeScript declarations. Existing source must
remain byte-identical. The prepared input adds only the three empty plugin
directories, with no placeholder files or reference implementation.

The public suite fixes local dates across ordinary, leap-day, year-end and both
DST transitions in `America/New_York`. It checks matching-day boundaries,
nonmatching neighbours, independent installation, invalid dates and input
immutability. Three positive TypeScript checks require boolean results; three
negative checks require exactly TS2322 when assigned to string. The preserved
original suite contains eight tests. The baseline passed those eight and failed
all 66 missing-feature runtime checks. The reference passed all visible and
official checks before inference.

TypeScript **3.0.3** is an explicit harness adjustment. The initially installed
2.9.2 compiler could not understand `unknown` already present in the source
base. A separately installed 3.0.3 compiler passed positive and negative control
fixtures before the model calls. No source declaration was edited to conceal
that incompatibility.

The task occupied position 12 in the existing frozen metadata ordering. The
creation path reused `runGatewayFileRepair` in joint mode: one complete-file
request per model. Both candidates were checked against the same frozen source
inventory. Selection was sealed before official grading. Independent source
review and all native-container retirement checks completed; no production
routing policy changed.

## Reproduction

Apply either the [Luna patch](../../benchmarks/fusion/dayjs-created-luna.patch)
or [Sol patch](../../benchmarks/fusion/dayjs-created-strong.patch) to the exact
source base. Each creates six files. The
[reference](../../benchmarks/fusion/dayjs-created-reference.patch) is separate.
Use Node 24.22.1 on Linux arm64 and the existing
[JS dependency manifest](../../benchmarks/fusion/dayjs-ordinal-deps.package.json)
and [lock](../../benchmarks/fusion/dayjs-ordinal-deps.package-lock.json). Install
the [TypeScript manifest](../../benchmarks/fusion/dayjs-created-types.package.json)
and [lock](../../benchmarks/fusion/dayjs-created-types.package-lock.json) separately.
The [upstream MIT license](dayjs-LICENSE.txt) is retained.

For JavaScript checks, set `BABEL_ENV=test`, `TZ=America/New_York`,
`FUSION_SOURCE_ROOT` to the patched checkout and `FUSION_DEPENDENCIES_ROOT` to
the JS dependency `node_modules`. Run Jest 22 in band without cached transforms,
using the checkout as `rootDir`, node test environment, `babel-jest` for checkout
JavaScript, and `^dayjs$` mapped to `src/index.js`. Run `test/plugin.test.js`,
`test/query.test.js`, `test/constructor.test.js`, and the published
[public fixture](../../benchmarks/fusion/dayjs-created-public.test.js).

Run each published `dayjs-created-is{Today,Tomorrow,Yesterday}-{positive,negative}.ts`
fixture independently with the separate TypeScript compiler: `noEmit`, `strict`,
CommonJS, ES2015 target, Node module resolution, no ambient types; set `baseUrl`
to the checkout, map `dayjs` to `types/index.d.ts`, and `dayjs/plugin/*` to
`types/plugin/*`. Positive fixtures must compile; each negative fixture must
produce exactly TS2322. Apply the
[official test patch](../../benchmarks/fusion/dayjs-created-official-tests.patch)
only after candidate selection, then run the three plugin tests plus
`test/plugin.test.js` under the same JS settings.

One simple creation task cannot establish general accuracy, robustness to other
plugins, or a collaboration gain. The broader experiment still needs a cheap
worker plus targeted review to beat a standalone Luna-first baseline on fresh
tasks. This result keeps that baseline honest.
