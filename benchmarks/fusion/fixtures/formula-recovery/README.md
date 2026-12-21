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

## Try the local library before a model call

A caller that has examples before it requests a proposal can run the local search immediately. Only a miss invokes the supplied model callback. On each of the previous 34 cases we replayed the real Qwen receipt through the new helper if the callback was invoked. The original model-first search route used 34 Qwen calls and 9,579 tokens. The local-first ordering would use 12 Qwen calls and 3,062 tokens for the same 24 correct deliveries, one wrong delivery and nine unresolved cases. The original experiments actually acquired 102 calls across all their comparison arms.

| Workload | Enrolled | Model calls under local-first | Correct | Wrong | Unresolved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Verified-400 pilot, retrospective | 13 | 6 | 8 | 0 | 5 |
| 912-task first-instance transfer, retrospective | 21 | 6 | 16 | 1 | 4 |
| Public equity workbooks, prospective | 3 | 0 | 3 | 0 | 0 |

We first screened second input instances from the 912-task release, excluding every previously enrolled task. Six IDs lacked this instance. Of 872 available inputs, 871 had no eligible formula and the remaining case overlapped prior numeric evidence. This furnished zero new cases.

For a separate prospective test, we pinned a public collection of equity-analysis workbooks and selected 32 distinct XLSX blobs up to 1 MiB each in fixed hash order. Three workbooks qualified. No complete numeric row or workbook hash overlapped either previous cohort. The helper found a local match on each of the three, so the sealed model queue was empty. All three expressions matched all 27 withheld values across those cases. We made zero model calls. Performance of a direct model on these three files was unobserved. This small single-author sample tested the local-hit path only. [Pinned external collection](https://github.com/Charlie-Hill/Financial-Models/tree/9de2e6bb6124aa3c07e7dd57666bdc8b159cb053)

```sh
python3 deferred_cohort.py "$CACHE" "$CONF/cohort.json" "$TRANSFER/cohort.json" "$SECOND" --source second-instance
python3 deferred_cohort.py "$CACHE" "$CONF/cohort.json" "$TRANSFER/cohort.json" "$EQUITY" --source equity
python3 deferred_score.py score "$CONF" "$TRANSFER" "$EQUITY" "$EQUITY/results.json"
python3 deferred_score.py report deferred-observations.json
```

The scorer verifies the original ledgers, external source/dispatch digests and miss-only packet inventory. The published evidence contains counts, IDs and hashes. The summary distinguishes the policy call count from all model calls actually acquired.

## Can a successful model intervention help the next workbook?

[Intervention-to-Skill](https://arxiv.org/abs/2612.05100) reuses large-model interventions verified by environment feedback. We tested a narrower idea on the existing local Qwen and Llama receipts. Whenever fixed search failed on the pilot, a model formula could enter the library if it passed every visible row, withheld row and defined single-field perturbation of its training workbook. Formulas were canonicalized by field position. On transfer, the policy tried these templates with every distinct assignment of visible columns, after fixed search and before Qwen. Only the three visible examples were available for matching. Acquisition and train/test membership came from the preceding studies. Transfer outcomes had already been reported when we specified this comparison.

All three attempts on one of the 13 training workbooks qualified. They gave one distinct template. None of the six local-search misses in the 21 transfer workbooks matched it. Each ordering therefore required the same six Qwen calls and 1,558 tokens in replay, with 16 correct formulas, one wrong and four unresolved. This experiment added zero inference. It supplies no evidence to ship template reuse from this pilot.

Run the replay against the original sealed cohorts and compare its output with [the recorded measurements](intervention-observations.json).

```sh
python3 intervention.py "$CONF" "$TRANSFER"
```

## Does asking for one more labeled row resolve disagreement?

Starting with the three original examples and three previously acquired model proposals per workbook, we compared a fixed candidate pool alone, one more known output on the first hash-ordered row, and one more known output on the row splitting the most pairs of candidate predictions. Each four-example arm pays one label per workbook. The query pool uses the first half of withheld rows, up to eight, from the frozen order. Every arm receives the same untouched final rows for grading. Local arithmetic formulas precede Qwen, Llama and the Qwen retry. When no candidate fits the available observations, each arm can request one fresh Llama 3.3 70B formula. Identical requests are shared across arms. The source cohorts had previously been graded; the repair calls and row-selection protocol are new.

| Cohort | Workbooks with multiple query rows | Active choice different from hash-order control | Final rows | Correct / wrong / unresolved, all arms |
| --- | ---: | ---: | ---: | --- |
| Pilot | 11/13 | 0 | 450 | 8 / 0 / 5 |
| Transfer | 16/21 | 0 | 249 | 16 / 1 / 4 |

At least two candidate predictions disagreed on a query input in five pilot and three transfer workbooks. In each case the first query row attained the maximum score. The selectors therefore exposed identical inputs, so this dataset cannot separate their performance. The matched experiment can compare three versus four examples. Each required nine incremental repairs. The three-example arm used 1,944 tokens, and each four-example arm used 2,166. None rescued a workbook. Across all arms we acquired 18 distinct new calls with 4,110 tokens. The pre-existing shared pool cost 102 calls and 26,825 tokens.

Generate the frozen decisions and visible miss-only packets in a new directory, acquire the local calls once, and compare the resulting summary with [the measured output](extra-row-observations.json). The optional evidence file contains per-workbook normalized grades and request hashes.

```sh
python3 extra_row.py prepare "$CONF" "$TRANSFER" "$EXTRA"
node infer.mjs acquire "$EXTRA" extra-row
python3 extra_row.py score "$CONF" "$TRANSFER" "$EXTRA"
```

## Fit one numeric constant

The 13-workbook pilot exposed missed formulas with constant offsets and scaled ratios. We froze a correction that fits one rational offset or multiplier from a visible example and checks it against all three. For scaling we use the first row with a nonzero basis. Both the basis and target must take at least two distinct values. The shortest matching expression wins, with lexical ties. We compared fitting the fixed local library, fitting a supplied Qwen expression after a miss, and the publicly callable local-first ordering. Original formulas and held-out rows were unavailable at selection time. The transfer workbooks had already been graded for earlier experiments.

| Cohort | Existing deferred Qwen caller | Calibrated local only | Calibrated local plus Qwen | Qwen calls, existing → calibrated |
| --- | ---: | ---: | ---: | ---: |
| Pilot, 13 workbooks | 8 correct | 9 correct | 9 correct | 6 → 4 |
| Transfer, 21 workbooks | 16 correct | 19 correct | 19 correct | 6 → 2 |
| Prospective equity, 6 workbooks | 5 correct | 5 correct | 5 correct | 1 → 1 |

The calibrated local-only path delivered all 19 of its transfer answers correctly on the original withheld rows and left two unresolved. The optional Qwen fallback returned one additional, incorrect answer. Fitting Qwen's own expression alone rescued zero cases in all three cohorts. Across the original two cohorts the calibrated caller added four correct deliveries and would reduce model calls from 12 to six and tokens from 3,062 to 1,649. Two of the 19 passing transfer formulas and one of five passing prospective formulas failed a synthetic single-field perturbation. Passing the observed rows does not establish algebraic equivalence.

Before viewing additional workbook contents we selected the 128 remaining eligible blobs in the same pinned public equity collection, excluding the first 32. The unchanged screen found an eligible, disjoint relation in six workbooks; the other 122 supplied none. The six cases had 48 withheld values. All three policies recovered the same five formulas, and the sixth remained unresolved. We acquired one new local Qwen response (590 tokens); the fixed library already covered the other five cases. This prospective sample showed no added accuracy from fitting. The author and layouts are shared.

Run the frozen generator and acquire the miss-only requests once. The prior equity cohort is required for numeric-overlap checks. The final command replays the shipped Python caller and compares its staged calls with the sealed prior outcomes. [Recorded results](calibration-observations.json)

```sh
python3 deferred_cohort.py "$CACHE" "$CONF/cohort.json" "$TRANSFER/cohort.json" "$CALIBRATION" --source equity-remainder --prior-equity "$EQUITY/cohort.json"
node infer.mjs acquire "$CALIBRATION" calibration
python3 calibration.py "$CONF" "$TRANSFER" --prospective "$CALIBRATION"
```

## Prospective comparison on the DECO spreadsheet corpus

We tested the landed calibration rule without tuning it on a separately sourced spreadsheet collection. The [DECO archive](https://github.com/ddenron/deco_dataset/tree/39d72ec07f40dd01065f936eee7e6dce24d0c5f6/annotated_files) contains 1,163 XLSX files. We selected 192 of the 1,151 eligible paths in fixed hash order. Screening those candidates in the predeclared study order reached the 24-workbook cap after 162 files. Of those, 138 had no qualifying formula; 30 selected files remained unscreened. Every enrolled workbook and its complete numeric rows were disjoint from the four earlier cohorts and other enrolled workbooks. The study measures numeric formula recovery from value-only exports.

A workbook passes only if the proposed expression fits all three visible examples and every withheld real row. The 24 workbooks contained 2,525 withheld rows in total. Fixed search hit on 14 workbooks. We sent only the other ten three-example packets to both Qwen3-Coder-Next 79.7B and Llama 3.3 70B. This supplied the paired controls for measuring calls under each ordering. Direct-model outcomes on the 14 locally solved workbooks were unobserved.

| Route | Correct workbooks | Wrong deliveries | Unresolved | Staged model calls | Model tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed local search | 14 | 0 | 10 | 0 | 0 |
| Calibrated local search | 19 | 0 | 5 | 0 | 0 |
| Fixed search, then Qwen | 16 | 0 | 8 | 10 | 3,170 |
| Fixed search, then Llama | 15 | 0 | 9 | 10 | 2,422 |
| Fixed search, then Qwen and Llama on misses | 16 | 0 | 8 | 18 | 5,149 |
| Calibrated search, then Qwen | **20** | **0** | **4** | **5** | **1,456** |
| Calibrated search, then Qwen and Llama on misses | 20 | 0 | 4 | 9 | 2,411 |

Calibration added five correct local answers. Using Qwen after calibration added one more, saving half the calls of the previous Qwen route while recovering four more workbooks. Llama returned no further passing answer after Qwen; fitting the remaining model proposals yielded none either. Four of the 20 passing formulas failed at least one synthetic single-field perturbation. The real-row result supports this task on observed spreadsheet data, with limited evidence for extrapolation. Acquisition across controls used 20 actual local calls and 5,592 tokens. [Sealed results](deco-observations.json)

The generator verifies the source archive and the four prior cohort hashes. It streams the formula cells while leaving unrelated pivot-cache contents unread. Regenerating the four earlier cohorts produced byte-identical results. Use the same verified cache and acquire the miss packets once.

```sh
python3 deco_cohort.py "$CACHE" "$DECO" "$CONF/cohort.json" "$TRANSFER/cohort.json" "$EQUITY/cohort.json" "$CALIBRATION/cohort.json"
node infer.mjs acquire "$DECO" deco
python3 deco_score.py "$DECO"
```
