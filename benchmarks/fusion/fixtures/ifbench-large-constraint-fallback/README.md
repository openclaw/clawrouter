# Can explicit answer checks justify a second large-model call?

Most of the apparent benefit here comes from recovering missing answers. On 288 archived IFBench prompts, Gemini 3 Pro Preview passed 108 strict grades. Asking Qwen3-235B-A22B-Instruct-2507 only after a supported clause failed raised this to 123, below Qwen alone at 126. On the 163 prompts where both returned text, the same checks raised Gemini from 108 to 111 with 17 extra calls (three rescues, zero losses, two-sided exact McNemar p = 0.25). The nominal 15 rescues in the full archive therefore include 12 missing Gemini answers. [Frozen design and diagnostic addenda](protocol.md)

| Primary → second model | Single scores in order | Routed strict / 288 | Calls | Switches | Strict rescues / losses | Both nonblank: primary → routed |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Gemini → Qwen | 108 / 126 | 123 | 336 | 16 | 15 / 0 | 108 → 111 of 163 |
| Gemini → gpt-oss-120b | 108 / 141 | 129 | 336 | 24 | 21 / 0 | 106 → 110 of 157 |
| Qwen → Gemini | 126 / 108 | 135 | 334 | 14 | 9 / 0 | 96 → 105 of 163 |
| gpt-oss-120b → Gemini | 141 / 108 | 145 | 319 | 7 | 4 / 0 | 103 → 107 of 157 |

The original policy reads the visible prompt and candidate text. If any supported English clause fails, it asks the other model and switches only when that answer passes all matched clauses. An unsupported prompt or two failed answers keep the first. The 12 supported templates cover 86 prompts. On those, the primary policy went from 34 to 49 strict passes (Qwen alone 43). On the remaining 202, it returned Gemini's 74 passes (Qwen alone 83). It rescued 12 single-constraint prompts and three multi-constraint prompts. Among 164 nonblank Gemini drafts the policy called Qwen 18 times; among 124 blank drafts it called Qwen 30 times. Accepting all 48 requested Qwen answers without checking them also gave 123 strict passes. Uniformly switching 48 prompts gives 111 in expectation. The unattainable perfect chooser scores 162.

**Output availability.** The raw archive has 124 JSON nulls for Gemini, 58 for gpt-oss and one whitespace-only string for Qwen on these 288 prompts. The grading files use empty strings for nulls. The source gives no per-request termination data. A diagnostic devised after scoring retries only blank Gemini answers: 138 strict passes with Qwen (412 calls), or 146 with gpt-oss (412 calls). Combining blank recovery with clause checks gives 141 or 150 (430 calls each). When both models returned text, Gemini → Qwen went from 119 to 120 under loose grading and Gemini → gpt-oss from 117 to 119. Excluding blanks selects a different population. The archive cannot identify a causal benefit from using a different provider instead of retrying the same model.

**Coverage and uncertainty.** The upstream release has 300 unique prompts. Each archive contains the same 294 unique prompts, of which 288 match upstream exactly. Twelve upstream prompts have no exact archive match and six archive-only strings are omitted. Only two of the 12 unmatched upstream prompts trigger a supported clause. The primary policy must retain Gemini on the other ten. Across all 300 the strict gain over Gemini is therefore bounded at 13–17 correct. The conservative range versus Qwen alone is −15 to +9. Source hashes, strict/loose agreement on answer text, raw-to-graded normalization and instruction identity are checked before producing any score. Answer checks approximate visible clauses and never read official verdicts. They rejected three Gemini answers that passed strict grading and accepted seven that failed on the covered cohort. Neither grader evaluates overall helpfulness. Logical calls use historical completions, without live latency, costs, same-model second attempts or production routing. Frozen and exploratory results are labeled separately.

## Reproduction

Python 3.10+ with its standard library. From this directory:

```sh
python3 score.py
python3 -m unittest test_replay
python3 build.py /path/to/pinned-inputs /path/to/rebuilt.csv
cmp votes.csv /path/to/rebuilt.csv
```

[inputs.json](inputs.json) lists the ten public source URLs, target filenames and SHA-256 hashes. The score table retains prompt digests, matched rule names, and answer/grade indicator bits. For uncertainty it prints the exact two-sided paired test on wins and losses. It also prints the reverse orders, loose grading, full-model nonblank intersection and call-matched controls.

Derived from [Shisa AI's IFBench results](https://huggingface.co/datasets/shisa-ai/eval-IFBench-results/tree/3249cd8f6624a1c1a00b7d084214cffdb189ad51) under the [Open Data Commons Attribution License 1.0](https://opendatacommons.org/licenses/by/1-0/), using [AllenAI's IFBench prompts](https://github.com/allenai/IFBench/tree/36e538d6c7fd293a810c662db36f2e359f87855d). A [separate checker audit](https://github.com/XiaoyuanWang111/ifbench-audit/tree/a31c6841dae2632dafda740bd51496843d9e5f38) documents grading defects and evaluates replacement checkers on its own model panel. This replay uses Shisa's archived grades.
