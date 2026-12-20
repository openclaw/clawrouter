# Checking a single cell

When a question names a row and a numeric column, the table itself can supply an independent candidate. Run a source lookup on a context object, optionally asking one local model to confirm the candidate. This is an opt-in experiment for short tables.

```sh
python3 literal_lookup.py < context.json
python3 literal_lookup.py --confirm-with qwen3-coder-next:q4_K_M < context.json
```

The first command returns a proposal with its row and column, or an abstention. The second sends the original table and question to the model only when a proposal exists. A completed integer answer must agree with the source value for the result to be accepted. An accepted zero remains zero. Responses report the number of model calls.

The lookup case-folds Unicode text and compares whole-token sequences. It requires one explicitly mentioned header with an integer somewhere in its column, a separate named cell identifying a single row, and an integer at their intersection. The row and column names must have separate occurrences in the question. It rejects some common comparisons, conjunctions and additional numeric conditions. A header can also appear as ordinary language or refer to a filter. Inspect the cited cell to check its role in the question.

## What the test supports

On the WikiSQL test split, 65 of 2,435 questions from 807 eligible short sports and entertainment tables met the rule. The test sampled 48 distinct matched page titles from the 57 available. Selection used the question and table alone. All 48 count in the score, including two whose reference query returned text. Each checkpoint ran both direct and arithmetic-expression prompts, for 192 local model calls.

| Policy on the 48 matched titles | Correct | Wrong | Abstained |
| --- | ---: | ---: | ---: |
| Source lookup alone | 41 | 7 | 0 |
| Direct 79.7B | 38 | 10 | 0 |
| Direct 30.5B | 36 | 12 | 0 |
| Two arithmetic expressions agree | 29 | 7 | 12 |
| Source and direct 79.7B agree | 38 | 5 | 5 |
| Source and direct 30.5B agree | 35 | 4 | 9 |

The source corrected three large-model answers and spoiled zero on this selected sample. Requiring the larger model's confirmation kept all 38 of its correct answers and abstained on five of its errors. The matched questions represent 2.7% of screened questions. This experiment estimates performance only on that narrow slice.

Before grading the separate development split, the same rule screened 1,277 questions and matched 38 across 33 additional page titles. All 33 available titles were tested with 132 more local calls. The cell proposal and the direct 79.7B agreed on every answer, including three wrong ones. Both scored 30/33 and confirmation changed no decisions. The 30.5B answered 28 correctly. Agreement between the two arithmetic workers returned 22 correct and five wrong with six abstentions.

Grades use the released SQL, including disagreements between its result and a natural reading of the question. For example, the Tamworth attendance question has 1,152 in the matching cell, but the reference counts matching rows and returns one. Both the direct model and the lookup got that item wrong under the published query. In a different item, the source rule selected an episode number when the question requested the director. All scores retain both cases.

Replay the compact observations with Python 3.10 or newer. Source verification checks the six original release files, rebuilds eligibility and selection for both splits, reruns each chosen lookup and executes each reference query on the read-only databases. The screen uses the topical title filter in `screen_lookup.py`, excludes normalized title hashes from the previous WikiTableQuestions study, and selects at most one question per title in the salted hash order of release line indices. The development screen also excludes every title matched in the WikiSQL test screen.

```sh
python3 replay_lookup.py
python3 replay_lookup.py --verify-source /path/to/WikiSQL/data
python3 -m unittest discover
```

The source is Zhong, Xiong and Socher's WikiSQL. Observations store release line numbers (zero-based), table and context identities, model predictions and numeric grades. The original questions, tables and database are available from the authors. [Pinned release and license](https://github.com/salesforce/WikiSQL/tree/cffb423077756d04c1bac5bcd45167c86903fbcb) · [Original execution semantics](https://github.com/salesforce/WikiSQL/blob/cffb423077756d04c1bac5bcd45167c86903fbcb/lib/dbengine.py)
