# Can large reviewers detect an incorrect delivered workbook?

A Claude Opus 5.5 agent returned 399 workbooks on SpreadsheetBench Verified-400. The agent saw each task's target range. This study uses that same information to inspect its completed work. The public fixture contains IDs, decisions, counts and digests. Raw workbooks, cell contents and model text live in the local acquisition cache. [Submitted run and grading conventions](https://github.com/sheetxl/benchmarks-spreadsheetbench/tree/45abb2aeb059e42f44885ffb90b2ba722301b2c4/verified_400) · [Original dataset and evaluator](https://github.com/RUCKBReasoning/SpreadsheetBench/tree/49b73a94775fb489063f60ca1865e3a650079a79)

## Detection

274 delivered cell-level tasks had supported ranges of at most 4,096 cells. We excluded 124 sheet-level tasks, one missing output and one larger range. Replaying the upstream comparator on these 274 delivered files reproduced every published strict label, including one evaluator exception counted as failure. Eight failed under that convention. Two of the eight pass under the submitter's published metadata tolerance. The primary trigger was sealed before per-case grading.

| Flag in the returned range | Strict failures flagged / 8 | Strict passes flagged / 266 |
| --- | ---: | ---: |
| Newly introduced typed Excel error | 0 | 1 |
| Any typed Excel error | 0 | 2 |
| Every result blank | 0 | 0 |
| All targets observably unchanged | 0 | 0 |
| Formula with an absent or empty result | 3 | 45 |

The one newly introduced error affected a successful postcode lookup. Empty cached values can be the intended result. Shared formula followers without their own expression text prevent the conservative unchanged test from declaring equality.

Llama 3.3 70B Instruct and Qwen3-Coder-Next (79.7B total) each saw the same original instruction, sampled before/after cells and partial source rows. Neither requested review with a valid displayed coordinate on any of the 21 cases. All 13 cases picked without grades passed. The separate eight-case sample contains four published failures and four matched passes. Two of those failures survive metadata tolerance. The targeted sample cannot estimate population precision. Across both arms Llama accepted 18 and marked three insufficient. Qwen accepted 19 and returned two unavailable responses. Together the 42 local calls used 41,237 input and 2,470 output tokens. The reviewers saw stringified cell values, including Boolean and error caches, and sometimes truncated formulas. The deterministic XLSX reader retains the original cell types.

## One independently graded repair

On known-failing task 59129, an employee's termination date coincides with the reporting date. The original counts that person that day. An operator-proposed alternative excludes them starting that day. The caller materialized the alternative before reference access, preserved the workbook's shared formula and adjusted the dependent difference cell. Independent integer counts and a SQLite date-interval join agreed on both policies for every month. One of the twelve target values changed. The original failed and the alternative passed the upstream workbook comparator.

Each model then received the same instruction, anonymized employment dates and both monthly result vectors, in both orders, without access to the reference or candidate authorship. Llama chose the first proposal twice. Qwen chose the original twice. The frozen unanimity policy retained the failing workbook. This demonstrates a real, reference-verified alternative and zero realized repair gain from model selection on this single known failure. A termination date can plausibly mean the first inactive day or the last active day. The published grade resolves this fixture only.

## Research implications

GitHub's HydraFusion chooses among direct answers, escalation and peer critique according to the task. Its published comparisons combine routing, worker choice and review. A December controlled study found that independent sampling and private revision explain much of the apparent gain attributed to debate. Another December study documents both wrong-to-right and right-to-wrong changes as rounds increase. Count both whenever a critic can replace a strong author's answer. [GitHub HydraFusion](https://github.blog/ai-and-ml/github-copilot/project-hydrafusion-frontier-quality-via-multi-model-orchestration/) · [Matched debate and revision](https://arxiv.org/abs/2612.04570) · [Consensus Without Verification](https://arxiv.org/abs/2612.20577)

SheetAlign selects programs through agreement on the workbook states they produce. SpreadsheetAgent reports 38.16% with GPT-OSS-120B using localized inspection and a separate structural verification step. Their benchmarks and operating conditions differ from this 400-task submission. They motivate comparing the executed outputs from independent authors and exposing the smallest input that distinguishes two proposals. AdaFuse also selects the point where models interact, using uncertainty during decoding. That method needs access to intermediate generation signals. [SheetAlign](https://arxiv.org/abs/2611.26069) · [SpreadsheetAgent](https://aclanthology.org/2026.acl-long.86/) · [AdaFuse](https://aclanthology.org/2026.acl-long.1974/)

## Reproduce

Run from this directory with Python 3.11+ and Node 24+. Set CACHE to a private directory. Acquisition verifies archive and blob digests and reuses existing files. The first commands need no model service.

```sh
python3 source.py "$CACHE"
python3 audit.py observe "$CACHE" "$CACHE/reproduced.jsonl"
cmp "$CACHE/reproduced.jsonl" observations.jsonl
python3 audit.py grade "$CACHE" observations.jsonl f427ae050d36e552a6efe50edfb87cb396bce1fc3e3fee72023294e64f4eb343
python3 report.py "$CACHE" observations.jsonl review-decisions.json
python3 -m unittest discover
node --test review.test.mjs
```

For new inference, the local Ollama service must already contain both pinned weights. Each acquisition reuses its own completed ledger. Give score mode a fresh destination. For a new run, keep its decisions together with a copy of observations.jsonl in a private report directory. Grade that directory to distinguish new decisions from the published run.

```sh
python3 packets.py "$CACHE" observations.jsonl "$CACHE/packets.json"
node review.mjs acquire "$CACHE/packets.json" "$CACHE/reviewer-run"
node review.mjs score "$CACHE/packets.json" "$CACHE/reviewer-run" "$REPORT/review-decisions.json"
python3 boundary.py "$CACHE" "$CACHE/boundary"
node choose.mjs acquire "$CACHE/boundary"
node choose.mjs score "$CACHE/boundary" "$REPORT/boundary-decisions.json"
```

Download the pinned upstream [evaluation.py](https://raw.githubusercontent.com/RUCKBReasoning/SpreadsheetBench/49b73a94775fb489063f60ca1865e3a650079a79/evaluation/evaluation.py) once. The scripts verify its SHA-256 before running it. The reference environment used Python 3.13, openpyxl 3.1.5, numpy 2.5.5 and tqdm 4.70.2. Grading reads cached values without opening Excel. The boundary grader first replays both sealed native ledgers and checks that the public decisions match.

```sh
python3 grade-boundary.py "$CACHE" "$CACHE/official-evaluation.py" "$REPORT"
python3 regrade.py "$CACHE" "$CACHE/official-evaluation.py" "$REPORT"
```

## Can two other spreadsheet agents supply a better workbook?

For the same 274 cell-level tasks we compared complete outputs from three submissions. SheetXL used Opus 5.5. GRID used Claude Sonnet 5 with planning and verification. Leni used Claude Opus 4.6 with LibreOffice recalculation and its own small verifier. The task IDs align. The peer archives do not supply byte-identical starting inputs for independent verification. These are different agent workflows from one frontier model family. Their original inference costs differ. [GRID run configuration](https://github.com/GRID-is/spreadsheetbench-results/blob/713f6462763bcb940c748c834ae7a536d19d50e6/verified_400/submission/run.json) · [Leni submission](https://github.com/arnabdastidar/leni-spreadsheetbench-submission/tree/e1bd43ea9a49e9ec8ba4db547e8fbe1c2c30e6f5)

The caller compares typed cached values across every cell in the original answer range. When both peers agree and SheetXL differs, it selects the complete GRID workbook. Otherwise it keeps SheetXL. We sealed all 274 selections before grading either peer. Eleven triggered a replacement. Exact numeric equality in selection is stricter than the grader's two-decimal comparison. Formatting and behavior on edited input data are outside this value-based endpoint.

| Whole workbook | Shipped comparator | Canonical target coordinates |
| --- | ---: | ---: |
| SheetXL alone | 266/274 | 268/274 |
| GRID alone | 256/274 | 258/274 |
| Leni alone | 252/274 | 253/274 |
| Frozen peer selection | 264/274 | 266/274 |
| Perfect choice in hindsight | 268/274 | 270/274 |

The two peers supplied a passing workbook on the termination-date task. They also agreed on three replacements that turned passes into failures. The other seven switches preserved the original pass/fail outcome. On the two frozen hash halves the net change was zero for 133 tasks and minus two for 141 tasks. Retain the original as the default. The public grades cover all three returned files with the same evaluator. The canonical sensitivity uses its comparison of cell values after resolving the caller's input sheet and range.

As an exploratory review trigger, disagreement between SheetXL and GRID flagged 28/274 tasks, catching four of eight strict failures or four of six canonical-range failures. The two authors agreed on 246 tasks, so a sequential implementation of this particular three-author rule can skip Leni on those tasks with identical decisions. This saves hypothetical author invocations. No billed production run or latency comparison was made.

```sh
python3 peers.py "$CACHE" "$CACHE/peer-choices.jsonl"
cmp "$CACHE/peer-choices.jsonl" peer-choices.jsonl
python3 peer_grades.py grade "$CACHE" "$CACHE/official-evaluation.py" peer-choices.jsonl "$CACHE/peer-grades.jsonl" dc66ff909c8121b953050b544396203dca09bc8cc0d2efe2dbab88a2cbe8bcba
cmp "$CACHE/peer-grades.jsonl" peer-grades.jsonl
python3 peer_grades.py report peer-grades.jsonl
```

## Review a pair of local workbooks

Given the original input and two returned workbooks for the same task, compare the cached values in the range the caller requested. The command runs locally with Python's standard library. It reports a count and up to eight differing cell locations in row order within each sheet. The original, peer and input files are read-only. A disagreement identifies a place to inspect. Agreement can hide the same mistake in both workbooks.

```sh
python3 triage.py compare input.xlsx original.xlsx peer.xlsx "'Monthly Report'!E2:P2"
```

Use an explicit sheet name or the input workbook's first sheet. For an implicit sheet both outputs must retain that first sheet. Status is `agree`, `review`, or `unavailable` for an unsupported, missing or over-limit target. The limit is 4,096 unique cells. Numeric, text, Boolean and typed error values are distinguished. Blank and missing values compare equal. This checks the saved values of the supplied local files. It cannot compare visual formatting, recover an omitted formula cache or establish that either author's formula is correct. On the real termination-date repair, the command found the single differing cell, E2, among 12 target cells.

### Transfer to previously unused sheet-level tasks

We froze the Opus 5.5 versus Sonnet 5 disagreement rule before examining the other 124 delivered sheet-level tasks or their per-case grades. Their task IDs and input file hashes are disjoint from the cell-level study. One original submission plus one peer submission is needed per task. The archive replay added zero paid inference.

| Grading population | Eligible for this metric | Sent for review | Failures found / present | Expected from same-size random review | Exact one-sided p |
| --- | ---: | ---: | ---: | ---: | ---: |
| Comparable, shipped comparator | 107 | 19 | 2/4 | 0.71 | 0.144 |
| Comparable, caller's canonical range | 107 | 19 | 2/4 | 0.71 | 0.144 |
| All delivered, published strict labels | 124 | 19 | 2/7 | 1.07 | 0.291 |

The unmodified comparator passed Opus on 103/107 comparable files and Sonnet on 92/107. Sonnet also failed all four cases Opus missed. Two of those four had identical target values. Even perfect selection between the two existing files could not improve on Opus here.

The 19-item queue contained 17 passing workbooks. Nine of the other tasks exceeded the range cap and eight used unsupported ranges. Three of those 17 failed, reducing coverage-adjusted recall to 29%. The direction transferred, but these counts leave substantial uncertainty about the advantage over random review. This evaluation measures prioritization for inspection. No model was asked to revise a flagged workbook.

```sh
python3 triage.py observe "$CACHE" "$CACHE/triage-observations.jsonl"
cmp "$CACHE/triage-observations.jsonl" triage-observations.jsonl
python3 triage_grades.py grade "$CACHE" "$CACHE/official-evaluation.py" "$CACHE/triage-grades.jsonl"
cmp "$CACHE/triage-grades.jsonl" triage-grades.jsonl
python3 triage_grades.py report triage-grades.jsonl
```
