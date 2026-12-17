# Small-provider cohort: no fusion win

This fixed-order cohort evaluated two Day.js tasks and excluded two before
inference. Neither GPT-OSS 20B draft nor its Luna-reviewed revision passed.
Standalone Luna passed one task; Sol passed both. The nine physical calls cost
**$0.065473** on the frozen gateway client-estimate basis, not provider
billing statements. These two tasks provide no evidence for promoting this fusion
configuration.

[Full cohort report](../../benchmarks/fusion/small-provider-cohort-report.json).
The four rows were positions 5–8 of the previously frozen SHA-256 metadata
ordering, with no replacements or outcome-based selection.

| Logical arm | Accepted / evaluated | Total logical cost, USD |
| --- | ---: | ---: |
| GPT-OSS 20B | 0/2 | 0.003154 |
| GPT-OSS + Luna critic/revision | 0/2 | 0.006192 |
| Standalone Luna | 1/2 | 0.002971 |
| Standalone Sol | 2/2 | 0.056310 |
| Tested fallback policy | 2/2 | 0.028734 |
| Public-gated Luna-first fallback replay | 2/2 | 0.022542 |

These are overlapping logical arms; their costs must not be added. The tested
policy tries the reviewed candidate, then Luna, then Sol, using only public
verification for selection. The last row is a deterministic replay from the
independent control outputs and public gates, not an additional prospective
execution. It shows that simply trying Luna before Sol would have cost less on
this sample. A fallback saving against always-Sol is not a collaboration gain.
The [separate post-outcome duration diagnostic](dayjs-duration-grounding.md#post-outcome-diagnostic-provider-rejection-no-verified-repair)
is excluded from every cohort total.

## Year formatting task

[Day.js #1953](https://github.com/iamkun/dayjs/pull/1953) requires `YYYY` to pad
nonnegative years below 1000 without changing other formatting behavior. The
base was `cbe91fd1087767337ff1089325c96bf2a1915eac`.
[Machine report](../../benchmarks/fusion/dayjs-year-report.json).

| Arm | Compiler | Original | Public | Official | Logical cost, USD |
| --- | --- | --- | --- | --- | ---: |
| GPT-OSS draft | Fail | Not run | Not run | Not graded | 0.001652 |
| Reviewed GPT-OSS revision | Fail | Not run | Not run | Not graded | 0.003680 |
| Standalone Luna | Pass | 74/74 | 15/15 | 74/74 | 0.001910 |
| Standalone Sol | Pass | 74/74 | 15/15 | 74/74 | 0.036739 |

Five physical calls cost $0.042329. The draft removed the surrounding object
declaration and `YY` entry while replacing `YYYY`, making the file invalid.
The critic correctly identified that syntax defect. The revision was admitted
as an edit but inserted an object fragment at an unrelated line, so compiler
verification rejected it. An admitted edit is not a verified repair.

Luna and Sol each made a one-line change using the existing padding helper.
They preserve zero, larger years and negative-year behavior within the written
contract. Independent source review found no P0–P2 issue in those candidates.
All candidate selections were sealed before official checks. The original
strict-quote runtime was used throughout this cohort; the later indentation
option was not applied retrospectively.

To reproduce, obtain the exact base, apply the desired
[candidate patch](../../benchmarks/fusion/dayjs-year-luna.patch), and use the
[pinned package manifest](../../benchmarks/fusion/dayjs-year-deps.package.json)
and [lock](../../benchmarks/fusion/dayjs-year-deps.package-lock.json). The native
runs used Node 24.22.1 on Linux arm64, Jest 22 in band without cached transforms,
Babel test mode and `TZ=UTC`. Run the contract's display, parse and get-set
suites, then the [public fixture](../../benchmarks/fusion/dayjs-year-public.test.js).
Use `babel-jest` and map `^dayjs$` to `<rootDir>/src/index.js`. Apply the
[official test patch](../../benchmarks/fusion/dayjs-year-official-tests.patch)
only after selecting the candidate. Full repository suites and training-data
contamination were not assessed. The upstream [MIT license](dayjs-LICENSE.txt)
is retained.

## Other fixed rows

- [Duration #950](dayjs-duration-grounding.md): both smaller models failed mixed
  week/day serialization. The critic's correct finding was rejected because
  its quote omitted two indentation spaces; Sol passed.
- [Offset #957](https://github.com/iamkun/dayjs/pull/957): an overly broad metadata
  dump accidentally exposed the reference patch before public-contract freezing.
  Excluded without source acquisition, model calls or a replacement row.
- [Custom timezone format #1160](https://github.com/iamkun/dayjs/pull/1160): the
  reference adds a substantive TypeScript overload outside the frozen editable
  JavaScript set. Excluded without model calls or expanding scope after seeing
  the answer. Pre-reference qualification corrected a calendar-dependent clock
  fixture and two timestamp literals; no original assertions were dropped.

The immediate lesson is limited: this small worker's editing failures outweighed
its token-price advantage here. More reliable editing or better task selection
needs a new prospective comparison. These results do not establish that any
fusion configuration generally wins or loses.
