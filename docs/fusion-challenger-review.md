# Cross-model review on the challenger panel

This experiment tests whether a strong model can improve a cheap draft beyond what either model achieves through self-review. The [qualified panel](fusion-review-comparison.md#qualified-challenger-inputs) contains one Kong, one repr and one TOML task. Their source context is fixed before inference, including the original files previously omitted from the Kong and repr prompts.

Both models in this run are from OpenAI; it does not measure cross-provider diversity. Each task uses the same five-call comparison:

- Generate a cheap Luna draft and an independent strong Sol draft.
- Ask Sol to review the cheap draft.
- Ask Luna to review the same cheap draft.
- Ask Sol to review its own draft.

This produces five reported outcomes from five physical calls: cheap-only, direct strong, cross-review, cheap self-review and strong self-review. The review outcomes each attribute their initial draft's cost and time, so their totals overlap. Prefix order alternates; review order rotates across the three tasks.

All calls use the same original source context, public verifier and import-anchor recovery. Review prompts include the actual public feedback without assuming that a draft passed. An unusable draft receives one labelled admission retry in its review slot. A failed review cannot replace a public-passing initial draft, but its attempt and cost remain in the record. These rules apply equally to all review policies.

All fifteen selections are fixed before any full grading. Exact matching outputs can reuse full-test receipts explicitly. Original model outputs remain private; publication includes generated patches and receipt identities. The public fixtures support accounting and controller replay. Receipt hashes identify private records; they do not independently reproduce or prove the native test results.

## Predeclared smoke target

A continuation lead requires:

- At least one real cross-model review rescue beyond the cheap draft, excluding retained prefixes and admission retries.
- At least one full-pass win against cheap self-review and direct strong.
- No source-level quality loss against strong self-review.
- No higher aggregate charged or normalized cost than strong self-review.

Latency is reported separately. This asks about quality at the same at-most-two-generation budget, and does not revise any earlier latency gate. A passing smoke result would justify two more complete panel repetitions; it would not qualify a production default. These tasks are already exposed development cases, not a fresh holdout or a population estimate.

Cost figures are usage-based tariff estimates, not provider invoices. Normalized cost removes cache-price effects; physical spending counts each generated draft once.


## Result

The predeclared smoke target failed. Cross-review produced one real repair (Kong), but no win over direct strong and one loss against strong self-review (TOML). No production qualification or automatic repeat is justified.

| Policy | Full passes | Charged estimate | Normalized estimate | Sum of attributed time |
| --- | ---: | ---: | ---: | ---: |
| Cheap only | 0/3 | $0.011263 | $0.009952 | 87.4 s |
| Direct strong | 2/3 | $0.170549 | $0.144318 | 110.8 s |
| Cross-review | 1/3 | $0.073778 | $0.170840 | 200.2 s |
| Cheap self-review | 1/3 | $0.017027 | $0.020372 | 181.7 s |
| Strong self-review | 2/3 | $0.236255 | $0.308460 | 250.2 s |

| Source | Cheap only | Direct strong | Cross-review | Cheap self-review | Strong self-review |
| --- | --- | --- | --- | --- | --- |
| Kong | Fail | Pass | Pass | Fail | Pass |
| repr | Fail | Fail | Fail | Fail | Fail |
| TOML | No artifact | Pass | Fail (admission retry) | Pass (admission retry) | Pass |

Cross-review's charged estimate was lower than direct strong, but its normalized estimate was higher and its total attributed time was 1.81 times longer. It also solved fewer tasks. Lower cached billing alone is not an efficiency win.

Kong's cross-review passed both suites after the cheap draft failed. Cheap self-review failed; the independent strong draft already passed. This is a local repair gain, not evidence of superiority to direct strong. On repr, the strong draft, cross-review and strong self-review passed the public suite but all missed preservation of a typed-nil interface field in the full regression suite. On TOML, the cheap draft failed source-anchor admission. The strong-model admission retry then broke an existing comment-indentation test, while the cheap-model retry passed. Neither retry counts as a review rescue.

The run made 15 physical model calls and 30 native checks. All fifteen selections were committed before full grading; identical full-test artifacts reused receipts. Physical model spending was $0.315797, not the sum of overlapping policy costs. The remaining campaign balance was $48.792323, including the previously reserved amount in cumulative accounting.

The [curated result](../test/fixtures/fusion/challenger-review-results.json) retains every attempt, selected artifact, verdict, timing, cost and patch identity. Fourteen admitted patches were reapplied to their original sources and matched the saved outputs. Private receipt replay checked all 15 model responses and 30 native receipts without new inference or execution. Public tests independently recompute the comparison and replay its artifact-selection decisions.

The next change is a separately qualified public regression contract for repr's typed-nil omission. Its full-test failure is now development evidence: it must not be relabelled as a fresh holdout. The current smoke result remains failed; any experiment with an expanded verifier needs a new protocol and unchanged controls.

## Research context

[GitHub's current Fusion documentation](https://docs.github.com/en/copilot/concepts/models/copilot-fusion) describes single-model execution, a judged cascade, and parallel critiques followed by revision. It also distinguishes effort levels and preserves conversation cache boundaries. This experiment isolates a simpler sequential review before adding parallel critics or a learned selector.

[RefineBench (ICLR 2026)](https://proceedings.iclr.cc/paper_files/paper/2026/hash/835b6c04ca2daaa1a682c2eaad4a70ea-Abstract-Conference.html) reports that targeted feedback helps refinement more reliably than unguided self-refinement. Its open-ended checklist tasks differ from these executable Go tasks, so its scores are not a baseline here. It motivates giving every reviewer the same actual verifier feedback.

[WILC (July 2026 preprint)](https://arxiv.org/abs/2607.29087) proposes selecting successor models for the current bottleneck and checking whether each transition improves the solution. Its reported gains do not establish gains for this implementation. The relevant next hypothesis is conditional escalation based on observable failure evidence, after the fixed-policy controls establish whether useful complementarity exists.

The [typed-nil contract qualification](fusion-repr-typed-nil.md) implements the subsequent repr verifier improvement.
