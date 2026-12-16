# Low-effort drafting in the full verified workflow

The [initial-draft experiment](fusion-prefix-effort.md) found a low-effort lead on ordered-map. This follow-up measures complete workflows, including any repair, fallback and verification costs.

Two previously exposed tasks, structtag and ordered-map, each receive three independent runs of three policies:

- Candidate: GPT-6 Luna with low effort, then at most one Luna repair with medium effort, then a fresh GPT-6.1 Sol fallback with medium effort.
- Current route: Luna with medium effort, then a fresh Sol fallback with medium effort.
- Direct strong: one Sol draft with medium effort.

Each policy stops after passing public verification. A missing candidate artifact skips cheap repair. The published caller-side controller owns the sequence and call limits; no transport retries or failed draws are discarded. The candidate changes both first-draft effort and repair policy relative to the current route. This is a policy comparison, not an isolated causal estimate of either change.

Model context is identical except for model and reasoning effort. Repair receives rejected edits and public feedback against the unchanged original files; fresh fallback receives neither. Each run generates its own initial draft. Arm order rotates within each task. All eighteen public selections finish before any hidden grading.

The full operation timer starts before routing and includes admission, credentials, every model call, decoding and public checks. One warmup per task precedes measurement. Hidden grading is outside that timer. The published summary uses the lower median (the lower of the two middle observations for six runs per arm); both total and lower-median time are gated.

The frozen gate requires all eighteen full passes. Against both controls, candidate aggregate actual and normalized model cost must be at most 80%, and total and lower-median time must be at most 110%. Each task must also meet both latency limits. The gate **did not pass**. The retained full-grading failures were: ordered-map repeat 1 current.

| Policy | Full passes | Model cost | Full operation time | Lower median |
| --- | ---: | ---: | ---: | ---: |
| candidate | 6/6 | $0.002159 | 75.25 s | 11.32 s |
| current | 5/6 | $0.003193 | 90.48 s | 13.50 s |
| strong | 6/6 | $0.034284 | 88.18 s | 14.35 s |

| Candidate versus | Actual cost ratio | Normalized cost ratio | Total time ratio | Lower-median ratio |
| --- | ---: | ---: | ---: | ---: |
| current | 0.676x | 0.717x | 0.832x | 0.838x |
| strong | 0.063x | 0.052x | 0.853x | 0.789x |

The per-task result reverses: structtag candidate total time was 1.122x Sol and its median was 1.213x, both above the 1.1 ceiling. Ordered-map total time was 0.614x Sol and its median was 0.602x. The pooled improvement therefore does not qualify the policy for both tasks.

No candidate entered its repair or fallback branch. This run therefore measures the initial-draft path of the configured workflow; it provides no new evidence for the effectiveness of repair or fallback.

The candidate made 0 cheap repair calls and 0 strong fallback calls across six workflows. The complete experiment used 18 physical model calls and 38 native checks, costing $0.039636 in new model usage. All calls, including rejected generations, are charged to their policy. Costs use frozen tariffs and provider usage records; this is not a billing invoice audit.

The [complete results and output patches](fusion-low-effort-workflow-results.json) retain every selected outcome and generated artifact. Deterministic replay reproduced the controller decisions and checked all model and native receipts without new calls. Public hashes identify private execution receipts; the raw receipts are not published.

This is development evidence on two exposed tasks. It does not establish generalization, workload-wide latency or a production rollout. Routing defaults and numeric guards remain unchanged. Wider task coverage and independent replication remain necessary before promotion.
