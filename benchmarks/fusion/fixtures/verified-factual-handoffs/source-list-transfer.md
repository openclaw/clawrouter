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

## Independent test results

| Method | Exact complete lists / 13 | Keyed source–name pairs / 89 | Wrong proposals | Fallbacks | Calls | Tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct Qwen | 9 | 72 | 0 | — | 13 | 9,780 |
| Direct Llama | 8 | 65 | 6 | — | 13 | 9,522 |
| Qwen private revision | 8 | 71 | 1 | — | 26 | 21,631 |
| Qwen readers and writer | 9 | 71 | 4 | — | 39 | 23,453 |
| Llama readers and writer | 7 | 75 | 4 | — | 39 | 22,985 |
| Mixed readers, Qwen writer | 10 | 73 | 4 | — | 39 | 23,394 |
| Qwen join | 9 | 75 | 0 | 1 | 27 | 12,280 |
| Llama join | 7 | 75 | 4 | 0 | 26 | 10,839 |
| Mixed join | 9 | 74 | 0 | 1 | 27 | 12,160 |

The prespecified Qwen join completed exactly the same nine lists as direct Qwen. It added three keyed pairs across two questions, lost none and used 25.6% more tokens. Excluding both Rosa Filmes questions leaves the join and direct at eight complete lists each, with 66 and 63 keyed pairs respectively out of 71. The two families together produced the most complete lists with the writer, at four wrong proposals overall. Its one extra completed list concerned Eric Schaeffer. The cited excerpt mentions his work as a screenwriter and names a particular film, without explicitly crediting him with that screenplay.

### Do the three additional citations support what was asked?

No added passage explicitly establishes the requested relation. For the Vince Gilligan executive-producer question, the extra passage credits him as a co-creator of *The Lone Gunmen*. For the Duran Duran question asking about songs the band produced, the two passages describe *Arena* and *Strange Behaviour* as albums by the band. The official alias and passage match is reproducible, but inferring these three specific relations from those citations is unjustified. On development, three of the six extra passages explicitly credited the requested work (two directing credits and a Maurice Sendak illustration credit). The other three used a general film-by attribution.

The difference also matters on the Rosa Filmes series question. Its official proofs include passages describing films. Both the Qwen and mixed joins rejected a reader mapping and returned the complete direct response with no credited pairs on that question. Before fallback the mixed shards had five credited pairs and one wrong proposal there. Retaining them would increase the score on this question without establishing that the productions were series. Keep the solver opt-in for local use. This panel does not establish an improvement in grounded factual accuracy or general gateway quality.

All 130 unique requests used 90,034 local tokens with zero length stops. The full result replayed byte-for-byte at journal SHA-256 `41cd5d37206cf066361182434cbddc13217bcb69fd90d8a710eba002c4b4f7e7`. The single-question solver independently reproduced the answer scores, fallback decisions and usage for all 39 test route–question combinations and all 36 development combinations. Local request durations in the result include model loading. [Complete per-question results](qampari-test-results.json)

### Real product question

An additional input asked which of four manufacturer excerpts explicitly describes recording onto SD or microSD. The two-reader command returned *RØDECaster Pro II* and *Tascam Model 12* under their correct source IDs and omitted the two passages discussing other features. It used two calls, 980 tokens, no fallback and zero paid inference. The sealed journal replayed identically. This is one functional check of the normal command. A subsequent direct Qwen control returned exactly the same two source–name pairs using one call and 861 tokens. [RØDECaster Pro II](https://rode.com/en-au/products/rodecaster-pro-ii) · [Tascam Model 12](https://www.tascam.eu/en/model12)

## Find passages in a larger collection

Supply the same question and source-ID mapping as the solver. The search command ranks up to ten distinct passage texts with BM25 and writes their original source IDs. For identical passage texts it keeps the first supplied ID. It preserves the exact question for the subsequent reader. The output includes the retrieval query, model usage and optional journal digest. When search finds zero matching passages, the empty source map is the result.

```sh
python3 -B find_list_sources.py collection.json > selected.json
python3 -B solve_source_list.py acquire selected.json answers.jsonl
```

By default search preserves indexed names and tries to repair a missing capitalized name component when exactly one spelling within one edit occurs beside the same name component in a passage. It accepts an insertion, deletion, substitution or adjacent transposition. Pass `--caseless` for lowercase search queries. Lowercase matching requires an indexed neighbouring term present in at most 1% of the distinct passages. This lexical path runs locally without a model. A spelling seen elsewhere in the collection is preserved even when it belongs to another person.

To request one optional query rewrite when a missing token has corpus neighbours but no unique one-edit repair, pass `--rewriter qwen --journal rewrite.jsonl` or select `llama`. A proposed token must appear next to the same anchor in the same direction both in the rewrite and in the corpus. Other words in the rewrite do not replace the original question. Each model-assisted input needs its own journal. Add `--replay` to reuse sealed responses offline. A question resolved entirely by the lexical rule creates no journal. An existing unrelated journal raises an error. The requested model can still propose a different real person with a similar context; inspect the returned search query when identity matters.

On the previously studied Adoor Gopalakrishnan question, the command corrected the missing letter and retrieved exactly the ten passages that had produced nine verified writing credits. Passing a Llama rewriter on that input made zero model calls. This reproduces the discovery example.

### Confirm a proposed correction

A collection can contain a near match while omitting the person the user actually named. For example, one search collection contained *Van Galen* and omitted *Van Halen*. To give an independent local model a chance to veto a lexical edit, use `--confirm-repairs` with a specific rewriter and journal.

```sh
python3 -B find_list_sources.py collection.json --caseless --rewriter qwen --confirm-repairs --journal confirmation.jsonl > selected.json
```

The model receives the original question. A unique corpus spelling must also appear in the rewrite beside the matching anchor. If the model preserves the original name, suggests something else, returns malformed content or omits the relevant context, search retains the user's token. Any unresolved tokens still use the existing corpus-checked fallback. A transport error stops the command and leaves its pending receipt for reconciliation. A question with no candidate requires zero model calls. Each question uses at most one rewrite for all of its tokens. Agreement can still identify the wrong person.
