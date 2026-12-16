# Repeating the cheap-first codec comparison

The [initial codec trial](fusion-base36-append.md) found a passing cheap draft at lower model cost. This follow-up repeats the unchanged task five times per arm. It tests run-to-run consistency on one task; it does not add five new tasks or establish broader transfer.

The five-pair result **does not support the cheap-first policy's reliability**. It passed **3/5** final evaluations, while direct Sol passed **5/5**. The policy cost less, but failed the predeclared requirement that every pair pass. The successful pilot remains a single-run result.

## Results

| Repeat | Cheap draft passes visible checks | Cheap repair | Final cheap policy | Direct Sol | Cheap policy cost | Direct Sol cost |
| ---: | --- | --- | --- | --- | ---: | ---: |
| 1 | No | Attempted; still incorrect | Fail | Pass | $0.002501 | $0.009898 |
| 2 | No | Attempted; passed | Pass | Pass | $0.002687 | $0.009618 |
| 3 | Yes | Skipped | Pass | Pass | $0.001559 | $0.009818 |
| 4 | No | Attempted; failed compilation | Fail | Pass | $0.005369 | $0.011108 |
| 5 | Yes | Skipped | Pass | Pass | $0.001686 | $0.008678 |

The initial cheap draft passed the visible gate in only two rounds. One repair recovered round 2. In round 1 the repair compiled but still failed the public prefix, leading-zero and capacity checks. In round 4 the repair used `clear`, which is unavailable under the module's Go 1.18 language setting. Both remaining failures were visible to the verifier; no accepted cheap candidate later failed the hidden suite. The summary therefore records **zero false accepts and two lost strong successes**.

All attempts remain charged. Aggregate cheap-policy cost was **$0.013802**, versus **$0.049120** for direct Sol. Cache-normalized estimates were **$0.014818** and **$0.076770**. These lower prices do not qualify as a gain because the cheap policy lost two passing outcomes. The frozen and public summary gates both return false.

The run used **13 model calls and 36 native verification attempts, including compile failures**, with **$0.062922** total new estimated model spend. Every initial request within an arm had the same body, and all 13 provider response IDs were distinct. The pilot is excluded from these totals. All initial and repaired candidate artifacts are retained in the [manifest](fusion-codec-replications.json), including failed candidates, exact patch hashes, native receipt hashes and accounting.

Request time also did not improve: the median sum of model-request wall time per workflow was **29.2 seconds** for the cheap policy versus **22.6 seconds** for direct Sol. Across the five workflows the sums were **174.5** and **112.1 seconds**. These descriptive timings include provider/network waiting and exclude native verification; this was not a controlled end-to-end latency benchmark.

## Frozen design

Each pair contains a Luna draft and a Sol draft. Their order alternates between rounds. Every request uses the same original source, module language version and nine public groups; no previous solution or run outcome is supplied. All ten drafts finish before screening starts. All visible screening finishes before any optional repair. All repairs finish before hidden evaluation.

The cheap policy permits one Luna repair after an original/public test failure. Missing artifacts get no retry, and the ten hidden groups cannot trigger a repair. Every final candidate must pass the original suite, all public groups and all hidden groups. Failed candidates and their full model cost remain in the totals.

## What changes next

Do not promote this cheap-only repair policy from the pilot result. The verifier correctly rejected the remaining failures, so the next prospective comparison should exercise the existing verified cascade's strong fallback after an unresolved visible failure. That alternative has not been qualified by this experiment. Five repetitions on one selected task also do not estimate general production reliability.

## Reproduce the summary

The machine-readable report contains the declared task IDs and repeat numbers separately from its outcome rows. `summarizePairedCostReplications` validates the complete grid, rejects missing/duplicate pairs and counts costs even when a candidate fails. It reports public false accepts, control wins and costs at both recorded and cache-normalized prices.

```js
import { readFileSync } from 'node:fs';
import { summarizePairedCostReplications } from './scripts/fusion-repeatability-summary.mjs';

const data = JSON.parse(readFileSync('docs/fusion-codec-replications.json', 'utf8'));
console.log(summarizePairedCostReplications(data.records, data.design));
```

The frozen experiment's local gate requires every pair to pass and aggregate cheap cost to be at most half the direct strong cost. The public summary additionally applies that cost ceiling to cache-normalized prices. Neither result authenticates supplied measurements or proves production reliability. Pricing uses pinned tariff estimates, not verified invoices; native execution, test development and independent review are excluded.

A [prospectively frozen follow-up using the existing verified cascade](fusion-codec-cascade.md) exercises a fresh strong fallback after unresolved visible failures. Its new generations and results remain separate from this failed qualification.
