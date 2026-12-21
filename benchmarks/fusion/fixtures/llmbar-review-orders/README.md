# Does an early peer save a reread?

On Princeton's LLMBar, using GPT-4 to review a Falcon-180B preference before repeating the Falcon read reduced the number of archived judgments consulted from 1,083 to 999. Both schedules selected the same candidate on every one of 419 instructions, with 323 correct. A single GPT-4 review scored 352/419 with 419 judgments. The early schedule saves 258 Falcon reads and adds 174 GPT reads; actual costs depend on the two providers.

| Primary / peer | Correct, reread first | Correct, peer early | Judgments, reread first | Judgments, peer early | Changed index or availability |
| --- | ---: | ---: | ---: | ---: | ---: |
| GPT-4 / Llama-2 70B | 348 | 348 | 868 | 1,029 | 1 |
| GPT-4 / Falcon-180B | 354 | 354 | 868 | 999 | 0 |
| Llama-2 70B / GPT-4 | 224 | 225 | 940 | 1,028 | 1 |
| Falcon-180B / GPT-4 | 323 | 323 | 1,083 | 999 | 0 |

The roles matter. For GPT-4 first with Falcon, either schedule recovered seven and lost five versus GPT-4 alone. The early schedule reduced GPT reads from 838 to 580 but raised Falcon reads from 30 to 419. With constant per-judgment costs, early consultation would cost less when a Falcon judgment costs less than 258/389 of a GPT judgment. For Falcon first with GPT, the threshold applies in reverse: 258 Falcon reads saved for 174 extra GPT reads. The release provides no comparable per-request token counts or live latency. Two unparseable open-weight votes explain why scheduling changed availability on a row in each Llama pairing. The selected source can change on agreement even when the candidate index is identical.

## Compare with an actual same-model deciding judgment

The publisher's separate GPT-4 Swap run used two first-stage reviews and consulted a GPT-4 synthesizer on disagreements. First-stage winners differed from the Vanilla archive on 55 instructions. For this control, give every method the **same two Swap first-stage judgments**. On the same 47 disputed pairs, either use the stored GPT-4 synthesis in the assigned orientation or use the independent peer's Vanilla vote.

| Final judge on conflicts | Natural / 100 | Four adversarial subsets / 319 | Overall / 419 | Judgments |
| --- | ---: | ---: | ---: | ---: |
| GPT-4 synthesis | 94 | 256 | 350 | 885 |
| Llama-2 70B | 95 | 235 | 330 | 885 |
| Falcon-180B | 95 | 247 | 342 | 885 |

GPT-4 seeing its two recorded explanations differs from a fresh, independent vote. The 70B peer rescued five and lost 25 against the self-synthesis control; Falcon rescued four and lost 12. The small gain on Natural did not carry to the other subsets. These are historical instruction-following scores against curated binary labels. The archive has no graded preference strength.

## Reproduce

Use the 25 files listed in the manifest with their original paths from [LLMBar at 900616b](https://github.com/princeton-nlp/LLMBar/tree/900616bff90b6c6c8e1681f7d079250637c55992). All five source datasets, all 15 Vanilla files and five GPT-4 Swap files are verified before their stored votes contribute to the report.

```sh
node replay.mjs /path/to/LLMBar
```

Each subset is independently counterbalanced by sorting row indices by SHA-256 of the JSON array `["llmbar-order-v1", subset, index]` and alternating the initial order. Both schedules use the actual caller helper on opaque candidates. A saved binary winner is already mapped to the source answer index by the producer; the replay maps it into the displayed slot exactly once at the caller boundary. A missing parsed winner terminates a contacted reader. The producer left the finish field blank for its local open-weight models. The offline adapter uses their published parsed winners. All scores, counts and casewise schedule changes are reported by subset. [Publisher evaluation and swap mapping](https://github.com/princeton-nlp/LLMBar/blob/900616bff90b6c6c8e1681f7d079250637c55992/LLMEvaluator/evaluate.py#L353-L425)
