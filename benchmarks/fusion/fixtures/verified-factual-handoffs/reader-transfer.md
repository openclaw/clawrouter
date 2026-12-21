# Does removing the example label improve the final link?

A two-option judge previously shifted its answers when the example JSON contained a different label. For this transfer, keep each model's eight candidate titles, labels, order, context, decoding and token limit fixed. Replace only the final instruction sentence with the neutral wording from the [binary prompt experiment](label-example.md). Compare the actual chosen entities on two 96-passage ShadowLink panels. The original C1 results and the panels' labels were known before the new model outputs.

The primary endpoint is paired direct Llama accuracy over both panels. Qwen is the prespecified second family. Each ambiguous name contributes two passages. The exact name-level sign test counts a name as won or lost by net correct links, with equal totals tied. Case-level sign tests ignore dependence within names. Measure where the chosen display label moves, keeping the inverse label map specific to each family. Qwen sees its established reversed display.

For each of the four assignments of original or neutral instructions to Llama and Qwen, replay full agreement, Qwen-first quorum with the retrieval winner, and the following handoff. Start with Qwen and use its prediction when it matches the retrieval winner, otherwise deliver the Llama reading. Count all 192 cases, including retrieval misses and abstentions. Count model evidence consumed by each route, even when a research receipt already exists.

## Results

| Reader | First 96, original → neutral | Second 96 | Both panels | Display label C1, original → neutral | Invalid, original → neutral |
| --- | --- | --- | --- | --- | --- |
| Llama 3.3 70B | 77 → 77 | 73 → 77 | 150 → 154 | 31 → 20 | 0 → 0 |
| Qwen3-Coder-Next | 68 → 69 | 69 → 60 | 137 → 129 | 52 → 34 | 2 → 18 |

Llama corrected ten cases and lost six (two-sided case and name sign tests both p = .4545). Qwen corrected twelve and lost twenty (case p = .2153, name p = .1849). A post-hoc inspection found that all 18 invalid neutral Qwen readings supplied a displayed candidate title in the choice field. The published registered scoring requires a display label. Whether an exact-title decoder produces correct links is a separate test.

The full-coverage Qwen-first handoff rose from 145/192 with both originals to 151/192 with both neutral, using 285 model calls instead of 271. Neutral direct Llama scored 154/192 on 192 calls. With both original prompts 30 cases had two wrong proposals; with both neutral 26 did. This ceiling on selecting an existing answer includes eight missing retrieval targets. Original Qwen plus neutral Llama produced 141 correct, 31 wrong and 20 deferrals under the cheap-first quorum. Its original-original counterpart gave 137 correct, 31 wrong and 24 deferrals. These are fixed descriptive comparisons; they do not select a default.

The 384 fresh local requests used 87,362 tokens. Journal SHA-256: `279e8ad405fc518afd2ff6b430650dac1750d4efe645f727a441641d2d1976f2`.

## Reproduce

Use the pinned local checkpoints, the source cache and the two sealed baseline journals described in [shortlist confirmation](shortlist-confirmation.md) and [budgeted shortlist](budgeted-shortlist.md). From this directory:

```sh
python3 -B reader_transfer.py acquire "$DATA_DIR" "$DATA_DIR/neutral-reader-transfer-v1.jsonl"
python3 -B reader_transfer.py replay "$DATA_DIR" "$DATA_DIR/neutral-reader-transfer-v1.jsonl" --expect-sha256 "$JOURNAL_DIGEST"
```

[All panel results, paired changes, labels, route costs and source checksum](reader-transfer-results.json)
