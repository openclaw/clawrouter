# Grounded-window rescue did not beat Luna-first fallback

This fixed-order cohort produced no accepted collaborative repair. One policy
result passed official checks through its Sol fallback; the locale policy failed
three official checks, and the last row stopped on a provider decoding error.
One other row was excluded before inference because its reference did not match
the frozen evaluation contract.

[Machine report](../../benchmarks/fusion/finding-window-cohort-report.json).

| Task | Rescue outcome | Policy official result | Policy cost, USD | Luna-first baseline cost, USD |
| --- | --- | --- | ---: | ---: |
| [Duration components #867](https://github.com/iamkun/dayjs/pull/867) | Critic request exceeded cap; no revision call | 20/20 through Sol | 0.015002 | 0.015002 |
| [Strict parsing #882](https://github.com/iamkun/dayjs/pull/882) | Excluded before inference | Not evaluated | 0 | Not evaluated |
| [Locale relative time #1964](https://github.com/iamkun/dayjs/pull/1964) | Revision failed compilation | 24/27 through Sol; rejected | 0.018982 | 0.017651 |
| [Partial-date parsing #873](https://github.com/iamkun/dayjs/pull/873) | Groq HTTP400, `json_validate_failed` | No candidate grading or Sol call | 0.002991 committed | Not evaluated |

Nine physical calls committed **$0.036975**: $0.035321 in settled client estimates
and a retained $0.001654 unknown reservation. The failed request's usage record
has no cost basis and null token counts; its numeric zero does not establish a
priced zero. No request was resent. These are gateway estimates, not invoices.
Logical policies share calls; do not add the table to physical spending.

## What the failures established

The first row's complete critic request was 10,132 bytes, beyond its shared
8,192-byte limit. Review stopped before reservation. The later rows used the
separately configured limits: 32,768 bytes for the critic and 8,192 for the
revision, retaining three surrounding lines per finding. That is a protocol
change between strata, not a randomized comparison. All initial Luna candidates
failed compilation after their line-range edits.

The locale critic correctly found a missing `formats` wrapper. Its revision
window ended at line30, while the object continued through line34. The small
worker inserted a closing brace before the remaining fields and still failed
compilation. Sol passed all40 visible checks but failed three official checks.
The visible suite deliberately tested localized, nonempty, nonthrowing output;
it did not certify every grammatical form. This is a concrete limit of the
verifier, not evidence that the policy succeeded.

Strict parsing was excluded without a model call or replacement. The reference
changes the UTC adapter outside the frozen source set, omits the required
TypeScript overloads, and replaces two preserved object-config tests. A different
implementation might satisfy the contract; the exclusion is a reference and
qualification mismatch, not proof that the task is impossible.

The four rows were selected at positions13–16 of the existing frozen metadata
ordering. Source contracts and public fixtures preceded reference inspection.
Selection preceded official candidate grading. Passing official results require
the exact expected roster; a failed Jest declaration can add a synthetic failure
entry and is retained as failure. A stale reference-roster name and a synthetic-failure roster mismatch were
reconciled against retained native output and retirement proofs without
repeating tests.
No production routing default changed.

## Reproduction

Each per-task machine report records its exact upstream base, candidate patches,
public fixture and separate reference/official test patches:

- [Duration report](../../benchmarks/fusion/finding-window-duration-components-report.json).
- [Locale report](../../benchmarks/fusion/finding-window-locale-rescue-report.json).
- [Partial-date report](../../benchmarks/fusion/finding-window-partial-date-report.json).

Apply a candidate patch to its exact base. Use Node24.22.1, Linux arm64,
`BABEL_ENV=test`, `TZ=UTC`, Jest22 in band without cached transforms, `babel-jest`,
and `^dayjs$` mapped to the checkout's `src/index.js`. Set
`FUSION_SOURCE_ROOT` to that checkout. Duration and partial-date cases reuse the
[ordinal dependency manifest](../../benchmarks/fusion/dayjs-ordinal-deps.package.json)
and lock; the locale case reuses the
[year dependency manifest](../../benchmarks/fusion/dayjs-year-deps.package.json)
and lock. The [upstream MIT license](dayjs-LICENSE.txt) is retained.

Run each published public fixture. Preserve `test/plugin/duration.test.js` and
`test/plugin/relativeTime.test.js` for duration; `test/locale.test.js` and
`test/plugin/relativeTime.test.js` for locales; `test/plugin/customParseFormat.test.js`
and `test/plugin/utc.test.js` for partial dates. Apply official test patches only
after selection, then run the preservation files plus the patched test paths.
Failed candidate patches are retained intentionally.
