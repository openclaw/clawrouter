# Does a large fallback help after the checkpoints were released?

The previous R1/Claude vote used problems that predate both checkpoints. Use the last complete calendar month of the pinned LiveCodeBench v6 release, March 2025. Include every LeetCode method problem in that month: 27 tasks from five contest weekends, selected from dataset metadata before accessing these submissions' outcomes. Use all public input/output examples from the dataset. No candidate receives feedback. Execute each submitted Python program with the same isolated example judge used in the earlier study.

The primary comparison is GPT-4o-2024-08-06 then DeepSeek-V3 versus the same GPT checkpoint twice. The secondary comparison starts from V3 and retries with Claude-3.5-Sonnet-20241022 versus V3 again. Publish all nine ordered choices and every direct model regardless of outcome. Each submission has ten draws at temperature 0.2. Keep an anchor passing all public cases. When it fails, accept the retry only if it preserves all previous passes and gains a pass. Average over 90 ordered distinct repeats or 100 ordered cross-family draws per task, weighting tasks equally. Report official full-suite passes, logical calls, paired task gains and losses relative to a repeat, and any public failures on officially correct code.

These three releases predate March 2025. The R1-0528 archive covers problems only through early April 2025, before that checkpoint's release, so this panel cannot supply the equivalent R1 comparison. The archive's two Opus 4 configurations and Qwen3-235B each provide one sample per problem. They cannot support a same-checkpoint retry baseline. Calendar separation reduces direct contest exposure. Reused algorithms, similar earlier problems and details of the submission environment remain possible confounds. No token receipts, bills or live latency are present.

### Archive coverage recorded before scoring

All 27 questions align on prompt, starter code and contest date across the three archives. GPT and Claude each contain ten draws on all 27. V3 has ten draws on 11 and zero on 16. Preserve all 27 for GPT/Claude and report the full three-model comparison on the 11 complete tasks separately. Report task IDs and coverage, and run a full-panel sensitivity calculation for GPT → V3: where V3 is unobserved, keep GPT if its public checks all pass; otherwise bound the unobserved selected verdict between keeping a correct anchor or replacing it, using zero and one as conservative endpoints. Do not label an unrecorded draw a model failure. No official outcomes were inspected to determine this amendment.

The original checkpoint announcements date the GPT-4o snapshot to August 2024, Claude 3.5 Sonnet to October 2024 and DeepSeek-V3 to December 2024. The [LiveCodeBench Pro study](https://arxiv.org/abs/2506.11928) also uses rolling contest releases to reduce exposure. This experiment uses ordinary LiveCodeBench v6 and its published submissions. [OpenAI](https://openai.com/index/introducing-structured-outputs-in-the-api/) · [Anthropic](https://www.anthropic.com/news/3-5-models-and-computer-use) · [DeepSeek](https://api-docs.deepseek.com/news/news1226/) · [pinned dataset](https://huggingface.co/datasets/livecodebench/code_generation_lite/blob/0fe84c3912ea0c4d4a78037083943e8f0c4dd505/test6.jsonl)

## Outcomes

| Complete submissions | Direct GPT | GPT → GPT | GPT → Claude | GPT → V3 | Direct Claude | Direct V3 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT and Claude, all 27 | 34.44% | 35.31% | 35.74% | partially observed | 31.48% | partially observed |
| All three, 11 tasks | 18.18% | 18.18% | 18.18% | 21.82% | 17.27% | 22.73% |

The primary GPT → V3 comparison gained 3.64 points over the equal-call GPT retry on the 11 complete tasks. One task improved and ten tied. Both policies used 1.427 logical calls per task. The stronger starting model reversed the result: V3 → V3 reached 28.18%, while V3 → Claude and V3 → GPT both reached 23.64% at 1.545 calls. Two tasks favored a V3 retry over a Claude retry; nine tied. Direct V3 solved 22.73%. The measured best option on these 11 tasks was to start and retry with V3.

Even choosing with access to the official answers, the sampled V3/Claude pair could reach only 24.45% on the 11 complete tasks. The ordinary V3 retry reached 28.18% and its sampled pair ceiling was 29.09%. A stronger selector alone cannot close this gap. Across all 27, the checked GPT/Claude pair already reached its sampled pair ceiling of 35.74%. Each ceiling concerns one anchor and one alternate per problem, averaged over their draw positions.

Across all 27, GPT → Claude gained 0.43 points over a repeat at 1.341 calls; one task improved and 26 tied. Claude → GPT scored 33.52% versus 33.13% for Claude → Claude at 1.259 calls. This cohort is appreciably harder for these checkpoints than the older panel. The observed change in scores cannot separate task difficulty from release timing.

The V3 archive has no raw response or extracted program for 16 tasks despite containing ten verdict slots for each. Dropping those tasks changes the available GPT direct score from 34.44% to 18.18%. On the full 27-task primary comparison, the 45 GPT anchor draws that trigger an unavailable V3 retry give a conservative interval of **35.93% to 52.59%**. The endpoints hold observed verdicts fixed and assign all unknown selected outcomes zero or one. This is an identification interval on this archive, not a sampling confidence interval or a measured provider score.

All 69 public cases executed across the 650 available draw positions, giving 1,630 public verdicts. GPT passed every public case on 85 officially incorrect answers, Claude on 115; neither failed a public case on an officially correct answer. V3 passed every public case on 25 officially incorrect answers in its 110 draws. The JSON report includes the complete nine ordered routes, paired task IDs, observed pool ceilings and full-panel bounds.

## Reproduce

Use the pinned `test6.jsonl` and the example grader's existing pinned Python container and dependency cache. The three checksum-verified submission windows use 6.4 MB in total; `--fetch` retrieves missing windows. Omit it for strictly offline grading. Outcome files contain verdicts and model labels only.

```sh
python3 -B post_release.py "$cache" --fetch | cmp - post-release-grades.jsonl
node post-release-replay.mjs | cmp - post-release-results.json
node --test post-release-replay.test.mjs
```
