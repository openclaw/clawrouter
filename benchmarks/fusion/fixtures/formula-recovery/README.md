# Recover spreadsheet formulas from three visible rows

A value-only export provides examples of a calculation but omits its formula. We extracted real numeric rows from 13 distinct SpreadsheetBench input workbooks. For each workbook we gave two local models three example rows with the computed value. We measured whether each proposed expression reproduced **every** withheld value in that workbook. [Pinned source archive](https://github.com/RUCKBReasoning/SpreadsheetBench/tree/49b73a94775fb489063f60ca1865e3a650079a79/data)

| Policy | Correct workbooks / 13 | Model calls if run alone | Reported tokens for those calls |
| --- | ---: | ---: | ---: |
| Qwen3-Coder-Next, first attempt | 6 | 13 | 3,272 |
| Qwen3-Coder-Next, second seed | 6 | 13 | 3,269 |
| Llama 3.3 70B | 5 | 13 | 2,754 |
| Fixed arithmetic search | 7 | 0 | 0 |
| Qwen with Qwen retry on failed examples | 6 | 20 | 5,278 |
| Qwen with Llama on failed examples | 6 | 20 | 4,870 |
| Qwen with fixed search on failed examples | **8** | **13** | **3,272** |

The selection rule keeps Qwen if it fits all three visible rows. Otherwise it replaces Qwen only when its alternative fits all three. The fixed search rescued two workbooks with no regressions over Qwen. Both rescues occurred in the same source-hash half. Qwen recovered one formula that the search missed. Even an oracle choosing among all three model attempts would recover only six. The full acquisition made 39 local calls and used 9,295 tokens. The staged counts above are offline replays of the sealed calls.

## What was measured

- Selection starts from the 400 original input files. An eligible target is a saved numeric formula with at least five distinct rows in the same location and calculation pattern, a minimum of three distinct outputs, and a source expression that reproduces its cached Excel result. Up to six nearby numeric fields to the left are visible. Selection uses the original formulas to construct comparable cases. Readers receive only the three examples and field letters. They receive no original formula, task instruction, header text, reference workbook, candidate answer or hidden input row.
- The generator hash-orders workbooks, groups and rows, skips duplicate input files and identical packets, and caps the cohort at 32. Only 13 workbooks qualified. They supply 509 held-out rows. Each workbook is one scoring unit. The 13 distinct original expression strings include repeated operation types under different column names.
- Model replies use a one-field schema. A restricted arithmetic interpreter evaluates named fields, literals, arithmetic and six spreadsheet functions. Numeric literals retain their decimal spelling. The fixed search tries an identity, pairwise sums, products, differences, ratios and percentages, then whole-field aggregates. The first candidate matching all visible examples wins. A different search library could yield a different result.
- All three attempts used Q4_K_M weights, 0.4 temperature, 4,096-token context and a 96-token output ceiling. Qwen has 79.7B total parameters and Llama has 70B. The first Qwen and Llama used seed 20261221. The independent Qwen retry used 20261222. Receipt replay verifies each request hash, checkpoint digest and token ceiling.
- The reference accepts absolute error up to the greater of 1e-7 and one part in a billion of the expected value. In a separate diagnostic, changing one field by +1 or −1 on each hidden row produced 3,294 defined counterfactuals. All eight recovered hybrid expressions also passed their entire set. These perturbations use the parsed source expression and do not represent additional independent workbooks or original Excel grades.

## Reproduce

From this directory, point CACHE at the private source cache used by the [workbook benchmark](../sheetxl-workbook-review/README.md). The generator needs Python 3.11+ and openpyxl 3.1.5. The report and tests use Python's standard library. CONF should be a private directory for the numeric examples and native receipts.

```sh
python3 cohort.py "$CACHE" "$CONF"
python3 score.py report observations.json
python3 -m unittest discover
```

To repeat acquisition, use Node 24+ and the existing local Ollama service with the exact pinned model weights. Acquire resumes a qualified ledger; scoring only reads it. The destination for new measurements must be a new file.

```sh
node infer.mjs acquire "$CONF"
python3 score.py score "$CONF" "$CONF/measurements.json"
```

Public observations contain request hashes, formula hashes and per-case outcomes. The replay regenerates measurements from the sealed private ledger. This is a derived formula-recovery workload and does not measure completing the original spreadsheet author's task.

## Disjoint workbook transfer

The same rule, prompt and model settings were frozen before preparing the original 912-task release. We excluded all 400 pilot-release task IDs and any duplicate source bytes. Only the first input workbook per remaining task was eligible. Of the 512 new IDs, 490 had no eligible relation and one shared a complete numeric input/output row with an enrolled case. The remaining **21 workbooks** contain 338 withheld rows and 20 distinct source expression strings. All complete numeric rows are disjoint within the transfer cohort and across the two cohorts. Both releases originate from SpreadsheetBench. [Pinned 912-task archive](https://github.com/RUCKBReasoning/SpreadsheetBench/blob/49b73a94775fb489063f60ca1865e3a650079a79/data/spreadsheetbench_912_v0.1.tar.gz)

| Policy | Correct workbooks / 21 | Staged calls | Staged tokens |
| --- | ---: | ---: | ---: |
| Qwen first attempt | 8 | 21 | 6,307 |
| Qwen second attempt | 7 | 21 | 6,266 |
| Llama | 11 | 21 | 4,957 |
| Fixed search | 15 | 0 | 0 |
| Qwen + Qwen retry | 9 | 33 | 9,971 |
| Qwen + Llama | **12** | **33** | **9,205** |
| Qwen + fixed search | **16** | **21** | **6,307** |

Cross-family selection rescued four cases over Qwen and preserved all eight of its successes. It added one correct answer over Llama alone at the cost of 12 more calls. The matched-seed-change retry rescued one. The model-plus-search policy rescued eight over Qwen and preserved all eight successes. Both the two-family and search policies improved over Qwen in both source-hash halves. Pure search came within one case of the best policy while requiring zero model calls. Running all three attempts for measurement took 63 actual local calls and 17,530 tokens.

The caller returns an expression only if it matches all three visible examples. On transfer, the search mode delivered 17 answers, 16 correct and one wrong, and marked four unresolved. Peer mode delivered 13 answers, 12 correct and one wrong, and marked eight unresolved. The benchmark's retain-primary-on-no-match control has the same correct totals in these cohorts. Two search-mode formulas that passed every hidden real row failed at least one of their synthetic field perturbations. Reliable extrapolation to novel input combinations remains unestablished.

Run the [local caller](../../../../docs/fusion-router.md#check-a-proposed-formula-against-observed-rows) on an existing model response to compare it with a peer or simple arithmetic alternatives. Its Decimal evaluation uses a fixed 28-digit context. The benchmark replays this same caller on all 34 cases and compares its selected formula's results with the sealed observations.

For full transfer reproduction, keep one copy of `spreadsheetbench_912_v0.1.tar.gz` in CACHE. The generator verifies SHA-256 `9cf7228b54f1edcdd4b372eb736774adf29cb4f804c9920229bac6c154833399`. The pilot cohort file comes from the earlier generator. The offline report reads the published measurements with no model service.

```sh
python3 transfer.py "$CACHE" "$CONF/cohort.json" "$TRANSFER"
python3 score.py report transfer-observations.json
node infer.mjs acquire "$TRANSFER" transfer
python3 score.py score "$TRANSFER" "$TRANSFER/measured.json" --cohort transfer
```
