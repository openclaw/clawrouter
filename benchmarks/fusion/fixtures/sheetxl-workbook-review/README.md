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
