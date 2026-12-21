# Can a 1T model and a 235B witness spare the flagship?

The Kimi-K2-Instruct-0905 model has one trillion total parameters and activates 32B per token. The Qwen3-235B-A22B-Instruct-2507 model has 235B total parameters and 22B active per token. This comparison uses their original factual answers and GPT-5's answers on the same prompts. [Kimi model card](https://huggingface.co/moonshotai/Kimi-K2-Instruct-0905) · [Qwen model card](https://huggingface.co/Qwen/Qwen3-235B-A22B-Instruct-2507)

Ask Kimi first. If its answer is short and unhedged, ask Qwen to corroborate it using the [previously frozen text rule](README.md). Deliver Kimi's answer when it qualifies; otherwise use GPT-5. The uncorroborated control accepts any short Kimi answer and goes straight to GPT on all others. Routing sees only the text from the workers it has called. Charge each request including the first model and unsuccessful confirmations.

| Policy | Previous eight topics, correct / 512 | Recorded USD | Held-out Other, correct / 79 | Incorrect / 79 | Recorded USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Kimi alone | 130 | 0.0548 | 18 | 61 | 0.00863 |
| Qwen alone | **290** | **0.0267** | **44** | 34 | **0.00592** |
| GPT-5 alone | 266 | 6.7646 | 36 | 37 | 0.96114 |
| Accept any short Kimi answer, else GPT | 245 | 5.7744 | 36 | 38 | 0.83467 |
| Accept corroborated short Kimi answer, else GPT | 267 | 6.7839 | 36 | 37 | 0.95783 |

**Qwen was the best standalone model on both samples.** Putting it in a corroboration role discarded most of its useful answers. On the held-out set, Qwen alone rescued 20 and lost 12 against GPT, and returned no usable text on one question. The corroborated cascade asked Kimi 79 times, Qwen 15 times and GPT 78 times. It skipped one GPT call, delivered exactly the same correct/incorrect/unattempted counts as GPT, and spent $0.00331 less at archive prices. It also used 105,023 recorded tokens versus GPT's 97,967. On the larger set it gained one answer against GPT while recording slightly more spend. Neither outcome qualifies the cascade over fixed Qwen on this workload. [Paired outcomes, calls and costs](trillion-results.json)

This was frozen before reading the Kimi and Qwen factual scores. The eight earlier topics had been studied with different workers. The independent transfer uses Google's previously unused Other category, preserving its actual mixture of questions. Every subset-500 question remains reserved. Require matching prompts, unchanged verified reference keys and a nonempty GPT response. Preserve missing responses from the other workers in the denominator and charge their source-recorded usage. One Qwen record in each cohort had no usable text. Across the two samples, 258 of Qwen's 334 credited answers contained the independently curated answer as a normalized phrase, as did 225 of GPT's 302 and 111 of Kimi's 148. This lexical audit does not independently grade paraphrases or contradictions. Scores come from the archive's historical judge. The dollar figures are reported historical prices, not a current provider quote or a charge from this experiment.

```sh
python3 trillion.py "$CACHE"
python3 -m unittest discover -p 'test*.py'
```
