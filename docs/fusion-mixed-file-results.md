# Scoped mixed-model composition on one real repair task

The predeclared gate **passed**. This compares a fixed two-model file assignment with one strong model on the complete task; it is one task from one repository, repeated twice, not general routing or production qualification.

The task combines two documented xstrings regressions: camel-case initials after separators and inclusive translation-range endpoints. It uses the cached v1.5.0 source and a locally qualified reference patch, following the [upstream behavior descriptions](https://github.com/huandu/xstrings/releases/tag/v1.6.2). All 28 original tests remain, with three added test groups. The separate replacement-character change is outside this qualified task.

## Comparison

The candidate dispatches Luna medium for `convert.go` and Sol medium for `translate.go` concurrently. Workers see their assigned original file, necessary read-only helpers and the same public requirements. Their scoped anchored edits are composed against the same frozen originals; only the complete combined patch is publicly verified. A missing, inadmissible or failing combination permits one fresh Sol medium full-task fallback.

The control uses Sol medium on both files, with at most one same-model repair after public failure. Both policies use the same 8,192-token output cap. Provider or verifier exceptions stop execution after started siblings settle. Route order is reversed across the two repetitions; no outputs are shared between policies. All four selections precede full-suite grading.

| Policy | Full-suite passes | Usage-priced cost | Cache-normalized cost | Total route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped mixed models | 2/2 | $0.027757 | $0.037196 | 41.978s |
| Whole-task strong model | 2/2 | $0.044478 | $0.062147 | 42.218s |

Ratios (mixed/control): usage-priced cost 0.6241, normalized cost 0.5985, route time 0.9943. Full-passing combinations with contributions from both models: 2.
The 0.240-second difference in total time is small; these two repetitions do not establish a speed advantage.
The gate requires both candidate outputs to pass full tests, at least one verified contribution from each assigned model in a selected combination, and no higher total cost on either basis or route time than the strong control.

| Repetition | Policy | Full suite | Selected stages | Route time |
| --- | --- | --- | --- | ---: |
| xstrings-1 | mixed-files | pass | draft | 21.682s |
| xstrings-1 | strong | pass | strong-initial | 20.200s |
| xstrings-2 | strong | pass | strong-initial | 22.019s |
| xstrings-2 | mixed-files | pass | draft | 20.296s |

## Reusable composition API

The opt-in [scoped composition helper](fusion-scoped-edit-composition.md) accepts one worker per editable file and verifies the complete combined patch. Both measured combinations were replayed through that public API with identical files, edits and two contributors, using the retained verdicts and no additional model or native calls.

## Evidence and limits

- Assignment is fixed by file and model. It is not a learned coordinator. Independently generated outputs, small sample size and timing variation limit causal and general claims.
- A dual contribution requires changed source in both assigned files and a selected combination passing public and full tests. Falling back to a whole-task answer does not qualify.
- Every dispatched call is included in cost. This run used no fallback or repair calls. Route time includes dispatch, sibling settlement, decoding, composition, public verification and caller overhead. Full grading happens afterward.
- Execution used 6 physical model calls and 9 native checks, costing $0.072235.
- Raw responses, scoped admission, import-anchor recovery, group settlement, request bodies and published-controller decisions were replayed. Each result is bound to its recorded selection, costs and timing; no extra model or native calls were needed for replay.
- The source was checked against recorded campaign worker inputs before this experiment. That check does not establish exclusion from model pretraining.
- No Worker default or deployment changes follow. Earlier failed experiment gates remain unchanged.
- Workflow revision: `ef51dcbdd9387f548ea8c9f4cd4dc1978ff721a2`.
- Protocol SHA-256: `79b2b808189d735d8c44328b4c99b3af2e2683fd9d50ac921ef3b646edadc8db`.
- Result SHA-256: `572d1f2e892ec63c9b1c26214e5d45c6d7732cbf32088063659093d3776f21a6`.
- Raw prompts, completions and native receipts remain local. Hashes identify evidence but do not make the study fully publicly reproducible.
- Costs use provider-reported usage and pinned standard rates, not independently checked invoices. Normalized costs remove cache-price differences.

Models: [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), using Responses at the standard tier.
