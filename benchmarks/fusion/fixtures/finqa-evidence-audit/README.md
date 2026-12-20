# Can a second filing reader improve a larger model's answer?

A 79.7B Qwen3-Coder-Next reads a filing excerpt and writes an arithmetic expression plus the one source fact or unit it wants checked. A second reader sees the same filing, question, draft and targeted check. It can keep the draft or replace it by citing a literal passage of the filing. The same local model and a 30.5B Qwen3-Coder take that role separately. Both also answer the original question directly. These are distinct checkpoints from the same family, with about 3B and 3.3B active parameters respectively. [80B model card](https://huggingface.co/Qwen/Qwen3-Coder-Next) · [30B model card](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct)

## Results

| Delivered answer | Block 1 / 24 | Block 2 / 24 | Total / 48 | Calls | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 80B direct, filing first | 14 | 18 | 32 | 48 | 54,123 | 4,838 |
| 30B direct, filing first | 13 | 19 | 32 | 48 | 54,123 | 3,368 |
| 80B draft and 30B auditor | 13 | 18 | 31 | 96 | 114,812 | 6,320 |
| 80B draft and 80B auditor | 15 | 17 | 32 | 96 | 114,812 | 7,130 |
| Independent answers, 80B audit on disagreement | 15 | 18 | 33 | 111 | 126,223 | 8,967 |
| Same, require corroboration from the independent 30B | 14 | 18 | 32 | 111 | 126,223 | 8,967 |
| 80B direct, question first | 14 | 15 | 29 | 48 | 54,132 | 4,733 |

In the primary matched comparison, the 30B audit alone won one question and the 80B audit alone won two (two-sided paired sign p = 1). Neither always-on audit exceeded the best direct score. The two independent drafts had a correct answer somewhere in the pair on 36/48. The unrestricted disagreement policy gained one case over direct 80B at the cost of 63 extra calls.

A narrow recovery rule identified after block 1 only asks again if no finite arithmetic value can be executed. Frozen before block 2 grading, it recovered **one of two invalid drafts** there with the direct 30B. Reordering the 80B request recovered the same number. The 80B auditor recovered neither. Each fallback cost two extra calls. The 30B direct baseline already scored 19/24 in block 2. Across both blocks the 30B fallback gave 33/48 for 52 calls; the question-first 80B fallback tied it. Trying a second worker on machine-detectable failure is economical in requests here. Cross-model identity adds no measured advantage over the matched same-worker recovery. By construction an invalid incumbent has no strict-score credit to lose.

All 240 model calls ran locally on the two pinned quantized checkpoints. Five responses reached the 240-output-token cap and counted as invalid. The four receipt archives reproduce every policy without additional inference. No production default changed.

## Design

*Learning to Ask* trains a model to request targeted information from a peer. *Accept, Repair, or Restart* learns which intermediate steps warrant intervention. Both distinguish acquiring help from handing the entire task to another model. This benchmark isolates one simple version that works with existing model endpoints. The peer reads the draft's question and can propose a quoted correction. It uses neither paper's training procedure. PACE's comparison of multi-agent claims against sampled baselines motivates the same-model second reader here. Equal call counts still permit differences in tokens, weights and time. [Learning to Ask](https://arxiv.org/abs/2610.01236) · [Accept, Repair, or Restart](https://arxiv.org/abs/2612.07094) · [PACE](https://arxiv.org/abs/2611.17610)

The public FinQA dev set has 883 annotated questions. Before inference, freeze 48 different issuers selected by hash of the question ID, a numeric-question prefix and a 7,000-character filing-plus-question limit. Selection sees the full table, source paragraphs and question. It cannot use the annotated support, answer, program or retrieved rows. The first 24 comprise block 1. Collect the next 24 if an auditor changes an executed value in block 1, independently of the grade. The prompt, selector, score and primary contrast are fixed across blocks. A public corpus may have appeared in model training. [FinQA dataset and original annotation format](https://github.com/czyssrs/FinQA/tree/0f16e2867befa6840783e58be38c9efb9229d742)

The predeclared primary comparison is the 30B auditor versus the 80B auditor, both reading the same 80B draft. Accept replacements only when the expression parses and the citation is a verbatim substring of the filing containing at least four nonspace characters. This proves the cited string exists. It leaves identification of the correct row, year, unit and operation to the reader. A rejected challenge retains the original, including an invalid original.

Two secondary policies first compare the independently drafted 80B and 30B numeric answers. Agreement between valid values ends the request. On disagreement, consult the 80B auditor. The unrestricted variant accepts its quoted replacement. The corroborated variant accepts it only if the independent 30B answer has the same executed value. Calls are reconstructed from the shared per-question receipts so every policy pays for its consulted legs.

A separate one-call experiment tests the context-order effect reported for much longer FinanceBench filings. It was fixed before inspecting either FinQA block's predictions or grades. The only changed bytes in the user message are the positions of the question and filing fields. Both variants use the same pinned 80B model, instructions, decoding and deterministic arithmetic execution. [FinanceBench prompt-order study](https://arxiv.org/html/2311.11944)

## Scoring

Execute numeric literals and basic arithmetic locally, round to five decimal places and compare with the dataset's executable answer. Invalid or truncated outputs fail. There is no credit for guessing a different scale. This is a filing QA diagnostic with a restricted expression language, not a FinQA leaderboard submission. Keep the published denominator even where the gold program or unit convention is questionable.

Two source-level checks illustrate that limitation. In `ETR/2011/page_324.pdf-4`, the filing supplies a 250 million principal and a 1.875% annual rate. The 80B draft calculates 4.6875 million. The released program subtracts the fractional rate from principal and grades 249.98125 as correct. In `DRE/2002/page_40.pdf-1`, the published program multiplies fractional change by 100, whereas our prompt explicitly requests a fraction. Both count as misses under the frozen rule. They motivate inspecting the actual calculation before drawing product conclusions from an accuracy change. [Pinned source data](https://github.com/czyssrs/FinQA/blob/0f16e2867befa6840783e58be38c9efb9229d742/dataset/dev.json)

## Reproduction

Use Python 3. Put the pinned FinQA `dataset/dev.json` in a data directory. The replays only need that file and the committed JSONL observations. Published observations preserve the arithmetic, parseable replacements, source quote offsets and their exact digests, stop reasons and per-leg usage. The original seal also contains the parsed, unabridged answer objects from completed responses. Packing verifies the compact audit archive reproduces all original policy decisions, usage and grades. Timings include model loading and depend on batch order.

```sh
python3 archive.py replay /path/to/dev.json block-1.jsonl --block 1
python3 archive.py replay /path/to/dev.json order-1.jsonl --block 1 --order-against block-1.jsonl
python3 -m unittest -v
```

The same commands accept block 2 and its observation filenames. To collect new answers in a fresh data directory, use `python3 experiment.py prepare DIR`, then `run DIR --block 1` and `order DIR --block 1` with the exact Ollama digests in the source. Each prepared block contains 24 issuers. An unfinished request leaves a pending marker. Resolve the disposition of that request before resuming. No hosted endpoint is needed.
