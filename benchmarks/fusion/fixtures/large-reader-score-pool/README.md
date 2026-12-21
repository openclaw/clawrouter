# Can larger readers do better by sharing their option scores?

On 1,166 questions from five held-out MMLU subjects, a mixture fitted on five different subjects scored **995/1,166 (85.33%)**. The strongest individual reader on the held-out questions, Qwen1.5-110B-Chat, scored **973 (83.45%)**. The mixture corrected 49 Qwen errors and lost 27 Qwen successes. Four-model plurality scored 984. Every correct pooled answer was also the first choice of at least one reader.

## What the readers saw

The archived evaluations contain four log likelihoods per question, one per answer label. Each family scored the same five-shot prompt and four options. Align the full prompt exactly across models and match the question plus all four option strings to the official gold record after collapsing whitespace. Reject differing prompt text, missing items, conflicting duplicates, multi-token labels, truncation or an argmax that disagrees with the archive's own per-item accuracy. Count duplicates with their original multiplicity and show a unique-question sensitivity. All 1,166 held questions were distinct.

The sources are the classic Open LLM Leaderboard evaluations of [Qwen1.5-110B-Chat](https://huggingface.co/datasets/open-llm-leaderboard-old/details_Qwen__Qwen1.5-110B-Chat), [Mixtral-8x22B-Instruct-v0.1](https://huggingface.co/datasets/open-llm-leaderboard-old/details_mistralai__Mixtral-8x22B-Instruct-v0.1), [DBRX-Instruct](https://huggingface.co/datasets/open-llm-leaderboard-old/details_databricks__dbrx-instruct) and [Falcon-180B-Chat](https://huggingface.co/datasets/open-llm-leaderboard-old/details_tiiuae__falcon-180B-chat). [Official MMLU keys](https://huggingface.co/datasets/cais/mmlu) · [Pinned files and checksums](sources.json) · [Multiple-choice scoring](https://huggingface.co/docs/lighteval/en/metric-list)

## Two experiments

First, normalize each reader's four log likelihoods with a softmax and average the resulting probabilities equally. This scored 768/955 across management, econometrics, public relations, microeconomics and macroeconomics. Mixtral alone scored 773, four-model plurality 764 and reciprocal-rank pooling 758. The equal pool rescued 42 Mixtral mistakes and spoiled 47 correct answers. Two duplicate items had identical predictions within each reader. With each distinct question counted once, the result was 767/953 against Mixtral's 771.

For the second experiment, fit the mixture on those 953 distinct questions. Minimize the mean multiclass Brier score over nonnegative weights summing to one, in increments of one tenth. The resulting weights were frozen before obtaining any of the five transfer subjects. Qwen received 0.3, Mixtral 0.5, DBRX 0.2 and Falcon zero. A two-reader control gave equal weight to the top two development readers, Mixtral and Qwen. Plurality resolves ties using the first reader among the tied leaders in Qwen, Mixtral, DBRX, Falcon order.

| Held subject | Questions | Qwen | Mixtral | Plurality | Equal pool | Top two | Fitted pool |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Astronomy | 152 | 138 | 131 | 139 | 139 | 139 | 140 |
| Prehistory | 324 | 290 | 282 | 293 | 293 | 295 | 293 |
| Logical fallacies | 163 | 142 | 142 | 141 | 140 | 141 | 142 |
| Philosophy | 311 | 251 | 257 | 261 | 266 | 259 | 266 |
| High-school statistics | 216 | 152 | 150 | 150 | 155 | 155 | 154 |
| **Total** | **1,166** | **973** | **962** | **984** | **993** | **989** | **995** |

The fitted pool beat the strongest held singleton by 22 (two-sided exact paired p = 0.0154, unadjusted). Its edge over the four-reader equal pool was two answers, 15 rescues and 13 losses (p = 0.851). The six-answer advantage over the equal top-two mix was also uncertain (21 rescues, 15 losses, p = 0.405). The fitted rule consumes three score vectors per question, the equal pool four and a single reader one. These are archival reads on fixed answer menus. The study did not measure serving cost, latency, fresh generation, or behavior on a different benchmark. [All counts, paired outcomes and unique-question results](results.json)

Recent decoding research studies pooling *before* generation ends. Here the entire alignment problem is four known answer labels; the experiment requires a full score for every label from every participating reader. A text response or a confidence attached only to the winning answer is insufficient. [AdaFuse](https://aclanthology.org/2026.acl-long.1974/) · [UniTE](https://arxiv.org/abs/2410.03777) · [Full-label calibration](https://aclanthology.org/2025.ijcnlp-long.78/)

## Reproduce

From this directory, choose a cache location. Fetching verifies each of the 50 public evaluation and answer-key files and reuses valid local copies (9,881,121 bytes total). Replay uses Python and PyArrow. The fixture compares all 8,484 archived reader vectors without a model endpoint.

```sh
python3 -B fetch.py "$CACHE"
uv run --no-project --with pyarrow==26.0.0 python -B replay.py "$CACHE" --fit-only
uv run --no-project --with pyarrow==26.0.0 python -B replay.py "$CACHE" | diff - results.json
python3 -B -m unittest -q
```

[Unchanged weights on ARC-Challenge](arc-transfer.md) scored 820/1,172 when the readers scored whole answer strings. A length-normalized single reader scored 852.

### Replay selective callback execution

The first two readers have weights 3 and 5. The third reader can add between zero and two units of support to any label. If the partial lead exceeds two, even allocating the entire remaining weight to the runner-up cannot change the winner. The caller includes a floating-point rounding allowance and asks the third reader at the boundary.

The callback replay compares the actual dispatched models and selected label with the full caller for every packet. On the 955 development questions both callers scored 774; the selective caller used 2,030 reader vectors against 2,865. On the 1,166 held questions both scored 995; DBRX was called 151 times and skipped 1,015 times. The selective caller used 2,483 vectors against 3,498. These measurements count archived reader invocations, without assuming equivalent prices or latency per reader. [Per-reader counts](early-reads.json)

```sh
uv run --no-project --with pyarrow==26.0.0 python -B verify_label_helper.py "$CACHE" --early | diff - early-reads.json
```

[Two live large readers at equal call count](local-labels.md) scored 77/96, tied with repeating Qwen on the opposite order.

[A confidence-triggered 405B handoff](dense-transfer.md) sent 25 of those 96 items to a historical peer. It scored 77 with 405B versus 71 with the same-gate 70B. Direct Claude scored 79.
