# Six-source shared-draft repair comparison

This study broadens the earlier two-task shared-prefix experiment to six cached Go changes. Every source was retained before this run; the panel was not chosen from its fresh model outcomes. Three new draws per source give 18 comparisons, not 72 independent tasks.

Before inference, all six tasks were rebuilt with the current inspector. Their prompt, public-test and full-test contents matched the archived projections. Each reference passed public and full checks; every original source compiled and failed public checks. Requalification used 18 native checks and no model calls. All source archives and the runtime image were already cached.

Each comparison runs four outcomes:

- Cheap-only: a fresh medium-effort Luna draft and its public verification.
- Repair-first: reuse that draft; after public failure, allow one Luna repair and then one fresh Sol fallback if needed.
- Immediate fallback: reuse the same draft; after public failure, call Sol directly.
- Direct strong: an independent medium-effort Sol draft with public verification.

The two fallback branches share the exact initial draft. Tail order and the position of the independent strong call alternate across cases and repeats. Passing drafts produce identical cheap-only, repair-first and immediate-fallback outputs. Failed or invalid outputs remain in the data. No provider errors authorize retries or replacement samples.

All 72 selections are fixed before full grading. Byte-identical outputs from the same task can reuse a full-test receipt, with reuse recorded. Full tests cannot affect selection. These are previously exposed development tasks, so the full-test result is not a fresh holdout claim.

## Predeclared criterion

A development lead requires all 18 repair-first outcomes to pass full grading, at least two actual cheap repair calls, at least one successful cheap repair, and at least one full-pass improvement over the shared cheap-only draft.

Across the panel, both charged and normalized repair-first costs must be no greater than immediate fallback and at most 80% of direct strong. Total and median operation time must be no more than 110% of either control. Every source must also avoid a cost increase and stay within 110% of control total and median time. Control failures remain observations; they do not erase candidate failures. These criteria do not change an earlier failed gate or qualify production.

## Reading cost and time

Physical spending counts each shared draft once. The three shared-draft outcomes each include that draft's cost and elapsed time for attribution. Adding their attributed costs together double-counts shared work. Their timings are counterfactual branch totals from one shared operation, not independent full-request replications.

Operation time includes admission, credentials, generation, decoding and public verification. It excludes warmup and later full grading. Model prices are receipt-based estimates, not a provider invoice; normalized cost separates cache effects. Raw generation and native receipts remain private. Published hashes identify those receipts but do not independently prove execution.

## Recompute the development criterion

The public `summarizeSharedPrefixEvidence` helper checks the complete task/repeat grid, unique comparisons and physical calls, public verdict consistency, and shared cost attribution before computing the criterion. It distinguishes a successful cheap repair from a strong fallback or an already-passing draft.

```js
import {summarizeSharedPrefixEvidence} from '../scripts/fusion-shared-prefix-summary.mjs';

const summary = summarizeSharedPrefixEvidence(report.records, report.comparisons, {
  taskIds: report.sources.map(source => source.task),
  repeats: [1, 2, 3],
});
```

This validates report consistency. It does not authenticate model providers, execute patches or turn a small development panel into production evidence.

## Result

Repair-first passed **16/18** full grades. Cheap-only, immediate fallback and direct strong each passed **15/18**. The development criterion **failed**: the candidate did not pass every task, only one actual cheap repair occurred, and pgx exceeded the per-source latency limit against direct strong.

| Outcome | Full passes | Attributed model cost | Total operation time |
| --- | ---: | ---: | ---: |
| Cheap-only | 15/18 | $0.011266 | 293.40 s |
| Repair-first | 16/18 | $0.012432 | 314.33 s |
| Immediate fallback | 15/18 | $0.020136 | 314.60 s |
| Direct strong | 15/18 | $0.128313 | 293.07 s |

These costs overlap: each of the first three rows attributes the same initial drafts. Physical spending for all 38 model calls was **$0.149615**, with 58 native checks. Repair-first cost 38.3% less than immediate fallback and 90.3% less than direct strong on the charged basis. Its aggregate time was approximately equal to immediate fallback and 7.3% greater than direct strong. Aggregate speed does not erase the failed per-source limit.

All failures were on pgx. Two cheap drafts passed public checks but their full runs timed out in `TestBGReaderTimeoutErrorWhileReadWaiting`. These are incomplete runtime outcomes, not complete test passes. The third cheap draft failed public checks; one cheap repair then passed public and full grading. The matched fresh strong fallback and all three direct-strong pgx outputs were rejected for ambiguous source anchors, before native verification. Those charged calls remain failures; they are not evidence of semantic test failures in executable strong-model patches.

The one observed rescue is useful evidence for cheap self-repair. It is not a replicated gain or proof that combining different models improves capability. The public verifier's two false acceptances are the more immediate constraint: fixing its coverage matters before expanding orchestration.

The [curated results and all 34 applicable patches](../test/fixtures/fusion/fusion-broad-paired-results.json) retain all outcomes, including the four rejected artifacts. Zero-call replay revalidated all 38 generation receipts, 58 native receipts and 72 selections. Every exported patch reapplied to byte-identical candidate files. The run used no new downloads or compute allocations, and made no Worker, deployment or routing-default change.

The subsequent [waiting-reader contract qualification](fusion-pgx-waiting-reader.md) addresses the two public false acceptances without changing this study's recorded outcomes.

The later [Go import-anchor qualification](fusion-go-import-anchors.md) recovered all four rejected strong outputs through a constrained blank-line correction. It is reported separately; these original scores are not revised.
