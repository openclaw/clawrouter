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

## Selecting source cells before answering

Can another model help by locating source evidence without proposing an answer? Two panels contain 24 human-written FinQA questions each, with one question per issuer and disjoint issuers across panels. All 48 question IDs differ from the earlier audit and the paired filing lookup study. Forty-six issuers appeared in those studies under different question IDs. The first panel was frozen before collection. Its results were known when the second panel was frozen. Both use the same prompts, model digests, source eligibility, 8,192-token context, temperature 0, seed 41 and 240-token output limit. The 30B and 80B workers are both Qwen-family quantizations.

The 30B selector names up to eight paragraph or table cell IDs. A resolver copies each chosen cell with its original row label and column header. The 80B model answers from those spans. A malformed, unknown, duplicate or truncated selection sends the full addressed filing to the final model. The selector still counts as one call. A matched two-call control uses the 80B for both roles. A one-call BM25 control ranks the same spans using the question, selects up to eight positive matches and calls the 80B. Both sizes also answer directly from each of the two complete source representations.

Replay all seven policies offline with the original development snapshot. The compact observations preserve evaluated arithmetic expressions, accepted selector IDs, stop reasons, per-leg token counts and exact request hashes. The replay reconstructs each model input. A rejected selection is recorded as null, so the replay can check the full-context fallback request but cannot recover its original rejected text. It counts shared completions once for collection and once per leg for each policy that uses one. Ground-truth evidence is used only for scoring. FinQA annotates source rows and paragraphs; a selected row label alone can touch an annotated location. The replay counts rows touched through column zero alone separately. [FinQA snapshot](https://github.com/czyssrs/FinQA/blob/0f16e2867befa6840783e58be38c9efb9229d742/dataset/dev.json) · [Evidence-centric multi-table QA](https://arxiv.org/abs/2611.22310)

```sh
python3 handoff.py /path/to/dev.json
python3 -m unittest -v test_handoff
```

| Answer path | Discovery / 24 | Confirmation / 24 | Total / 48 |
| --- | ---: | ---: | ---: |
| 30B direct, raw filing | 13 | 17 | 30 |
| 30B direct, addressed filing | 6 | 7 | 13 |
| 80B direct, raw filing | 14 | 17 | 31 |
| 80B direct, addressed filing | 14 | 16 | 30 |
| BM25 selects, 80B answers | 12 | 14 | 26 |
| 80B selects, 80B answers | 14 | 17 | 31 |
| 30B selects, 80B answers | **15** | **19** | **34** |

The heterogeneous handoff rescued four answers and spoiled one versus direct 80B (two-sided exact paired sign test, p = 0.375). On confirmation it rescued two and spoiled none. Across 48 questions, it reduced 80B input from 52,808 to 15,700 tokens and 80B output from 4,578 to 3,699. The 30B selector consumed another 60,639 input and 929 output tokens. The path used 96 calls against 48 for direct 80B. These counts allow model-specific pricing; the experiment does not measure hosted dollar cost or interactive latency.

The 30B selector fell back to full evidence four times. It touched every annotated source location on 39/48 questions, including the four fallbacks; eight of those 39 answers were wrong. BM25 touched every location on 36/48 and was wrong on 14 of those. Eight annotated rows across the lexical runs were touched through column zero alone. The observed gain is specific to source-grounded filing calculations with these two same-family models. The public development set and five discordant cases against direct 80B leave broader transfer unresolved.

### What changed in the five discordant answers?

The official scores above stay fixed. Inspecting the five cases after grading narrows the interpretation.

| Filing | Change against direct 80B |
| --- | --- |
| LLY, 2018 | The handoff used reported inventories of 4,111.8 as the denominator. Direct used the 4,122.8 replacement-cost subtotal. This changes the source fact. |
| JPM, 2007 | Direct returned the third-party amount of 19,636 million. The handoff divided it by the total, 20,048 million. The reference requests that interpretation of “how much”; the wording also permits an amount. |
| VRTX, 2003 | Both used 249 and 22,203. Only the handoff returned the fraction requested by the experiment; direct multiplied by 100. |
| MAS, 2018 | Both used 15.7% and 15.1%. Direct gave a 0.6-point difference, as the experiment explicitly requested. The handoff gave 0.006, which matches the executable reference. |
| BLL, 2010 | The handoff lost this official grade. It divided the ending index difference by 111.99. The reference computes the difference in cumulative returns from the common starting index of 100, which direct used. |

VRTX and MAS account for both official confirmation rescues. Scoring only MAS according to the experiment's percentage-point convention makes confirmation **18/24 each** and the combined comparison **33/48 versus 32/48**. This post-hoc single-case sensitivity leaves all other grades alone. It does not establish an independently replicated improvement in finding the right source facts. The reduction in 80B input holds under either grading convention. [Source questions, tables and executable references](https://github.com/czyssrs/FinQA/blob/0f16e2867befa6840783e58be38c9efb9229d742/dataset/dev.json)
