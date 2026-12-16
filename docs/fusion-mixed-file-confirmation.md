# Four-pair replication of scoped mixed-model composition

The predeclared gate **passed**. This replicates the [two-pair pilot](fusion-mixed-file-results.md) using unchanged model assignment and task semantics; it is one previously exposed task from one repository, repeated four times, not general routing or production qualification.

The task combines two documented xstrings regressions: camel-case initials after separators and inclusive translation-range endpoints. It uses the cached v1.5.0 source and a locally qualified reference patch, following the [upstream behavior descriptions](https://github.com/huandu/xstrings/releases/tag/v1.6.2). All 28 original tests remain, with three added test groups. The separate replacement-character change is outside this qualified task.

## Comparison

The candidate dispatches Luna medium for `convert.go` and Sol medium for `translate.go` concurrently. Workers see their assigned original file, necessary read-only helpers and the same public requirements. Their scoped anchored edits are composed against the same frozen originals; only the complete combined patch is publicly verified. A missing, inadmissible or failing combination permits one fresh Sol medium full-task fallback.

The control uses Sol medium on both files, with at most one same-model repair after public failure. Both policies use the same 8,192-token output cap, models, effort and qualified task as the pilot. Provider or verifier exceptions stop execution after started siblings settle. Route order is counterbalanced twice each across four fresh paired repetitions; no outputs are shared between policies. All eight selections precede full-suite grading.

| Policy | Full-suite passes | Usage-priced cost | Cache-normalized cost | Total route time |
| --- | ---: | ---: | ---: | ---: |
| Scoped mixed models | 4/4 | $0.028124 | $0.079416 | 84.195s |
| Whole-task strong model | 4/4 | $0.030986 | $0.126903 | 93.593s |

Ratios (mixed/control): usage-priced cost 0.9076, normalized cost 0.6258, route time 0.8996. Full-passing combinations with contributions from both models: 4.
The pilot’s near-equal timing is not treated as an established speed advantage, and its results are not pooled into this replication’s gate.
The gate requires all four candidate outputs to pass full tests, at least three selected combinations containing verified contributions from both assigned models, and no higher total cost on either basis or route time than the strong control.

| Repetition | Policy | Full suite | Usage-priced cost | Selected stages | Route time |
| --- | --- | --- | ---: | --- | ---: |
| xstrings-1 | mixed-files | pass | $0.007082 | draft | 20.643s |
| xstrings-1 | strong | pass | $0.006479 | strong-initial | 19.902s |
| xstrings-2 | strong | pass | $0.009449 | strong-initial | 26.021s |
| xstrings-2 | mixed-files | pass | $0.006628 | draft | 19.723s |
| xstrings-3 | mixed-files | pass | $0.008213 | draft | 24.911s |
| xstrings-3 | strong | pass | $0.007599 | strong-initial | 23.597s |
| xstrings-4 | strong | pass | $0.007459 | strong-initial | 24.073s |
| xstrings-4 | mixed-files | pass | $0.006201 | draft | 18.918s |

Two of the four pairs favored the strong control on both cost and time; two favored the mixed route. The aggregate gain is not a per-request guarantee.

Almost all input tokens were cache reads: 53,796 of 53,820 for mixed workers and 50,484 of 50,496 for the control, with no cache-write tokens reported. Keep the observed and cache-normalized price bases separate.

No fallback or control-repair call was needed. Identical selected artifacts reused their full-suite grading receipt.

## Published composition helper

All four retained combinations were replayed through the [published scoped composition API](fusion-scoped-edit-composition.md), preserving the exact files, edits and both contributors. This replay used retained full-suite verdicts and made no new model calls or native test runs.

## Evidence and limits

- Assignment is fixed by file and model. It is not a learned coordinator. Independently generated outputs, small sample size and timing variation limit causal and general claims.
- A dual contribution requires changed source in both assigned files and a selected combination passing public and full tests. Falling back to a whole-task answer does not qualify.
- Every dispatched call is included in cost. All attempts, including any fallbacks or control repairs, are retained. Route time includes dispatch, sibling settlement, decoding, composition, public verification and caller overhead. Full grading happens afterward.
- Execution used 12 physical model calls and 15 native checks, costing $0.059110.
- Raw responses, scoped admission, import-anchor recovery, group settlement, request bodies and published-controller decisions were replayed. Each result is bound to its recorded selection, costs and timing; no extra model or native calls were needed for replay.
- The repository was already exposed by the pilot. This tests repeatability on the same task, not source generalization or exclusion from model pretraining.
- No Worker default or deployment changes follow. Earlier failed experiment gates remain unchanged.
- Workflow revision: `ef51dcbdd9387f548ea8c9f4cd4dc1978ff721a2`.
- Protocol SHA-256: `08bd291be6f79175d5dee71d90c576f83d3f95df85c8bed5cf49cf07a3a70efa`.
- Result SHA-256: `8d238e6becdf293dda8e42fd972644dc91924847136bb0c723bbe5daf1d94394`.
- Raw prompts, completions and native receipts remain local. Hashes identify evidence but do not make the study fully publicly reproducible.
- Costs use provider-reported usage and pinned standard rates, not independently checked invoices. Normalized costs remove cache-price differences.

Models: [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), using Responses at the standard tier.
