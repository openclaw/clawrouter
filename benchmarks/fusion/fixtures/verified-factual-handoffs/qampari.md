# Can a second family recover more of a sourced list?

The caller needs a complete list of entities and a supporting source for each. The QAMPARI release supplies original questions, accepted names, aliases and proof passages. The benchmark gives each policy the same set of passages. One set of policies splits the reading across two calls. The comparison with two readers from the same family separates the value of splitting the work from the value of changing models. [QAMPARI paper](https://arxiv.org/abs/2205.12665) · [Pinned development file](https://huggingface.co/datasets/momo4382/QAMPARI/blob/4e1a843fadc8f322a40c956cb50331f3cfaba2f5/dev_data.jsonl)

Use all eligible arts, entertainment and sports questions in the pinned 1,000-question development release, up to 24 in salted hash order. Require 4–10 official answers to a single-relation question. Each answer must have its own 30–1,300-character passage containing an annotated alias and none of the other answers' aliases. An independent pre-inference review found five questions where a passage could legitimately support two different names. Applying the single-answer-per-passage condition left 12 questions, 76 facts and 24 distractor placements. Distractors are passages from other topical questions with different named subjects and no alias of any target or the target subject in their text. After these exclusions, choose the two with the most distinct question words, breaking ties by hash. Hide answer keys, source URLs, the gold passage assignment and distractor labels.

Self-MoA found that retaining a strong model across repeated proposals could outperform mixing models. Chain of Agents studied sequential readers of long, partitioned texts. Here the readers are independent and the passages fit easily in a single context. A direct answer can therefore test whether splitting this particular job is worth any extra calls. [Self-MoA](https://arxiv.org/abs/2502.00674) · [Chain of Agents](https://arxiv.org/abs/2406.02818)

## Comparisons

- **Direct** asks Qwen3-Coder-Next or Llama 3.3 for the complete source-indexed list, with 320 output tokens available.
- **Private revision** returns Qwen's direct answer to the same Qwen writer with all the original sources. Both calls allow 320 output tokens.
- **Two readers and a writer** gives alternating passages to independent readers (160 output tokens each). The writer sees both notes and all original passages (320 output tokens). Use Qwen throughout, Llama throughout, or one reader of each family followed by Qwen. Alternate the mixed readers' assignments across questions. Matched output allowances can still produce different actual token consumption and latency.
- **Reader union** joins the two disjoint source maps without rewriting, charging just the two readers. A wrong-source claim or malformed shard remains an error. This comparison is specific to a structured request where the source identifiers already partition the answer.

The benchmark calls the same TypeScript writer request constructor as the shipping Worker. It retains provider-specific evidence placement and passes the actual reader labels and responses into the writer. The benchmark supplies the reader tasks, source partitions and an explicit JSON-object contract. It executes the constructed message list via the local Ollama chat API at temperature zero. The full gateway, search, upstream limits and production latency require separate testing.

The primary outcome is a complete question with every keyed fact assigned to the correct source and zero extra or wrong answers. Normalize case, Unicode and punctuation, require an annotated alias in the output, and check it against the cited passage. Any malformed or duplicate-key mapping counts as one error with zero credited answers for that response. Secondary outcomes include correctly cited facts, wrong proposals, micro-averaged precision, recall and F1. Report all denominators and measured input plus output tokens. Request durations include local model loading and are summed per route; these serial measurements include load and cache effects of the acquisition order on this machine.

## Reproduce

Use Node 24+ and Python 3.11+. Download the exact development file linked above. The replay checks its SHA-256. For fresh acquisition, make the two digests specified in `synthesize.PINS` available to the loopback Ollama server.

```sh
python3 -B qampari.py acquire dev_data.jsonl run.jsonl
python3 -B qampari.py replay dev_data.jsonl run.jsonl --expect-sha256 DIGEST
python3 -B -m unittest discover
```

A journal records the request hash before sending each call and its returned model, answer, usage and elapsed time afterward. An unfinished request requires reconciliation. A sealed replay generates the native requests and looks them up offline. Keep the original outputs and journal local.


A separate comparison registered during acquisition uses only the sealed receipts. Keep the direct Qwen answer and fill a missing or null source slot only when another full-context answer suggests a nonempty, contiguous name in that passage. Compare independent Llama suggestions with Qwen's own private revision. Both policies charge two calls with the same output allowance. The gold keys never enter the policy. The replay also computes the maximum coverage obtainable from the two direct responses if an evaluator could keep exactly their correct fields. It distinguishes complementary facts from cases where simply dropping an extra wrong field would suffice. Add `--gap-fill` to the offline replay command for this comparison.

## Development outcome

| Route | Complete / 12 | Correctly cited / 76 | Wrong proposals | Calls | Total tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen direct | 8 | 64 | 1 | 12 | 8,186 |
| Llama direct | 7 | 57 | 2 | 12 | 7,887 |
| Qwen private revision | 8 | 64 | 1 | 24 | 18,277 |
| All-Qwen readers and writer | 7 | 56 | 8 | 36 | 19,821 |
| All-Llama readers and writer | 7 | 57 | 6 | 36 | 19,251 |
| Mixed readers, Qwen writer | 8 | 63 | 0 | 36 | 19,713 |
| Two Qwen reads, scored as disjoint maps | 9 | 70 | 2 | 24 | 9,345 |
| Two Llama reads, scored as disjoint maps | 8 | 64 | 7 | 24 | 9,076 |
| Mixed reads, scored as disjoint maps | 9 | 67 | 4 | 24 | 9,229 |

The mixed writer completed exactly the same eight questions as direct Qwen. Against the all-Qwen writer it gained one complete list with no losses. On that question both Qwen readers had every correct title. The all-Qwen writer put all eight titles in the JSON keys and their source identifiers in the values, reversing the requested contract. The mixed condition preserved the requested direction. On a different question the mixed writer omitted one title the all-Qwen writer retained. The difference in completed lists cannot establish an advantage in factual knowledge.

Scoring the two Qwen reads without a writer gained six facts compared with direct Qwen. Five came from one question; the other gain completed a previously incomplete list. The route produced one more wrong proposal overall. The shard totals retain any invalid fields or malformed shard as errors. A serving implementation still needs to return one valid object or fall back. This result motivates a separate test of that decision.

In the two-call gap-fill comparison, both providers of additional names reproduced direct Qwen's 64 facts and one error. Seven facts appeared only in the direct Qwen response, none only in direct Llama, and both missed twelve. Even choosing correct fields with hindsight could complete only the original eight lists from those full-context responses.

All 120 unique local requests completed with 75,720 tokens, no length stops and zero new paid inference. The journal SHA-256 is `39c0569642799e16ca90e3a6262a43abba6bd4c3474e88cdedc78e13d9952357`. The sealed replay reproduced the original primary output byte for byte. [Primary metrics and paired outcomes](qampari-results.json) · [Two-call gap-fill and coverage](qampari-gap-results.json)

[Independent test and runnable solver](source-list-transfer.md) applies the development choice to new subjects and new passages.
