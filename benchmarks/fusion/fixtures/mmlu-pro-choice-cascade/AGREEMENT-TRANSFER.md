# Does reopening agreements transfer to MMLU-Pro?

The [choice CLI](README.md#review-agreeing-free-text-answers) can request another model when two free-text answers agree but one considered several options. Test that rule on community-submitted 123B Mistral Large, 236B DeepSeek-V2 and 70B Llama Hanami generations. These models, prompts and four subjects differ from the [original Palmyra study](../large-model-response-modes/AGREEMENTS.md).

## Held-out results

The 1,679 official questions cover business, economics, history and philosophy. All 834 original calibration items remain separate. Mistral was the strongest individual on that calibration. In the primary panel it gets the deciding call after DeepSeek and Hanami. The secondary panel uses Hanami after Mistral and DeepSeek. The deciding model gets priority on ties in both panels.

| Answer format | Deciding model | Stop on agreement | Review flagged agreements | Same count of hash-selected reviews | Extra calls | Rescued / lost |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Strict parenthesized labels | Mistral | 1,222 | 1,223 | 1,222 | 45 | 4 / 3 |
| Archive-native final labels | Mistral | 1,225 | 1,226 | 1,225 | 45 | 4 / 3 |
| Strict parenthesized labels | Hanami | 1,201 | 1,181 | 1,194 | 95 | 5 / 25 |
| Archive-native final labels | Hanami | 1,207 | 1,187 | 1,199 | 90 | 4 / 24 |

Mistral alone scored 1,211 using native labels. The previously published native majority panel scored 1,225. The new strict Mistral-review route scored two fewer than that incumbent. Its own parser-matched improvement was just one question (four rescues and three losses, two-sided exact paired p = 1.0). The native-label version also gained one. On the 45 strict agreements selected for Mistral, ten original answers were wrong; nine were wrong in a per-subject matched control. The marker did little to concentrate errors here. A weaker reviewer replacing an agreement was actively harmful. These small and reviewer-dependent results support keeping the feature opt-in. [Earlier native benchmark](README.md) · [All counts, costs and subject breakdowns](agreement-transfer.json)

## Parsing, matching and controls

Rebuild and verify the complete existing official choices table before scoring. Use only each model's generated `response` to find the last parenthesized label and count distinct allowed mentions. Source reference explanations never enter the policy. Missing or previously excluded inputs abstain. Strict mode sends the original text to the public plan and apply commands and verifies every requested ID, delivered label and call count. The native comparison keeps the archive's existing `pred`; a raw mention flag is usable only if that response's last parenthesized choice matches the valid native label.

The formats occasionally disagree even when both give a valid choice: 16 Mistral, four DeepSeek and three Hanami holdout rows. Baselines therefore use the same format as their corresponding intervention. Each hash control buys the same number of reviews per subject and split. Call totals include reviewers that abstain. The source provides no comparable billed token or latency measurements for these routes.

Reuse the [pinned archive and cache layout](README.md#reproduce-the-benchmark). This command runs offline with the original thirteen source files, Node.js, Python and PyArrow.

```sh
uv run --no-project --with pyarrow==26.0.0 python agreement_transfer.py "$SOURCE_ROOT"
```
