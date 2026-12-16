# Compare repair policies using the same fresh draft

The [independent full-workflow trial](fusion-full-repair.md) had different initial draft outcomes in its policy and control arms. This follow-up uses the [shared-prefix helper](fusion-shared-prefix.md) to compare repair choices from the same initial result.

The study freezes six new cheap-model drafts on each of two known tasks: structtag and ordered-map. Every draft is retained, including immediate passes. After each failed non-null draft, one branch tries cheap repair and then fresh strong fallback if necessary; the other branch goes directly to a fresh strong fallback. A missing draft skips cheap repair in both branches. A separate direct-strong call is an independent control for each case.

Both policy branches reuse the prefix's artifact, verification and measured time. A passing prefix requires no tail calls in either branch. Branch order and direct-control order alternate. The published helper owns the control flow; the driver owns provider admission, native verification and receipts.

There are twelve fresh prefixes and thirty-six policy outcomes. The two shared-prefix outcomes for each case are correlated; they are not independent end-to-end requests. Controller elapsed fields include invocation and public verification, while between-branch orchestration and hidden grading are excluded. This is not a replication of the previous independently timed full-request measurement. Physical spend counts each prefix once. Policy-attributed costs include that prefix for both branches. Attributed elapsed time adds the measured prefix time to the measured branch time, including the small cached-prefix controller replay overhead.

All public selections finish before hidden grading. An identical source/test closure can reuse one hidden receipt; such reuse is explicit. It never reuses a model response. The ordered-map verifier was first qualified against a known working implementation and the original source missing the requested APIs.

The frozen gate requires every selected outcome to pass and at least two actual cheap repair calls. Against both immediate fallback and direct strong, aggregate actual and normalized attributed cost must be at most 80%, while total and median attributed time must be at most 110%. Each task must have no cost regression and must stay within the same latency ceiling.

All 36 selected outcomes passed hidden grading. The frozen all-control gate did **not** pass: ordered-map total attributed time was 27.7% higher than direct strong, exceeding the per-task 10% ceiling.

| Policy | Full passing outcomes | Attributed model cost | Attributed controller time | Median controller time |
| --- | ---: | ---: | ---: | ---: |
| repair-first | 12/12 | $0.008312 | 214.38 s | 17.56 s |
| strong-fallback | 12/12 | $0.035600 | 225.36 s | 17.56 s |
| direct-strong | 12/12 | $0.068418 | 204.78 s | 16.97 s |

| Control | Attributed cost ratio | Total time ratio | Median time ratio |
| --- | ---: | ---: | ---: |
| strong-fallback | 0.233× | 0.951× | 1.000× |
| direct-strong | 0.121× | 1.047× | 1.035× |

Against immediate strong fallback on the same drafts, repair-first used 76.7% less attributed model cost and 4.9% less total attributed time, with equal medians. Both tasks met that incremental comparison. Against direct strong, aggregate attributed cost fell 87.9% and aggregate time rose 4.7%; the ordered-map per-task latency regression still failed the full gate.

8 of 12 prefixes passed visible verification immediately. The study exercised 4 physical cheap repairs. It made 32 physical model calls and 62 native checks for $0.106627 in new model usage. Summed policy-attributed cost is $0.112330; that larger number repeats the shared prefixes and is not actual spending.


The [complete results and physical-generation patches](fusion-paired-prefix-results.json) separate actual spending from attributed costs. Costs use frozen tariffs and recorded provider usage, not an invoice audit. Public hashes and patches identify the evidence; private execution receipts cannot be independently verified from them alone.

These are two exposed tasks. The study does not establish population performance, independent-request latency or a production rollout. Routing defaults and numeric guards remain unchanged.

Deterministic replay rechecked twelve shared-prefix controller comparisons, twelve direct controls, all 32 generation receipts and all 62 native receipts, without new model or native calls. This confirms the accounting and recorded decisions; it does not turn the failed all-control gate into a production qualification.

The [initial-draft effort follow-up](fusion-prefix-effort.md) tests whether lowering Luna reasoning effort reduces the ordered-map prefix cost and latency. It measures independent drafts before any repair.
