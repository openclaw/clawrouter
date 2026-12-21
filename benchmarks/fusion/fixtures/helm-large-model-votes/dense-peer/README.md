# Which answer should a larger model see?

When two workers disagree, a third model can solve the question independently, reconsider its own answer after seeing their proposals, or rank the options privately. These are different calls. The two commands here let an operator try the last two policies against a local Ollama server. Both accept a four-option question and two different proposed letters.

```sh
printf '%s\n' '{"question":"Which is a primary color of light?","options":["red","yellow","brown","black"],"suggestions":["B","A"]}' |
  python3 rank.py --model llama3.3:70b-instruct-q4_K_M

printf '%s\n' '{"question":"Which is a primary color of light?","options":["red","yellow","brown","black"],"suggestions":["B","A"]}' |
  python3 adjudicate.py --model llama3.3:70b-instruct-q4_K_M --private-control
```

To use only the independent two-turn workflow, pass `adjudicate.py --private-review` with a question and four options. It sends the same two requests as the private experimental arm and returns the revised answer.

The first command sends the question and all four options once. The judge supplies a complete ranking before learning either proposal. The caller chooses the higher-ranked proposed letter and uses the first proposal if the ballot is incomplete. For a one-call comparison that shows both proposals to the judge, use `adjudicate.py --choose-between`. Its output schema admits only those two letters, with the first proposal as fallback on an incomplete answer. The second command obtains a private solution and shows its author both proposed letters in original option order on a separate turn. The optional control reviews the identical first response privately. An incomplete revision keeps the first answer; an incomplete first answer abstains. Output includes answers, termination and native token counts. Each caller uses an already installed model at the loopback Ollama endpoint.

The [matched 8B, 70B and 405B comparison](archive.md) gives the source data, native request checks and complete first-stage denominators.

[Confirm a challenger across option orders](confirm-challenger.md) documents the optional incumbent-first decision and its independent population test.

## Local comparison

The live judge is Llama **3.3** 70B Instruct Q4_K_M, a different version from the archived 3.1 models. Ollama 0.40.18 verified manifest `a6eb4748fd2990ad2952b2335a95a7f952d1a06119a0aa6a2df6cd052a93a3fa` and reported 70,553,706,560 dense parameters. All calls used a 4,096-token context window, 128-token output limit, temperature 0 and seed 431. The first split uses public relations, psychology, macroeconomics and microeconomics. Confirmation uses management, econometrics, government and politics, and professional accounting. Before any live inference we selected up to 12 GPT/Claude disagreements per subject by sorting SHA-256 of `dense-peer-v1/` plus the HELM question-and-options digest. This yields 45 initial questions and 35 confirmation questions. The local model sees the question and options without grading fields, worker identities or the archived 405B answer. The archived workers used the original HELM few-shot, single-letter prompt. Local calls use a zero-shot JSON response containing a fact and an answer or ranking, so absolute differences also include a prompt-format change.

The review comparison forks two reviews from the exact first assistant turn. Both have the same 128-token limit, deterministic decoding settings, fact/answer schema and four available answers. Only the peer-informed review receives the two suggested letters. After the 45 initial answers were sealed and private review outscored peer review, we applied these exact prompts to the 35 frozen confirmation questions. No live confirmation grade was inspected before that decision. Both sets also use one independent ranked ballot. From the identical ballot we can compare keeping the top choice, falling back to a fixed worker if the top choice is outside the pair, and selecting the highest-ranked proposed answer. The ballot was introduced after the archive analysis and before live inference. It is a secondary hypothesis. Correctness is measured on every selected question, including shared errors and incomplete outputs. On all 35 confirmation questions we also reversed the displayed option order, mapped each rank back to the original option and repeated the same selection. A check of the option text found no choice whose meaning depended on its displayed position in this set. Each ordering costs one ballot. The confirmation set also receives the single-call, candidate-visible selection control under the same token and model settings. Statements about order sensitivity use this paired comparison. Different prompts or training from this public benchmark could change these results.

## Results

On the 45 initial disagreements, independent first answers scored **20/45**. Private review scored **27/45**, with 12 rescues and five harms against the same first answers. Peer-informed review scored **22/45**. Supplying the two peer suggestions rescued three private answers and spoiled eight (paired two-sided p = 0.227). GPT-4o alone scored 20 and Claude alone 22 on this selected set. The private ballot restricted to the proposed letters scored 18. One initial generation hit the token cap and skipped both reviews; it counts as a miss in all three arms. The other 44 review pairs started from byte-identical first assistant responses.

On the 35 confirmation disagreements, the first answer scored **18/35**, private review **20/35**, and peer-informed review **17/35**. Private revision rescued five first answers and spoiled three; showing peer suggestions rescued three private answers and spoiled six. One incomplete response in each second-turn arm kept its first answer. The direction of the private-review gain over the first answer repeated, but the two additional correct answers only tied fixed Claude and the question-level comparison was inconclusive (p = 0.727).

A single judge call explicitly restricted to the two proposals scored **23/35**. The private ranking filtered to the same pair scored **20/35**; the restricted call rescued four and harmed one relative to the ranking. Fixed GPT-4o scored 10 and fixed Claude 20. Reversing the displayed options changed the top-ranked answer on 16 questions and the selected proposal on 13. All 35 ballot pairs completed. The mapped reversed selection scored 22/35 (seven rescues, five harms); the two orderings agreed on 22 items and were correct on 15 of those. One capped pair-only response used the first proposal. Compared with fixed Claude, this one-call policy rescued seven decisions and spoiled four (p = 0.549). Treat the candidate-order sensitivity and small disagreement sample as part of the measured behavior.

| Local judge strategy on confirmation | Correct / 35 | Judge calls | Native input + generated tokens |
| --- | ---: | ---: | ---: |
| First answer | 18 | 35 | 6,238 |
| First answer and private review | 20 | 70 | 15,764 |
| First answer and peer-informed review | 17 | 70 | 16,125 |
| Private ranking, restricted to the proposed pair | 20 | 35 | 7,094 |
| Explicitly choose between the two proposals | 23 | 35 | 6,801 |

The first answer is reused across review branches. These are incremental local judge counts; a system acquiring both upstream proposals would also pay for those workers. All 392 distinct native requests, including four separate smoke calls, were checked against their actual request bodies, model and response records. Native totals were 63,578 input and 19,048 generated tokens. Four capped responses were retained under the published fallback rules. The committed score projection contains no raw completions.

## Reproduce

Run these commands from this directory with Python 3.10 or later. The first command scores the committed question-level projections offline. To check each grade and selected item against the original source, download the 160 generation-pinned Stanford objects (roughly 5 MB compressed) and pass their directory to the same command. Existing files must match their pinned checksums. No model server is required for replay.

```sh
python3 replay.py
python3 panel.py /path/to/helm-cache --download
python3 replay.py /path/to/helm-cache
python3 -m unittest discover -p 'test_*.py'
```

To try the same inputs on another local model, run `python3 panel.py /path/to/helm-cache --emit-inputs first` (or `confirmation`). Each JSONL line is an input to either CLI above. Use `rank.py --reverse-options` for the mapped order control.

The network-free unit tests exercise the caller and its controls. `panel.py` checks the source manifest, source trials, complete native prompt/settings parity and official grades, then reconstructs the cohorts. `replay.py` recomputes per-subject scores, paired rescues, harms and exact two-sided sign tests on discordant pairs. The question-level tests are descriptive, with no correction for subject clustering or multiple comparisons.

The private-revision control follows a December study that reproduced debate gains in only one of its equal-call settings. COMED separately reports a GPT-5.5 improvement from 23.13% to 28.13% on 160 HLE items using selective escalation. Its verifier and extra inference go beyond the candidate-only signal in this comparison. [Matched private revision](https://arxiv.org/abs/2612.04570) · [COMED frontier evaluation](https://arxiv.org/html/2609.26913v1)

A prior same-ballot comparison found that counting lower ranks helped GPT-4 on MMLU-Pro but hurt it on MMLU. A separate study found an advantage for order permutations over the same number of fixed-order judgments with GPT-5.4 and Claude Sonnet 4.6. These motivate scoring alternative rules on identical ballots and measuring option order independently. [Same-ballot voting](https://aclanthology.org/2024.emnlp-main.158/) · [Matched order comparison](https://arxiv.org/abs/2603.20562v3)
