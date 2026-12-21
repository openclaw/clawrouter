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
