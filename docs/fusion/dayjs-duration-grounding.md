# Small-model duration repair: a correct critic finding was rejected

The first evaluated task in the next fixed-order Day.js cohort did not show a
fusion win. GPT-OSS 20B and standalone Luna both missed a mixed-component bug.
Luna's critic identified it, but quoted two fewer leading spaces than the actual
source. Strict grounding rejected the finding, so no repair was attempted. Sol
passed the original, public and official checks.

[Machine report](../../benchmarks/fusion/dayjs-duration-report.json).
The task is [Day.js #950](https://github.com/iamkun/dayjs/pull/950), at base
`81d4740511d47e34f891b21afeb0449ef8a28688`: ISO duration strings must include
weeks while preserving Day.js's existing 30-day-month convention.

## Fresh comparison

| Arm | Original tests | Public tests | Official tests | Logical cost, USD |
| --- | --- | --- | --- | ---: |
| GPT-OSS 20B | 21/21 | 10/12 | Not graded: public failure | 0.001502 |
| GPT-OSS + Luna review | 21/21 | 10/12 | Not graded: rejected review | 0.002512 |
| Standalone Luna | 21/21 | 10/12 | Not graded: public failure | 0.001061 |
| Standalone Sol | 21/21 | 12/12 | 22/22 | 0.019571 |
| Fallback policy | Same selected Sol candidate | 12/12 | 22/22 | 0.023144 |

Four physical calls cost **$0.023144**, using gateway client estimates. Logical
arms share the initial candidate and calls; do not sum the table. The policy
tries the reviewed candidate, then Luna, then Sol. Selection was sealed before
running official tests. No candidate was retried after those results.

Both smaller models captured weeks from the regex but left day captures as
strings. Consequently `P2M3W4D` serialized as `P2M421D` instead of `P2M25D`.
The critic correctly identified `days += this.$d.weeks * 7` at line 87. Its quote
had four leading spaces; the source had six. The full candidate was visible, so
this rejection was not caused by missing review context. The Sol patch converted
days to a number before adding weeks. Independent source review found no further
P0–P2 issue within the written contract.

The opt-in [indentation-normalization change](https://github.com/openclaw/clawrouter/pull/1977)
addresses this protocol failure while keeping strict matching as the default.
It does not establish a quality improvement by itself. The post-outcome
diagnostic below preserves these original results.

## Reproduce the candidate checks

Download the upstream source at the exact base above. Its archive SHA-256, size and
source file count are in the report. Apply one published
candidate patch to a clean source copy, then run the two listed original suites
and the [public fixture](../../benchmarks/fusion/dayjs-duration-public.test.js).
Use the existing [dependency manifest](../../benchmarks/fusion/dayjs-ordinal-deps.package.json)
and [lock](../../benchmarks/fusion/dayjs-ordinal-deps.package-lock.json), Node
24.22.1 on Linux arm64, Jest 22, Babel test mode, `TZ=UTC`, and the original Babel
configuration. Set Jest's `^dayjs$` module mapping to `<rootDir>/src/index.js` and
transform JavaScript with `babel-jest`. Run in band without cached transforms.
Apply the [official test patch](../../benchmarks/fusion/dayjs-duration-official-tests.patch)
only after selecting a candidate. Upstream source is covered by the
[retained MIT license](dayjs-LICENSE.txt).

This is one task, not a general performance claim. The surrounding cohort used
a fixed metadata order. Its next row was excluded before inference because a
preparation dump accidentally exposed reference source; no replacement was
chosen. Closed-model training overlap remains unknown. Raw provider receipts
stay private; the published patches, fixtures, hashes and costs support the
reported result.


## Post-outcome diagnostic: provider rejection, no verified repair

A [separate diagnostic](../../benchmarks/fusion/dayjs-duration-grounding-diagnostic.json)
repeated the critic call against the same candidate and visible feedback using
the landed opt-in. This time Luna returned an exact-indentation quote, so the
normalization path was not needed. Its explanation also inaccurately described
the cause as double counting; the actual defect is string concatenation.

The subsequent GPT-OSS revision request returned HTTP 400 with
`invalid_request_error`. It was not retried. No revised artifact reached tests,
and this run establishes no repair or quality improvement. The critic cost
$0.000395. The revision's **$0.002052 reservation remains unresolved and counted**:
usage reporting has null tokens and no cost basis, which does not prove a free
request. Two physical calls therefore consumed or reserved $0.002447.

A repeated critic call cannot isolate the causal effect of quote normalization.
The focused regression tests validate that behavior; this live diagnostic does
not. The fresh comparison above remains unchanged.

## A parser draft and a localized serializer repair

A later continuation kept the archived GPT-OSS 20B parser and assigned Luna
the remaining serializer failure. The parser retained ISO weeks, but its days
capture was a string. Serializing `P2M3W4D` added 21 to the string `"4"` and
produced `P2M421D`. Luna changed one line in `toISOString()` to convert days
to a number before adding the weeks. The two edits together passed the
updated upstream suite and 192 generated cases. [Serializer patch](../../benchmarks/fusion/dayjs-duration-serializer.patch)

| Parser | Serializer | Public /12 | Updated upstream /22 | Generated /192 |
| --- | --- | ---: | ---: | ---: |
| Original | Original | 4 | 21 | 32 |
| GPT-OSS 20B | Original | 10 | 21 | 48 |
| Original | Luna edit | 4 | 21 | 32 |
| GPT-OSS 20B | Luna edit | 12 | 22 | 192 |
| Luna | Luna edit | 12 | 22 | 192 |
| Mistral Small | Luna edit | 12 | 22 | 192 |

All rows passed the 21 original tests. The updated upstream suite overlaps
those tests. The 192 cases vary weeks, days, months, hours and minutes. They
check elapsed milliseconds, ISO output and the equivalent object input on
one package revision. The Luna and Mistral parser controls had identical
source. The Mistral serializer response reproduced its input.

The 192 generated cases all contain a week component. A separate
post-selection check compared nine week-free input spellings with the
original package. The small-model composition preserved four. For example,
it emitted `P2M` for `P2M0D` and `P2M4D` for `P2M04D`. Its unconditional
conversion also runs when there are no weeks to add. The upstream reference
had the same five differences. The original, the GPT-OSS draft and the
archived standalone Sol patch each preserved all nine. Sol performs the
conversion inside the weeks branch. Preserving the original spelling is
a stricter goal than passing the updated upstream tests.
[Week-free spelling checks](../../benchmarks/fusion/dayjs-duration-weekless.test.js)

As a post-selection control, we gated Luna’s conversion on the presence
of a week component and kept the original expression otherwise. This
evaluator-authored gate passed the public and updated upstream suites,
192/192 week-containing cases and all nine week-free checks. On an expanded
120-spelling week-free matrix, the raw composition preserved 49/120 and
the gated version preserved 120/120. Original Day.js and the archived
Sol solution also preserved 120/120. The gate required inspection and
zero new provider calls. It measures the effect of a known feature boundary;
the raw models did not discover the gate in these runs.
[Guard patch](../../benchmarks/fusion/dayjs-duration-week-guard.patch)
and [expanded spelling fixture](../../benchmarks/fusion/dayjs-duration-lexical.test.js).

Eight whole-file calls preceded the localized comparison. With original or
GPT-OSS source, both Mistral Small and Luna passed 10/12 public tests. Giving
them the actual and expected strings from the two failures still yielded
10/12. The localized calls used a 19-line serializer window, line-range
edits and a 1,024-token limit; the whole-file calls used full-file responses
and a 4,096-token limit. The experiment changes those factors together.

The archived GPT-OSS draft cost $0.001502 and the localized Luna call cost
$0.000378, totaling **$0.001880** for that path. The same serializer also
qualified with the archived $0.001061 Luna draft. The historical standalone
Sol solve cost $0.019571. Finding the localized result took ten new calls
costing **$0.013225**, in addition to the earlier archive. The component
checks reused the sampled edits and made zero provider calls.
[Per-call results and component checks](../../benchmarks/fusion/dayjs-duration-localized-report.json)

To reproduce the composed artifact, apply `dayjs-duration-cheap.patch`
followed by `dayjs-duration-serializer.patch` to the pinned Day.js base.
Copy the [generated tests](../../benchmarks/fusion/dayjs-duration-transfer.test.js)
to `fusion_transfer.test.js` at the root of that disposable source tree.
Use the Jest and Babel setup above with the public and generated fixtures.
Apply the existing upstream test patch for the 22-test updated suite.

For the gated control, apply `dayjs-duration-week-guard.patch` after the
serializer patch. Run the week-free fixtures separately from the week cases.
