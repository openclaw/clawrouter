# Did the second repair contribute anything on SQLite quoting?

A Claude Opus 5 patch fixed default quoting but missed invalid-option handling. A fresh GPT-6.3 Astra patch given the complete public issue fixed invalid-option handling but left keyword aliases unquoted. We ran the same nine tests against each patch and gave their observed results to a new Astra writer. The writer repaired all nine behaviors with the results alone. A later control using only Astra's own results repaired five. A counterbalanced repetition reversed the apparent advantage of sharing different workers’ results. All runs concern one selected issue.

| Input to the Astra writer | Public behaviors / 9 | Registered fix / 1 | Preservation labels / 29 | New call, USD at catalog rates |
| --- | ---: | ---: | ---: | ---: |
| Original archived issue | 4 | 0 | 29 | 0.125364 |
| Complete issue | 5 | 1 | 29 | 0.129264 |
| Complete issue and public expectations | 5 | 1 | 29 | 0.145864 |
| Complete issue and Astra’s observed results | 5 | 1 | 29 | 0.137984 |
| Both workers’ observed results | 9 | 1 | 29 | 0.146064 |
| Both results and Astra’s patch | 5 | 1 | 29 | 0.164144 |
| Both results and both patches | 9 | 1 | 29 | 0.215964 |

All revision arms used the complete issue and identical source from the three production files that mention the existing sibling option. They used medium reasoning, a 4,096-token output cap and the same six-edit interface. The initial three revision arms shared the same anonymized test observations; only access to the draft patches varied. Their decision was sealed before grading. The expectations-only and self-results arms were added afterward to check whether the second worker's behavior mattered. Sampling variation, prior exposure to the public task and source retrieval can all affect the result.

The tariff column covers the displayed request. A full workflow also needs its donor attempts and test runs. The historical Opus generation cost is unknown. The eleven fresh requests, including the repetition below, totaled $1.650224 at catalog rates. Their recorded gateway charges totaled $0.011. The selected revision came from the observations-only arm. Its public check gain over the complete-issue writer was four. The single registered fix was already satisfied by the complete-issue writer.

## Does a second, different report help?

Four additional Astra calls used the same complete issue, source, public checks, instructions and response budget. Every request had two anonymous report slots and zero patches. In the duplicate condition, both slots contained Astra's own results. In the mixed condition, the slots contained the Astra and Opus results. We reversed the displayed order and alternated which condition ran first across the two blocks.

| Input | Forward public score | Reversed public score | Qualified keyword checks in each order |
| --- | ---: | ---: | ---: |
| Duplicate self-results | 9/9 | 9/9 | 28/28 |
| Different workers’ results | 5/9 | 5/9 | 4/28 |

All four passed the registered fix and all preservation labels. The new arms held the number of report slots constant. Their token counts can differ. The reversal prevents attributing the original gain to cross-provider diversity.

A separate, deterministic source check isolated the edit that produced the observed difference between the complete-issue patch and the first shared-results patch. Replacing only the block that constructs the modified SQL segment with the shared patch’s call to `context.segment.edit(raw=quoted_identifier)` raised the direct patch from 5/9 to 9/9. Moving the direct patch’s segment-construction block into the working patch lowered it from 9/9 to 5/9. Both hybrids preserved all 29 labels and passed the registered fix. The named predictions `direct-with-segment-edit` and `shared-with-new-segment` reproduce this program-level intervention.

## File composition and a second behavioral check

All three source files had conflicts in a three-way line merge. We evaluated all 27 assignments of parent, Opus or Astra versions to those three files. After requiring all four controls, the best public score was 5/9. The tie-break selected Astra's plugin configuration and the parent's other two files by minimum changed lines and then candidate ID. That patch also passed the registered fix.

After seeing the nine-probe results, we froze a second check covering ten other mixed-case identifiers, two quote styles and two ordinary aliases. It checks the SQL text, then executes it in SQLite and checks the returned column name and value. Of 44 attempted cases, 24 defect cases and four preservation controls qualified against the parent and reference. The reference itself missed the other 16 expected outputs. The initial revisions using both sets of results, with zero or two drafts, matched the reference on all 28 qualified checks. The complete-issue, expectations-only and self-results writers passed the four controls and zero of the 24 defect cases. This measures related behavior within the same issue. All 44 outcomes are in `keyword-checks.csv`.

## Reproduce

Run the standard-library replay from this directory. The selector uses public observations and does not read `grades.csv`. Emitted JSONL predictions can be passed to a compatible SWE-bench harness.

```sh
python3 -B replay.py --select
python3 -B replay.py --variant evidence > prediction.jsonl
python3 -B replay.py --source "$SQLFLUFF_REPO" --composition parent parent astra
```

To reconstruct any of the eleven inference inputs offline, export `problem_statement` for `sqlfluff__sqlfluff-7622` from the pinned task table to a text file. The request builder checks the original and published statement hashes, reads the exact parent source spans, and supplies only the recorded inputs for that arm. It prints an OpenAI-compatible request body and performs no inference.

```sh
python3 -B request.py evidence --source "$SQLFLUFF_REPO" --statement "$PUBLIC_ISSUE_TEXT" > request.json
```

The composition command reads the pinned Git object and applies donor diffs in a temporary directory. Its three file arguments correspond to default configuration, the RF06 rule and the rule plugin. The output digest must match the measured composition. For behavioral execution, use an isolated checkout at the base recorded in `predictions.json`, apply the chosen model patch, and use the SQLFluff 4.0.4 environment from the [shared-probe benchmark](../README.md).

```sh
python -I -B ../observe.py "$CANDIDATE_SOURCE" 7622
python -I -B probe_keywords.py "$CANDIDATE_SOURCE"
```

For the independent grade, apply the task table's `test_patch` and run its `install_config.test_cmd`. There are 30 registered labels and 33 collected pytest node IDs. Three preservation labels truncate within a parameter at the first space. All concrete cases matching each label had to pass; collection metadata supplied the raw string for one locally generated parameter ID. The parent failed only the target label; the reference passed all labels.

Predictions include patch context from the MIT-licensed SQLFluff parent. The archived Opus patch comes from the Nebius Spring release and the grade definitions come from the published task table, distributed under CC BY 4.0. The controls use archived Opus draw 0 and fresh OpenAI draws. [SQLFluff license](sqlfluff-LICENSE.md) · [Affected task](https://github.com/sqlfluff/sqlfluff/pull/7622) · [Pinned trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/data/python_spring2026) · [Task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet)
