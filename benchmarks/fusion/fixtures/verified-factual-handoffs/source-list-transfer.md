# Run a source-indexed answer join

This local runner answers list questions where each supplied passage can support one named entity. Give it a numbered set of passages. It asks one reader to handle the odd positions and another to handle the even positions. Each reader returns a mapping from source ID to answer. When both mappings pass validation, the runner returns their combined JSON text immediately.

A mapping can omit irrelevant sources or use null. Every non-null name must occur in its assigned source after Unicode, case and punctuation normalization. A duplicate key, foreign source, overlapping assignment, non-string answer or missing text match discards the whole proposed join. The runner then returns a single direct model response over the full original packet and charges that call. A copied name can still be wrong for the question. A reader can also omit a correct name from a valid mapping. Fallback returns the direct reader’s text, which can itself contain errors. One supplied source goes straight to the direct reader. The normal runner receives only the supplied question and passages.

Save input in this format:

```json
{
  "question": "Which venues explicitly offer evening performances?",
  "sources": {
    "S1": "North Hall presents an evening performance every Friday.",
    "S2": "West Hall opens its archive by appointment on weekday mornings."
  }
}
```

From this fixture directory, use Node 24+, Python 3.11+ and the existing local Ollama service. Installations should match the model digests in `synthesize.PINS`. Only the selected models are required. By default both partitions use Qwen3-Coder-Next. Pass `--readers qwen llama` for separate families. A mixed pair uses Qwen for full-context fallback. An all-Llama pair uses Llama.

```sh
python3 -B solve_source_list.py acquire input.json run.jsonl
python3 -B solve_source_list.py replay input.json run.jsonl
```

The result contains the route, answer text, call and token counts, elapsed time and the journal checksum. Each question and reader configuration needs its own journal. Sealed replay makes zero model calls. The reader has an 8,192-token context window and the qualified inputs are short packets. The runner operates locally and has no public gateway endpoint.

## Independent transfer

Development favored two Qwen reads without a final writer on 12 questions. Freeze that policy before using the original test release. Use the same 4–10-answer eligibility, lexical copy check, two distractors, source ordering, 160-token cap per partition and 320-token cap for a whole answer. Exclude all development target question IDs, normalized questions, target subject URLs and aliases, and all normalized passages displayed on development. Two test questions share the subject Rosa Filmes; retain both and examine whether their results drive any observed gain. [Development comparison](qampari.md) · [Pinned test source](https://huggingface.co/datasets/momo4382/QAMPARI/blob/4e1a843fadc8f322a40c956cb50331f3cfaba2f5/test_data.jsonl)

Compare each executable join with the original direct, private revision and native writer controls on all 13 test questions. Score the actual combined or fallback answer. Every fallback includes the cost of both initial shards and the direct response. The full comparison acquires counterfactual answers that the two-reader runner skips.

```sh
python3 -B qampari.py acquire test_data.jsonl test-run.jsonl --exclude-dev dev_data.jsonl --joins
python3 -B qampari.py replay test_data.jsonl test-run.jsonl --exclude-dev dev_data.jsonl --joins --expect-sha256 DIGEST
```
