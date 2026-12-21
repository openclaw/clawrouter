# Let the judge see the two disputed titles

The first reader sometimes overlooks a plausible entity already in its menu. When two readers propose different titles, this experiment gives the original passage and just the two disputed titles to a judge. Pairwise ranking prompts have been studied for document retrieval. Here the outcome is whether the final entity ID is right on the full population. [Pairwise Ranking Prompting](https://arxiv.org/abs/2306.17563)

Use the same 96 passages and top-eight candidates as the [retrieval width study](retrieval-width.md). Direct Llama 3.3 70B supplies the incumbent. Reuse the reversed Qwen3-Coder-Next response as the cross-family challenger. For a matched same-family control, acquire Llama on the identical reversed shortlist. Both arms use the same prompt, eight titles, candidate positions and arbitration rule. The second reader runs on every passage.

When the two valid IDs differ, show Llama the original passage and two anonymized titles with the same choice instruction. Hide the original IDs, named model roles and retrieval scores. The first presentation order sorts a salted hash of each candidate ID. The second reverses that order. Change the incumbent only when the challenger wins in both orders. Agreement and invalid proposals require no judge: a valid challenger replaces an invalid incumbent, otherwise retain the incumbent. An invalid judgment keeps the incumbent. At serving time the second judgment is needed only after the challenger wins the first. The research acquisition takes both judgments for every distinct disputed pair so the same ballots also measure order sensitivity.

Compare with the original Llama and Qwen readings, the reversed same-family reading, selecting the better-ranked proposal without calling a judge, and a single blinded judgment. Count all passages, actual tokens, malformed readings and total calls. Reuse identical judge requests across arms. A serving route is charged for every call it uses. Report per-passage gains and losses against direct Llama, a two-sided exact test, and win/tie/loss counts across the 48 names. Performance on the subset where the readers differ does not measure population accuracy.

```sh
python3 -B entity_runoff.py acquire DATA_DIR retrieval-width-v1.jsonl runoff.jsonl
python3 -B entity_runoff.py replay DATA_DIR retrieval-width-v1.jsonl runoff.jsonl --expect-sha256 JOURNAL_DIGEST
```

The width receipt digest is pinned by the study's committed result. The public result contains counts and group hashes. Private replay requires the matching receipts.

## Results

| Policy | Correct / 96 | All calls | Llama calls | Tokens |
| --- | ---: | ---: | ---: | ---: |
| Direct Llama | 74 | 96 | 96 | 20,905 |
| Reversed Qwen | 65 | 96 | 0 | 20,931 |
| Reversed Llama | 73 | 96 | 96 | 20,901 |
| Better-ranked cross-family proposal | 71 | 192 | 96 | 41,836 |
| First comparison, cross-family | 72 | 218 | 122 | 45,574 |
| Both orders, cross-family | 75 | 229 | 133 | 47,174 |
| Better-ranked same-family proposal | 75 | 192 | 192 | 41,806 |
| First comparison, same-family | 73 | 207 | 207 | 44,066 |
| Both orders, same-family | 74 | 217 | 217 | 45,611 |

The cross-family rule gained one correct answer and lost none against direct Llama (paired p = 1, one name improved, 47 tied). Only five of the 96 cases had a correct Qwen answer that the original Llama missed. Both the same-family and cross-family pools topped out at 79 with perfect selection. A single order was brittle: reversing the two choices changed the selected entity on 19 of 26 cross-family disputes and 13 of 15 same-family disputes. The existing instruction includes an example using the label C1. In 18 of the 26 cross-family disputes Llama returned C1 in both orders. This observation does not isolate the effect of the example from other position preferences.

The 160 additional local calls comprise 96 same-family challenger reads and 64 judgments on 32 distinct pairs. They used 30,269 tokens. The extra cost of running the full cross-family policy buys one answer on this cohort. Direct lexical-width Llama scored 78 on the same cases with fewer calls and tokens. [All routes and paired results](entity-runoff-results.json) · [Width comparison](retrieval-width.md)

The runoff journal digest is `8d1b66784d71eba835af21e299797625fd1f7221fdcc064af7d16d96aff7114c`.
