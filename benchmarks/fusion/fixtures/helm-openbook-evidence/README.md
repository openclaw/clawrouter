# Can a passage identify the right Fusion answer?

Four large workers answered the same open-ended questions with the same passage and prompt. On 215 held-out NaturalQuestions items, keeping a source-supported incumbent and consulting peers otherwise improved normalized exact match from 142 to 146. All four changes illustrate the limits of that score. On a second dataset the same rule fell five answers short of the best single worker.

| Policy | NaturalQuestions exact / 215 | Official token F1 | NarrativeQA exact / 157 | Official token F1 |
| --- | ---: | ---: | ---: | ---: |
| GPT-4o (development incumbent) | 142 | .79744 | 84 | .79382 |
| DeepSeek-V3 | 144 | .79694 | 90 | .80514 |
| Llama 3.1 405B | 136 | .78836 | 76 | .74477 |
| Claude 3.5 Sonnet | 112 | .67790 | 86 | .78268 |
| Plurality, development rank breaks ties | 142 | .79197 | 89 | .81302 |
| Keep a source-supported incumbent | 146 | .80904 | 85 | .79131 |
| Any worker has an exact answer (oracle) | 156 | — | 103 | — |

## What the four NaturalQuestions rescues bought

- An answer named all seven churches identified by the passage. The benchmark accepted each church separately. The selector kept just one.
- The incumbent named Vancouver and its province. The selected answer retained the city and matched the reference.
- The incumbent identified Coconut Cove, Florida. Both the town and state appear in the passage. The selected answer only named the state.
- The incumbent used a digit for the season number. The selected answer spelled it out.

The four changes earned exact matches. They establish no new factual correction. The selector changed six answers in total, with four exact-match rescues and zero harms against the development incumbent. Its paired passage-bootstrap 95% interval for the exact-match difference was +0.46 to +3.77 percentage points against that incumbent and −2.80 to +4.67 against DeepSeek-V3. All four workers missed the exact reference on 59 questions, including 13 where their normalized answers agreed.

The frozen selector had five rescues and four harms against GPT-4o on NarrativeQA. The paired 95% interval was -3.18 to +4.46 percentage points. Its token F1 decreased. Some correct answers naturally paraphrase narrative prose. A gateway should require evidence about answering the actual question before using source-word overlap as a default replacement rule.

## Protocol

The public archive contains 1,000 NaturalQuestions and 470 NarrativeQA inputs per worker. Join on the full input and verify identical realized prompt hashes and reference sets across all four workers. Each model produced one archived answer per item. This is a replay of historical model versions. DeepSeek-V3 has 671B total parameters and activates 37B per token. [Stanford HELM Lite](https://crfm.stanford.edu/helm/lite/latest/) · [DeepSeek model card](https://huggingface.co/deepseek-ai/DeepSeek-V3)

For NaturalQuestions, the benchmark input already contains an annotated long-answer passage. The frozen topic expression selects questions about sport, entertainment, books and geography. A separate input-only exclusion expression is shared with NarrativeQA. Of 339 eligible NaturalQuestions items, 124 fell in development and 215 in test. A SHA-256 partition keeps identical passages together. The replay verifies no repeated question crosses the split. The development exact counts were 94 for GPT-4o, 92 for DeepSeek-V3, 88 for Llama and 81 for Claude. Keep that ranking on both test sets. All eligible NarrativeQA items form a separate transfer test. [Natural Questions](https://aclanthology.org/Q19-1026/) · [NarrativeQA](https://aclanthology.org/Q18-1023/)

The selector lowercases, removes ASCII punctuation and English articles, and collapses whitespace. It keeps the incumbent if its nonempty answer is a contiguous token sequence in the normalized passage. Otherwise it chooses the most frequent supported normalized peer answer, breaks ties by development rank, and keeps the incumbent if none qualify. Reference answers are available only to the scorer and development ranking. Official F1 is read from HELM for the selected candidate.

Early acceptance would use 371 worker calls against 860 for a dense panel on NaturalQuestions, and 298 against 628 on NarrativeQA. These counts simulate a sequential incumbent followed by all three peers when needed. They do not measure hosted latency or billing. Each archive has one draw per worker, so it cannot determine whether different providers beat repeated calls to the strongest provider at equal cost.

## Reproduce the archive replay

From this directory, run the tests and supply a cache directory of your choice. The first replay downloads the pinned objects missing from that cache. The final invocation verifies the same data offline. The source manifest covers both archive outputs and the native requests, with generation, size and SHA-256 digests. No credentials or model calls are required.

```sh
python3 -m unittest test_replay
python3 replay.py ./helm-cache --fetch
python3 replay.py ./helm-cache
```
