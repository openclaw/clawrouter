# Measure the complete verified repair workflow

The [conditional repair comparison](fusion-repair-timing.md) started from two saved failed drafts. This study starts from fresh initial calls and includes the entire path to a verified selection, including rejected generations and fallbacks.

Three independent arms run on each of three exposed tasks, with three repetitions per task:

- **Candidate:** retain the strong model for allocation-bound requests. Otherwise try a cheap draft, at most one cheap repair from visible feedback, and then a fresh strong fallback.
- **Current router:** the unchanged request-risk policy, which chooses strong for numeric or allocation constraints; other requests get a cheap draft and a fresh strong fallback.
- **Direct strong:** one independent strong-model attempt.

This deliberately tests relaxing the numeric guard when a source-bound native verifier is available. It changes routing as well as repair policy. The candidate therefore cannot isolate the contribution of repair from the contribution of routing. It is experimental and does not change a Worker default.

The controller and current router come from pinned published modules. Every arm makes its own new calls. Repairs receive the failed edit batch and visible diagnostics, then return a complete replacement batch against the original source coordinates. Missing drafts skip cheap repair. Provider and infrastructure errors stop the run; they do not authorize another attempt.

One successful visible warmup per task precedes all measured operations. Timing starts before routing and includes request preparation, budget admission, credential subprocesses, every model call, and all visible native verification. The final timing receipt write and hidden grading are excluded. All 27 public selections finish before hidden grading begins.

The frozen gate requires all 27 final outputs to pass. Candidate model cost must be at most 80% of each control on actual and normalized cost overall. Total and median workflow time must be at most 110% of each control, overall and on every task. Per-task costs are retained without requiring savings where the policy deliberately chooses the strong model.

All 27 outputs passed hidden grading, but the complete gate did **not** pass. Candidate model cost was 60.7% lower than direct strong and 40.8% lower than the current router. Total workflow time was 15.3% higher than direct strong and 34.5% higher than the current router. The first task also missed its per-task latency gate.

| Arm | Full passes | Model cost | Total workflow time | Median workflow time |
| --- | ---: | ---: | ---: | ---: |
| candidate | 9/9 | $0.016534 | 169.04 s | 15.55 s |
| current | 9/9 | $0.027910 | 125.71 s | 13.65 s |
| strong | 9/9 | $0.042093 | 146.63 s | 16.18 s |

| Task | Cost vs current | Total time vs current | Median time vs current | Total time vs strong |
| --- | ---: | ---: | ---: | ---: |
| structtag | 2.385× | 2.048× | 2.007× | 1.447× |
| varint | 0.997× | 1.094× | 1.064× | 1.044× |
| backoff | 0.122× | 1.047× | 0.920× | 0.965× |

Ratios below 1 favor the candidate. These are realized pipelines with independent initial generations, so different failure/repair frequencies can affect the comparison. The initial source context is checked equal across arms apart from the selected model; no drafts are reused.

On structtag, all three candidate initial drafts failed and were repaired, while all three current-router drafts passed immediately. Their initial request bodies were identical. These differing outcomes are observed data, not evidence that the policy caused initial-draft failures.

The candidate used 4 cheap repairs and 0 strong fallbacks. The unchanged router used 0 fallbacks. The study made 31 new model calls and 61 native verification invocations, costing $0.086537 in recorded model usage.

The [complete results and generated patches](fusion-full-repair-results.json) retain the full grid, charged failed calls, path counts, timing receipts and both control comparisons. Costs use frozen provider tariffs and recorded usage, not an invoice audit. Local runtime and credential overhead contribute to elapsed time.

These are three known tasks, not new held-out sources or production traffic. A passing local gate would justify broader evaluation, not a general quality or deployment claim. Raw receipts remain private; published hashes and patches identify evidence but cannot independently prove execution. No downloads, paid compute allocation or default-policy changes are part of the study.

A deterministic replay rechecked all 27 controller paths, 31 generation receipts and 61 native receipts without new model or native calls. It reproduced the failed gate. The result supports keeping the experimental route out of the default path and measuring paired initial drafts before attributing a causal latency effect to the repair policy.
