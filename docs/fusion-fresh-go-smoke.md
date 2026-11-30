# Fresh Go Fusion smoke test

A new historical CLI repair passed in all three policies. The cascade cost **46.07% less than strong-only**, but fixed cheap repair was better: **83.21% less cost and 42.80% less time than the cascade**. This single-task result supports retaining the cheap control. It does not establish a benefit from more complex routing.

| Policy | Full pass | Calls | Model cost USD | Warm workflow seconds |
| --- | ---: | ---: | ---: | ---: |
| Cheap → cheap → cheap | 1/1 | 2 | 0.003497 | 35.167 |
| Strong → strong → strong | 1/1 | 2 | 0.038631 | 65.454 |
| Cheap → cheap → strong | 1/1 | 3 | 0.020833 | 61.481 |

All policies stopped at the first public pass, with a three-call ceiling. The cheap model was `openai/gpt-6-luna`; the strong model was `openai/gpt-6.1-terra`. Both controls needed a second attempt. The cascade's two cheap attempts failed before its strong fallback passed. There were zero public false accepts. These are three runs of one task, not three independent tasks or repeated confirmation.

## Qualification and isolation

The task repairs [typed acquisition failure diagnostics](https://github.com/openclaw/gitcrawl/commit/b9680d15be0f1deadbb4a623ebe998127056f407). A pre-inference audit found no earlier model exposure for its source revisions or task identity. The author changelog supplied the requirement; no generated acceptance tests were used.

The original test contains nine named cases. Alternating original rows formed five public and four withheld cases before inference. Both sides include provider calls and rejected input. The test setup, body, assertions and row expressions remain original; selecting all rows returns the original source bytes. The fixed reference passed and the broken parent failed independently on public, withheld and full partitions. Their native receipts contain 6, 5 and 10 test entries respectively, including the parent test, with no skips.

An initial qualification could not compile because its cached dependency closure covered the GitHub package but not the CLI. That failed result remains separate. The corrected fixture reused exact local dependency versions, verified every module, and passed the original full test before requalification. It used the existing compiler and sandbox with no downloads or new compute allocation.

Every model received the same original production files and public test rows. Repair feedback contained public results only. All seven calls and public checks finished before full grading. Model configurations, native verifier and attempt ceilings stayed fixed across arms.

## Accounting and limits

The [machine-readable evidence](fusion-fresh-go-smoke.json) retains every call's token usage, tariff, charge, public outcome and elapsed time, plus all qualification outcomes and provenance hashes. New spend was **$0.062961**. Campaign settlement is **$338.050507 of $400**, leaving **$61.949493** with zero outstanding reservation. Costs use returned usage and frozen tariffs, rounded upward per call; they are estimates rather than provider invoices.

Warm workflow time includes inference, accounting, native candidate compilation, public checking and cleanup. It excludes initial warmup, qualification and deferred full grading. It is not production service latency. The cascade was 6.07% faster than strong-only on this draw, but both were slower and more expensive than cheap-only.

This is a newly exposed historical task, one draw per arm in fixed order. It supplies no population estimate, routing superiority over the cheap control, or production qualification. Defaults and deployments remain unchanged. Private paths, prompts, completions and harness sources are omitted; the published evidence supports arithmetic verification, not independent end-to-end reproduction.
