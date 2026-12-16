# Compare cheap repair with matched strong controls

The [earlier repair study](fusion-cheap-repair.md) established a model-cost saving on two saved failures, using historical strong fallbacks. This follow-up measures fresh calls and gives the strong repair model the same failure information.

Three arms run on each of the same two exposed failed drafts:

- Luna repair: original files, rejected edits and visible diagnostics.
- Sol repair: the same prompt and settings, with only the model changed.
- Sol fresh: the original task without the rejected proposal or failure feedback.

Each arm has three new calls per case, for eighteen independent generations. Order rotates so every arm occupies each position once per case. One successful combined-visible warmup per case precedes timing. Every public selection finishes before hidden grading begins; hidden tests never trigger a repair or select a model.

The timer starts before per-call budget admission and local request preparation. It includes the credential subprocess, provider call, response decoding and combined original/public verification. Writing the final timing receipt and hidden grading are outside the timer. This measures the local caller's conditional repair stage. It excludes the already completed failed draft and does not reconstruct full-workflow latency.

The frozen gate requires all eighteen outputs to pass. Luna must cost at least 20% less on actual and normalized prices, both for the new stage and when the reused original draft cost is attributed. Median and total stage time must stay within 110% of each strong control, both per case and overall. Failed generations and checks remain charged and retained.

All eighteen outputs passed original/public verification and then hidden grading. The predeclared gate passed against both controls overall and on each case.

| Arm | Full passes | New model cost | Cost including reused drafts | Total stage time | Median stage time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Luna repair | 6/6 | $0.002823 | $0.005556 | 72.06 s | 12.35 s |
| Sol matched repair | 6/6 | $0.034033 | $0.036766 | 90.27 s | 14.93 s |
| Sol fresh fallback | 6/6 | $0.030314 | $0.033047 | 90.41 s | 14.18 s |

Compared with matched-feedback Sol, Luna used 91.7% less new model cost, or 84.9% less after attributing the failed drafts, and 20.2% less total conditional-stage time. Against fresh Sol, those reductions were 90.7%, 83.2% and 20.3%. Median stage times were also lower against both controls.

The complete study cost $0.067170 in new model usage and ran 38 native verifications, including two warmups. Receipt replay re-audited all 18 generations and 38 source/suite-bound native receipts without further calls. All 18 output patches were reconstructed against their retained originals.

The [complete results and output patches](fusion-repair-timing-results.json) retain all outcomes, cost bases, timing receipts, source identities and the two comparisons. The existing published paired-efficiency helper independently recalculates both comparisons from the recorded rows.

These are repeated repairs of two known failures, not eighteen new tasks. No population, production or general heterogeneous-fusion superiority claim follows. The original prefix costs are reused for comparison and are not paid again. New spend counts only the eighteen new generations. Costs use frozen provider tariffs and recorded usage, not an invoice audit. Local verification and credential overhead affect measured latency; model-only time is reported separately for diagnosis.

Raw provider/native receipts remain private. Public hashes and patches identify the evidence and detect changes but cannot independently prove execution. No Worker default, provider configuration or deployment changes.

The [complete-workflow follow-up](fusion-full-repair.md) adds fresh initial drafts. All 27 outputs passed, but its routing-plus-repair policy failed the latency gate. The conditional-stage saving above is therefore not a demonstrated complete-workflow saving.
