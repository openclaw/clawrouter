# Scoped runner: fresh-response qualification

The first fresh-response smoke test of the integrated scoped runner failed its cost and latency gate. Both arms solved both cases, but both mixed-worker drafts needed a strong fallback after a malformed search anchor. The follow-up changes the prompt to state that search anchors must preserve leading tabs and spaces; admission remains strict.

Both tests use the same [already exposed, two-file xstrings task](fusion-mixed-file-confirmation.md) and two counterbalanced pairs. The candidate assigns the camel-case file to Luna (`openai/gpt-6-luna`) and the range file to Sol (`openai/gpt-6.1-sol`), with one fresh Sol fallback. The strong-only control uses the same whole-task prompt, with at most one public-feedback repair. Each selected patch must pass all 31 tests, including the 28 original tests. This is a small native-API smoke test, not a new-source evaluation or live ClawRouter gateway qualification.

## Original prompt

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers | 2/2 | $0.083185 | $0.116797 | 73.122 s |
| Strong-only | 2/2 | $0.013212 | $0.060300 | 33.678 s |

Both Luna batches omitted indentation from otherwise unique search strings. The exact line-anchor contract correctly rejected them. Both Sol batches admitted. The runner consequently paid for two fresh strong fallbacks, then passed.

The requests also show a cache distinction: the candidate's first calls wrote caches, and the subsequent control calls read a cache shared with the fallback prompt. The usage-priced difference therefore combines extra calls and cache state; normalized costs also penalize the extra calls. Neither cost basis nor elapsed time passed the gate.

## Explicit indentation prompt

| Route | Full passes | Usage-priced estimate | Normalized cost | Complete-route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped workers | 2/2 | $0.039212 | $0.055521 | 36.933 s |
| Strong-only | 2/2 | $0.042445 | $0.059838 | 30.709 s |

Both scoped drafts admitted and passed without fallback. Within this run, the candidate used 7.6% less usage-priced cost and 7.2% less normalized cost, but took 20.3% longer. The combined quality/cost/time gate therefore **still failed**. The observed reduction from two fallbacks to none supports the targeted prompt change; two pairs do not establish a general success rate.

Cache usage differed between the two studies. The original candidate had 34,744 cache-write and 34,744 cache-read input tokens; its control had no writes and 24,784 reads. In the corrected run, candidate totals were 22,416 writes and 22,416 reads, versus 12,424 of each for the control. Do not attribute the full before/after cost change solely to the prompt.

## Reproducibility

The original run made eight fresh native Chat Completions calls and six new native test executions. The corrected run made six fresh calls and four new test executions. Identical file/test/toolchain receipts were reused, and all selections were written before full grading. No new source/model downloads or hosts were used.

- Original protocol SHA-256: `fdf43c95e7217177acce7bd8f8221377038f412d6e2983577ab66708facbd46e`.
- Original result SHA-256: `2970c27289145ffacb76d8e38cb1503b90e10b5908c95c0c91461d47da143bb8`.
- Corrected protocol SHA-256: `aed3e657074f79562e5bdcc1944fbb74bc3dffaeef99f1320f6908fd3c11a058`.
- Corrected result SHA-256: `88466d93c8a28dc2f34f6190ea2b8cf5d14c0f7dab7e68378fded3e9e3c43cc0`.

Private raw receipts bind request bodies, response IDs, prices, stage-to-file hashes, complete test results and total spending. They are not bundled here; this report is not a public raw-receipt archive.

## Limits

The only prompt change clarifies how to copy source text after the line-number label. It does not trim whitespace, weaken anchors, change the test suite, or add model calls. Native request planning, reservations, raw usage and terminal responses are retained in private receipts. Prices are published-tariff estimates, not invoice reconciliation.

Complete-route timing includes the private native adapter's credential/process setup and verification, and is not deployed gateway latency. Reused verification receipts require identical source/test/toolchain bindings. Results from an already exposed task and two pairs do not establish broad superiority or justify changing deployment defaults.
