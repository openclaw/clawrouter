# Can a reader link a passage using descriptions alone?

This ShadowLink study separates two sources of information in a fixed candidate menu. The ordinary reader sees titles, a marked mention and short descriptions. The masked reader sees the same menu and passage with the titles and marked mention replaced by `[?]`. Also replace the literal title and mention wherever they occur in the passage and descriptions, ignoring case and allowing variable whitespace. Keep the longest matching surface, word boundaries, option order, model instructions and output format fixed. Other names or facts can still identify a candidate. If the selected description matches several options after whitespace and case normalization, count the masked choice as unresolved.

Use all 66 [category-card passages](category-handoff.md) and all 82 [Wikidata-description passages](entity-cards.md). The panels have disjoint names, passages and candidate entities. Both have been studied with named readers; the masked intervention and gate were fixed before the new responses. Keep missing gold options and tied descriptions in the denominator.

Count distinct nontrivial passage words found in precisely one candidate's masked description. If one candidate has a unique positive maximum, ask masked Qwen3-Coder-Next. Accept its resolved choice only when it agrees with that candidate. Otherwise consult ordinary Llama 3.3 70B. With no unique maximum, ask ordinary Llama directly. The model-free control accepts the evidence winner directly, and falls back to the same Llama when there is no such winner. Two more controls use named Qwen or masked Llama in the same corroboration step. The study also reports each standalone reader.

The prespecified serving criterion requires a pooled gain over ordinary Llama with no loss on either panel, fewer dense reads, and higher pooled accuracy than both the model-free and same-family controls. Physical acquisition is distinct from the calls a route would use. The study reused 237 existing requests and added 355 local requests. Grouped acquisition measures accuracy and usage; it does not provide paired serving latency.

## Results

| Route | Categories / 66 | Descriptions / 82 | Total / 148 | Dense reads | All reads |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ordinary Llama | 55 | 62 | 117 | 148 | 148 |
| Ordinary Qwen | 53 | 63 | 116 | 0 | 148 |
| Masked Llama | 45 | 61 | 106 | 148 | 148 |
| Masked Qwen | 44 | 59 | 103 | 0 | 148 |
| Evidence winner alone, else ordinary Llama | 52 | 57 | 109 | 87 | 87 |
| Masked Llama corroboration | 55 | 62 | 117 | 164 | 164 |
| Masked Qwen corroboration | 56 | 62 | 118 | 102 | 163 |
| Ordinary Qwen corroboration | 56 | 62 | 118 | 98 | 159 |

A unique lexical winner existed for 61 passages. Masked Qwen corroborated 46. The mixed route gained one correct link and lost zero against ordinary Llama (per-name sign p = 1). It met the numerical screening criterion, but the ordinary Qwen gate reached the same score with four fewer calls. This one-link difference provides little evidence for deploying masking. Different masked readers individually recovered six of the 25 passages both named readers missed; 19 defeated all four. Eighteen menus contained indistinguishable descriptions, and masked Qwen chose one of those tied descriptions seven times.

## Reproduce

Prepare the pinned sources and four original private journals as described in the linked studies. From this directory, replay the masked journal with its sibling source-binding digest. The published [aggregate report](masked-context-results.json) includes all five source digests, paired rescues and losses, per-name sign tests, and route costs.

```sh
python3 -B masked_context.py replay "$CACHE" "$CACHE/masked-context-v1.jsonl" | diff - masked-context-results.json
python3 -B -m unittest -q test_masked_context
```
