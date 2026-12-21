# When do two frontier readers improve a chart answer?

On 3,990 scorable descriptive questions about scientific figures, replacing Claude 3.5 Sonnet's answer with GPT-4o's when Gemini 1.5 Pro agreed with GPT yielded **17 extra correct answers**. The same rule lost seven on 1,000 reasoning questions. These are archived responses and the authors' GPT-4o grades. This benchmark selects a complete existing answer. It does not measure generating a new answer from a scout's evidence.

| CharXiv validation | Questions | Claude | GPT-4o | Gemini | Selected | Rescues / regressions versus Claude | Paired 95% interval (percentage points) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Descriptive | 3,990 | 3,372 | 3,370 | 2,870 | **3,389** | 29 / 12 | +0.13 to +0.75 |
| Reasoning | 1,000 | **602** | 471 | 433 | 595 | 1 / 8 | −1.30 to −0.10 |

All three model releases contain the same 4,000 descriptive questions and 1,000 reasoning questions on 1,000 figures. Ten descriptive questions have a −1 Claude grade; all fixed readers and selectors use the remaining 3,990. We verify figure and category for every generation, the descriptive question index or exact reasoning question, and the score record ID against the official question inventory. Each confidence interval uses 2,000 paired bootstrap draws of whole figures. The reported gain concerns these readers and this release. [Official questions](https://github.com/princeton-nlp/CharXiv/tree/7ebe88f78dee387691551f071abcb2b9e1a8025b/data) · [Released answers and scores](https://huggingface.co/datasets/princeton-nlp/CharXiv/tree/f441eb632fc62f6f777830a0f47619e6e86459b0/existing_evaluations) · [Paper](https://arxiv.org/abs/2406.18521)

## What agreement buys

Ask Claude and GPT on every item. If GPT's answer is empty or already agrees with Claude, return Claude. Otherwise ask Gemini. Switch only when Gemini's nonempty key matches GPT's key. The switch always returns GPT's original response. Keys use only raw response text. They normalize case, whitespace and one trailing period, recognize explicit leading yes/no, exact not-applicable forms, bare numeric values with an optional percent unit, and simple line, label, subplot or tick counts. Other text, including long responses, must match in full after normalization. No grader-extracted answers or reference answers enter selection. The strict ablation uses normalized text alone.

On descriptive questions the rule used 3,990 Claude, 3,990 GPT and 3,639 Gemini calls, or 2.91 calls per answer. Strict matching got the same 3,389 correct with 72 additional Gemini requests. On reasoning questions it used 990 Gemini calls. There are no comparable recorded bills or timings. The per-item oracle that can see the grades would score 3,767 and 744 respectively. Thirteen of the 17 net descriptive gains occurred on questions asking for the names in the legend. That breakdown was examined after evaluation.

Among the 539 descriptive switches, GPT and Gemini received different grades 16 times, ten with byte-identical answers. Returning Gemini's full response on the same switches scores 3,381, a gain of nine with an interval of −0.10 to +0.55 points versus Claude. Counting the worse peer grade on every switch gives 3,377, and counting the better gives 3,393. These are sensitivities to wording and grader inconsistency. They limit how much of the measured gain can be attributed to a better final answer. The reasoning result stays at 595 under either peer. Deployment requires separate quality and cost qualification.

[Routing by the requested chart field](field-routing.md) compares single-reader calibration and transfer to a different generation of models.

## Reproduce

Run these commands in this directory. The 14 JSON files total 6,438,908 bytes. Fetch verifies every Git blob before promotion into the cache. Subsequent replays and tests run offline with Python 3.10+.

```sh
python3 -B replay.py /path/to/charxiv-cache --fetch
python3 -B replay.py /path/to/charxiv-cache
python3 -B -m unittest test_replay
```
