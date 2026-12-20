# Should a second filing question go to another model?

On 150 FinanceBench questions, sending an apparent GPT-4 Turbo non-answer to Claude 2 recovered ten correct answers. Asking GPT again with the document and question in the other order recovered 21 for the same 39 second requests. Starting with the stronger GPT prompt used 39 fewer requests and answered more questions correctly than either fallback. The ordered prompt and the cross-provider option should both be baselines for filing QA.

Pranab Islam and colleagues released four matched long-context runs, each with one human grade per question. The paper varies the position of the question relative to the filing. It identifies context first as the stronger long-context arrangement. The released files with the stronger scores carry the suffix `_reverse`. The replay uses those exact filenames. A reordered request is a different prompt, not an independent repeat of the original. [Paper, Figure 2 and Table 2](https://arxiv.org/html/2311.11944) · [Publisher's annotated predictions](https://github.com/patronus-ai/financebench/tree/cc39aeb4afdf33909ee1412188bf89035950c2eb/results)

## Matched results

The frozen primary comparison starts from `inContext`. A fixed expression inspects the first 500 characters for an explicit inability to answer from the filing. Only a triggered request consults the alternate. If both trigger, the application delivers the original. All 150 questions had all four human grades. The selector sees response text alone. Correct means the publisher assigned *Correct Answer*. Every consulted alternate counts as a second call, including one that also abstains.

| Initial model and delivery policy | Correct / 150 | Extra calls | Switched | Rescues / harms vs initial |
| --- | ---: | ---: | ---: | ---: |
| GPT direct | 37 | 0 | 0 | — |
| GPT then Claude | 47 | 39 | 37 | 10 / 0 |
| GPT then reordered GPT | 58 | 39 | 36 | 21 / 0 |
| Claude direct | 56 | 0 | 0 | — |
| Claude then GPT | 55 | 5 | 3 | 0 / 1 |
| Claude then reordered Claude | 58 | 5 | 3 | 2 / 0 |
| Reordered GPT direct | 118 | 0 | 0 | — |
| Reordered Claude direct | 114 | 0 | 0 | — |

On the same GPT-triggered questions the reordered fallback alone was right 13 times and the cross-provider fallback alone was right twice (two-sided exact paired sign test, p = 0.0074). This exploratory test treats questions as independent. Several discordant questions share an issuer, and the test does not adjust for that clustering. Mixing Claude into the weaker GPT prompt would look attractive if we omitted the same-model comparison.

After inspecting the primary results we also ran the identical policies starting from the stronger order for both models. GPT then Claude reached **119/150**, one rescue, zero harms, three extra calls. Claude then GPT reached **117/150**, three rescues, zero harms, nine extra calls. Trying the other prompt order on the same model instead gave 118 and 113 respectively. One extra solved question over the strongest direct worker is insufficient to establish a general gain (p = 1). These are archived 2023 models, public human labels and estimated call counts. The archives do not give per-call tokens, latency or price. A phrase such as “does not disclose” can be the correct answer, and unflagged wrong numbers receive no second opinion.

## Reproduce

Use Python 3 and the four JSONL files from the pinned publisher revision in one directory. The replay checks each file's SHA-256, joins unique question IDs, checks the question text and rejects unknown grades. `--choices-only` runs the selector without reading human grades in its selection path. SHA-256 of this panel's serialized choices before grading was `7ba210686c5c774b482da3b0e33cf29cf434783bdbc3f9d9110c2ac4673fc1f3`.

```sh
python3 replay.py /path/to/financebench/results
python3 replay.py /path/to/financebench/results --reverse-primary
python3 -m unittest -v
```
