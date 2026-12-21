# When should a search ask a model about spelling?

A Qwen query rewrite recovered nine film credits by correcting one surname in an earlier panel. The [local source search command](source-list-transfer.md#find-passages-in-a-larger-collection) can reproduce that result by finding a unique nearby spelling in the corpus. This study tests how frequently that rule helps or changes a valid name. It also tests conditional Qwen3-Coder-Next and Llama 3.3 rewrites where local search cannot choose a unique spelling.

## Original questions and controlled deletions

Use both pinned QAMPARI releases and the same split-specific passage indexes as the [retrieval study](retrieval-coverage.md). Select original single-relation arts/sports questions with 1–10 distinct annotated answer IDs, each with at least one indexed proof containing a recognized alias. Exclude normalized questions and subject names/aliases/URLs from both previous panels. In fixed hash order retain at most one question per normalized question or overlapping named subject. This leaves 16 natural questions and 94 annotated entities. Search each complete question, a query consisting of its two rarest indexed terms, the corpus-repaired question, and the model-assisted queries. Each method returns up to ten passages. Score a distinct entity if the passages include one of its annotated proofs containing an accepted alias.

For a separate stress test, remove one interior letter from one attested capitalized name component, retaining an indexed neighbour and requiring the altered word to be absent from the index. Select the edit by question-specific hash. Thirteen of the sixteen questions qualify. The original form of each question is its clean reference.

| Query | Original entities / 94 | Original complete / 16 | Deletion entities / 75 | Deletion complete / 13 |
| --- | ---: | ---: | ---: | ---: |
| Full question as supplied | 69 | 7 | 32 | 0 |
| Two rare terms | 63 | 8 | 30 | 2 |
| Corpus repair, with or without optional model fallback | 69 | 7 | 56 | 6 |
| Clean reference on deletion cases | — | — | 56 | 6 |

No natural question triggered a repair. All thirteen synthetic deletions recovered their clean normalized query with zero model calls. The stress result measures resilience to this particular error and selection rule. [QAMPARI results](name-repair-results.json)

## External search questions

Use the original WebQuestionsSP test release distributed by Microsoft. All 222 eligible raw questions are lowercase. Keep the same arts/sports filter and require a single normalized topic-entity label across parses. Search the union of eligible QAMPARI passages, 34,206 distinct texts. The subject annotation is available only to the grader. The metric is the presence of the full normalized topic name in a top-ten passage. It can detect a named-entity retrieval failure; it does not check that the passage answers the question. The corpus contains the full topic name for 93 of the 222 questions. [Microsoft release](https://www.microsoft.com/en-us/download/details.aspx?id=52763) · [WebQuestionsSP paper](https://aclanthology.org/P16-2033/)

| Search | Topics found / 93 attested | New rewrite calls | Rewrite tokens |
| --- | ---: | ---: | ---: |
| Original question | 75 | 0 | 0 |
| Two rare terms | 69 | 0 | 0 |
| Case-sensitive name repair | 75 | 0 | 0 |
| Caseless corpus repair | 75 | 0 | 0 |
| Caseless repair + conditional Qwen | 75 | 35 | 3,597 |
| Caseless repair + conditional Llama | 75 | 35 | 3,574 |

The rare-term baseline gained three topics and lost nine. Neither conditional model changed any additional query. One corpus edit changed the user's intended identity: *Van Halen* became *Van Galen* on a question about the band's first album. The full annotated name was absent from the collection. Both optional rewriters skipped this question because the lexical rule had already accepted a unique spelling. Treat a corpus-backed substitution as a proposal when the index may omit the intended entity. [External retrieval results](web-name-results.json)

A prespecified downstream check ran the same Qwen reader on every natural query whose ordered passages changed under name repair and whose parses agreed on one to ten labeled answers. Only the Van Halen query qualified. All six configurations returned empty mappings. The full, rare-term and altered rankings used three distinct reader requests and 2,068 tokens. The topic-name hit rate concealed the identity error because every ranking missed the absent topic. [Reader results](web-name-answers.json)

## Reproduce

Use Python 3.11+, Node 24+ for the native reader, the cached QAMPARI files specified in the [original experiment](qampari.md), and Microsoft's original WebQSP.zip (SHA-256 `95cb9cd2f6b4e1116ba4bec348f08a7f5ca2a5df4f223ea5af3f9b25a971b0ee`). The experiments verify the pinned inputs. Acquisition uses the model digests in `synthesize.PINS`. Replay reads the sealed journals offline.

```sh
python3 -B name_repair_trial.py acquire dev_data.jsonl test_data.jsonl repairs.jsonl
python3 -B web_name_repair.py acquire dev_data.jsonl test_data.jsonl WebQSP.zip rewrites.jsonl
python3 -B web_name_answers.py acquire dev_data.jsonl test_data.jsonl WebQSP.zip rewrites.jsonl readers.jsonl --rewrite-sha256 REWRITE_DIGEST
```

Replace `acquire` with `replay` for an offline run; use `--expect-sha256` to pin the journal being replayed.
