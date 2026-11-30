# vCard regression acceptance study

The cheap-first cascade passed two of three complete task runs; strong-only
passed all three. Every initial draft passed the public checks, so the cascade
never invoked a strong model. The two rejected final drafts broke existing
invalid-UTF-8 behavior. This study does not establish a Fusion gain or authorize
production promotion.

## Task and qualification

The [original Clawdex change](https://github.com/openclaw/clawdex/commit/b34f23aa37f44f78e8de653955e41459878bc876)
repairs category escaping and the 75-octet physical line limit in vCard exports.
The task was previously excluded from this campaign for external imports.
An offline qualification recovered one missing module metadata file from a
pinned local Git revision, matched its original Go checksum, and reused the
exact cached dependency. No source downloads, substituted versions or new
compute resources were used.

The unmodified parent failed and the reference passed each native partition:
two public category tests, ten withheld tests, and their twelve-test union.
The withheld set contains the new physical-line regression and nine other
original test functions. Function bodies and assertions were preserved. All
qualification and candidate receipts contain complete counts with no skips.
A campaign exposure scan found no prior model use of this task revision; this
is not evidence of absence from model training data.

## Method

Three rotated draws compared each fixed policy: cheap → cheap → cheap,
strong → strong → strong, and cheap → cheap → strong. Each workflow stops on
its first public pass. All policies received the same original implementation,
author requirements and public tests. Full grading ran only after all model
calls finished. The models were `openai/gpt-6-luna` and
`openai/gpt-6.1-terra`, using the campaign's frozen tariffs.

## Results

| Policy | Complete task passes | Calls | Model cost (USD) | Measured workflow time |
| --- | ---: | ---: | ---: | ---: |
| Cheap-only | 2/3 | 3 | $0.002072 | 27.418 s |
| Strong-only | 3/3 | 3 | $0.014549 | 30.412 s |
| Cheap-first cascade | 2/3 | 3 | $0.002044 | 26.376 s |

Times are totals across three draws. They include model calls and public
verification, and exclude initial qualification, warmup and subsequent full
grading. Nine draws on one task do not establish population accuracy or
latency. The cheaper policies fail the correctness requirement.

The second cheap-only draw failed `TestFoldedInvalidUTF8DoesNotHang` and
`TestWriteLongInvalidUTF8Name`. The third cascade draw failed
`TestFoldedInvalidUTF8DoesNotHang`. Both are original compatibility tests,
unchanged by the reference patch. There were no provider failures or invalid
verification receipts. All other complete runs passed all twelve tests.

The [complete nine-row data](fusion-vcard-regression-study.json) retains every
call's usage, cost, outcome, failed test names and qualification hashes. The
new calls cost **$0.018665**. The reconciled campaign total is **$338.248388**
of **$400**, with **$61.751612** remaining and no outstanding reservations.

## Interpretation and next test

Public acceptance prevented escalation even when a draft broke existing
behavior. The cascade therefore behaved as cheap-only in this study. Its
small cost and timing differences are not evidence of model collaboration.

Running unchanged repository tests before accepting a draft is the next
acceptance-policy test. Those tests were withheld here; no policy using them
has been executed or credited with a recovery in these results. Any follow-up
on this task is exposed development evidence and requires new task evaluation
before a general claim. Fusion defaults and deployment are unchanged.
