# What happens after a different model critiques the same first attempt?

On 23 elementary arithmetic problems where the actor received the same opening prompt, made exactly the same first attempt and saw the same environment response, the GPT-4-reviewed workflow finished **16** successfully. The GPT-3.5-family-reviewed workflow finished **seven**. Nine tasks improved and none regressed. The next actor step immediately finished three versus zero. Of the three first attempts explicitly marked as wrong proposed answers, neither reviewer produced an immediate successful correction. Most of this evidence concerns continuing a tool-using task over multiple rounds.

The actor was `gpt-3.5-turbo-0613` throughout. The same-family reviewer was `gpt-3.5-turbo-16k-0613`. All reviewer arms used MINT's `no_GT-textual` configuration, a five-step limit, at most two proposed solutions, tools and the countdown. The critic could see task instructions, the observed trajectory, tool results, and the environment's explicit wrong-answer indication where supplied. It did not receive the target reference as an input. GPT-4, Llama 2 70B Chat and Claude Instant were the three external reviewers selected before scoring. [MINT paper](https://arxiv.org/abs/2309.10691) · [Reviewer input construction](https://github.com/xingyaoww/mint-bench/blob/3f7f12c10bf763be1e6dbdeb42feb57624121f61/mint/envs/general_env.py#L101-L133)

## Whole workflows on the same tasks

| Domain | Tasks | Environment only | Same family | GPT-4 | Llama 2 70B Chat | Claude Instant |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| gsm8k | 48 | 21 | 14 | 34 | 20 | 24 |
| hotpotqa | 43 | 12 | 10 | 14 | 12 | 16 |
| alfworld | 134 | 56 | 43 | 89 | 24 | 50 |

Entries are counts of native success. The environment-only arm still gets tool results and wrong-answer signals. Its initial few-shot demonstration differs from the reviewer arms. Differences in these columns can include changes in the initial sample. All terminal errors remain in the denominators. [MINT example construction](https://github.com/xingyaoww/mint-bench/blob/3f7f12c10bf763be1e6dbdeb42feb57624121f61/mint/envs/general_env.py#L281-L292)

## Matched first opportunities to review

| Domain | External reviewer | Identical prompt and opening action | Also same observation and both received notes | Eventual successes, same → external | Rescues/losses | Gain, points [paired 95%] | Finished on next step, same → external |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| gsm8k | GPT-4 | 23 | 23 | 7 → 16 | 9/0 | +39.1 [+21.7, +60.9] | 0 → 3 |
| gsm8k | Llama 2 70B Chat | 29 | 28 | 10 → 14 | 7/3 | +14.3 [-7.1, +35.7] | 0 → 2 |
| gsm8k | Claude Instant | 29 | 29 | 7 → 13 | 7/1 | +20.7 [+3.4, +37.9] | 1 → 2 |
| hotpotqa | GPT-4 | 31 | 30 | 8 → 12 | 6/2 | +13.3 [-3.3, +30.0] | 0 → 1 |
| hotpotqa | Llama 2 70B Chat | 35 | 26 | 8 → 11 | 5/2 | +11.5 [-7.7, +30.8] | 0 → 0 |
| hotpotqa | Claude Instant | 31 | 23 | 8 → 9 | 3/2 | +4.3 [-13.0, +21.7] | 0 → 0 |
| alfworld | GPT-4 | 92 | 92 | 29 → 62 | 37/4 | +35.9 [+23.9, +46.7] | 9 → 22 |
| alfworld | Llama 2 70B Chat | 94 | 93 | 28 → 19 | 9/18 | -9.7 [-20.4, +1.1] | 8 → 12 |
| alfworld | Claude Instant | 90 | 90 | 27 → 36 | 24/15 | +10.0 [-3.3, +23.3] | 6 → 16 |

Match the complete first stored user message, assistant text, and observation including countdown **before** the first real feedback. The in-context demonstration itself contains a sample critique and is never counted as an intervention. Both real notes must be present. Read the subsequent assistant message from history. The output field `different_next_assistant_texts` compares its complete text; differently worded responses can request the same tool action. Count immediate success only when it is that rollout's final action and the terminal native outcome is successful. Different first actions, observations or missing reviews reduce the paired denominator. One trial per task and reviewer gives no independent seed control. Each interval resamples the paired tasks 3,000 times; intervals are descriptive and unadjusted for multiple comparisons. [Observation format](https://github.com/xingyaoww/mint-bench/blob/3f7f12c10bf763be1e6dbdeb42feb57624121f61/mint/datatypes.py#L81-L105) · [Feedback schedule](https://github.com/xingyaoww/mint-bench/blob/3f7f12c10bf763be1e6dbdeb42feb57624121f61/mint/envs/general_env.py#L214-L268)

On the intersection matched across all four reviewers, 18 arithmetic tasks had 5/13/10/8 successes for same-family/GPT-4/Llama/Claude respectively. The 14 HotpotQA tasks had 5/7/6/5, and the 67 ALFWorld tasks had 22/45/15/25. Llama review lost ground on the household simulator while gaining on elementary arithmetic.

## Token counts and failed runs

| Domain | Reviewer | Recorded actor tokens | Recorded reviewer tokens | Tasks with missing reviewer tokens | Context-length errors |
| --- | --- | ---: | ---: | ---: | ---: |
| gsm8k | Environment | 209,404 | 0 | 0 | 0 |
| gsm8k | Same family | 280,392 | 204632 | 0 | 1 |
| gsm8k | GPT-4 | 209,106 | 137107 | 0 | 0 |
| gsm8k | Llama 2 70B Chat | 294,813 | 265203 | 0 | 0 |
| gsm8k | Claude Instant | 259,699 | unknown | 47 | 0 |
| hotpotqa | Environment | 282,212 | 0 | 0 | 0 |
| hotpotqa | Same family | 344,428 | 274288 | 0 | 0 |
| hotpotqa | GPT-4 | 278,770 | 213837 | 0 | 0 |
| hotpotqa | Llama 2 70B Chat | 330,204 | 307517 | 0 | 0 |
| hotpotqa | Claude Instant | 298,205 | unknown | 43 | 0 |
| alfworld | Environment | 1,119,380 | 0 | 0 | 7 |
| alfworld | Same family | 1,106,333 | 983838 | 0 | 68 |
| alfworld | GPT-4 | 1,008,247 | 777358 | 0 | 30 |
| alfworld | Llama 2 70B Chat | 1,330,893 | unknown | 1 | 29 |
| alfworld | Claude Instant | 1,185,216 | unknown | 134 | 34 |

On ALFWorld, 28 of the 37 matched GPT-4 rescues were cases where the same-family workflow exceeded its context window. Two of the four losses ended in a context error with GPT-4 review. Restricting to the 40 cases where neither workflow exceeded its context gives 34 versus 27 successes. This conditions on a downstream outcome; it describes how the runs failed and cannot isolate critic quality. The archive does not support cross-provider dollar totals. A missing feedback counter is treated as unknown except where the run required no judge.

## Reproduce

The replay reads 15 content-pinned JSONL files and 1,125 trajectories, compares full task definitions across arms, and never executes recorded actions. Use a checkout of the [author release](https://github.com/xingyaoww/mint-bench/tree/3f7f12c10bf763be1e6dbdeb42feb57624121f61/data/outputs) or a flat cache with the filenames in [files.json](files.json).

```sh
python3 -B benchmarks/fusion/fixtures/mint-feedback/replay.py /path/to/mint-bench
python3 -B -m unittest discover -s benchmarks/fusion/fixtures/mint-feedback
```

The experiment measures real historical feedback and subsequent model actions under MINT's prompts. It supplies no production success or latency estimate for ClawRouter's draft-review request.
