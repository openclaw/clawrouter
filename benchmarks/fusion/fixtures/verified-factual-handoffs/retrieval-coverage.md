# Can the readers find the evidence?

The [source-list solver](source-list-transfer.md) was tested with passages selected to cover every requested entity. This experiment gives the retriever a question and a collection. A fixed ten retrieved passages must cover as much of the complete list as possible. It compares two large-model query writers with the original question and a free lexical alternative.

Index all distinct 30–1,300-character proof texts in each pinned QAMPARI release separately. Search the complete split index, including passages from unrelated questions. Tokenize with the source-list normalizer. Score unique query terms with BM25 using positive log IDF, k1 of 1.2 and b of 0.75. Break score ties by the SHA-256 of the passage text. The index and ranking logic see only text. Each model sees only the original question and gets 96 output tokens to supply one compact article-search query. Invalid rewrites reuse the original ranking and still incur the model call.

Search the original question, the Qwen3-Coder-Next rewrite, the Llama 3.3 rewrite and the two least frequent indexed question terms. Also combine the original ranking with each alternative and with both model rewrites using reciprocal rank fusion. Each input ranking contributes up to 100 positive-score matches with weight 1/(60 + rank). Every method returns at most ten distinct passages. Thus search count and model cost differ across methods while the final context budget in passages is fixed.

For each entity, credit any retrieved original proof annotated for that entity containing an accepted name. Count each entity once. Separately count how often the specific proof selected in the curated reader benchmark was retrieved. An unannotated passage may provide genuine support. These metrics measure access to known evidence. They do not grade an answer or establish that the cited text entails a claim.

The initial original-query scan inspected the 13-question test panel. The primary retrieval comparison was frozen before measuring retrieval on the 12 development questions. Their earlier reader outcomes with selected evidence were known. Compare original + Qwen against original first, then the individual rewrite and the no-model alternative. Report test results as exploratory for retrieval. Two test questions about Rosa Filmes share a subject. Before any model calls, a review found that padding short rankings with zero-score passages gave unrelated passages rank credit. The reviewer compared the development and test lexical controls to establish the effect. We removed that padding before running the model comparisons. The model rewrites on both panels use identical prompts and pinned model versions.

A December study combines a query and paraphrase in a weighted dense retriever. XViewRank tests what to do when independent BM25 views agree or drift. Their learned or dense methods motivate checking the individual rankings alongside the fixed fusion. The simple lexical baseline here can be run with Python's standard library. [Ask Twice, Search Once](https://arxiv.org/abs/2612.09303) · [XViewRank](https://arxiv.org/abs/2610.20122)

## Reproduce

Use the pinned QAMPARI development and test JSONL files linked in the [reader development](qampari.md) and [transfer experiment](source-list-transfer.md). Python 3.11+ verifies both file digests. Live acquisition requires the same two local Ollama digests as the reader experiment. Replay checks the private journal and requires no model server.

```sh
python3 -B retrieval_coverage.py acquire dev_data.jsonl test_data.jsonl rewrites.jsonl
python3 -B retrieval_coverage.py replay dev_data.jsonl test_data.jsonl rewrites.jsonl --expect-sha256 DIGEST
```

## Source coverage at ten passages

| Search | Development entities / 76 | Fully covered / 12 | Test entities / 89 | Fully covered / 13 | Rewrite calls per question |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original question | 75 | 11 | 73 | 9 | 0 |
| Two rare terms | 73 | 9 | 81 | 10 | 0 |
| Qwen rewrite | 75 | 11 | 86 | 11 | 1 |
| Llama rewrite | 72 | 11 | 82 | 10 | 1 |
| Original + two rare terms | 76 | 12 | 80 | 10 | 0 |
| Original + Qwen | 76 | 12 | 81 | 10 | 1 |
| Original + Llama | 76 | 12 | 81 | 10 | 1 |
| Original + Qwen + Llama | 76 | 12 | 81 | 10 | 2 |

On the primary panel, original + Qwen recovered one entity over either of its component rankings. A rare-term search combined with the original recovered the same entity with zero model calls. On the exploratory test panel, original + Qwen added eight entities across two questions and lost none relative to the original. Using the Qwen ranking by itself recovered five more entities than their fusion. Adding Llama to the fused ranking produced identical per-question coverage to original + Qwen on both panels.

The development and test indexes contained 17,416 and 17,737 distinct passages, respectively. All 50 query rewrites parsed; acquiring them used 5,092 local tokens. Replaying the original zero-score-padding implementation with the same receipts affected only the combined rare-term control on development, which lost one covered entity and one complete list. [Sealed retrieval measurements](retrieval-coverage-results.json)

## Answers from the retrieved passages

A separate downstream comparison gives one fixed Qwen reader the question and ten passages in retrieval order. It compares the original search, the two rare terms, the Qwen rewrite and original + Qwen. Each response has the same 320-token allowance and the same native source-list instruction. Only the search strategy varies. This comparison was specified after observing the retrieval measurements, before acquiring any reader output on these packets.

Credit a distinct entity once when the proposed name is an official accepted alias, occurs in the passage, and the cited passage is annotated for that entity. Count other proposals as uncredited, including potentially valid answers outside the annotated evidence. Exact completion requires coverage of every official entity with zero uncredited proposals. Charge every route its reader call and, where applicable, its question rewrite. Preserve a shared receipt only for identical complete model requests. The published per-question answer metrics include passage hashes for auditing the requested relation.

```sh
python3 -B retrieved_answers.py acquire dev_data.jsonl test_data.jsonl rewrites.jsonl readers.jsonl --rewrite-sha256 REWRITE_DIGEST
python3 -B retrieved_answers.py replay dev_data.jsonl test_data.jsonl rewrites.jsonl readers.jsonl --rewrite-sha256 REWRITE_DIGEST --expect-sha256 READER_DIGEST
```

| Search given to the same Qwen reader | Dev entities / 76 | Dev complete / 12 | Dev uncredited | Dev tokens | Test entities / 89 | Test complete / 13 | Test uncredited | Test tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 55 | 7 | 2 | 8,261 | 58 | 6 | 2 | 9,057 |
| Two rare terms | 60 | 8 | 1 | 8,067 | 66 | 7 | 2 | 8,385 |
| Qwen rewrite | 56 | 7 | 2 | 9,327 | 71 | 8 | 2 | 10,014 |
| Original + Qwen | 57 | 8 | 2 | 8,961 | 66 | 7 | 2 | 9,774 |

The no-model rare-term search improved the fixed reader on both panels, with fewer total tokens than the original search. On the exploratory test, the Qwen rewrite added thirteen keyed entities across three questions and lost none. It completed two extra lists at 10.6% more total tokens than the original route. On development it gained two entries and lost one. The newly retrieved *The Animal Family* excerpt explicitly credits Maurice Sendak as illustrator. The other new excerpt calls *Ghost* Halsey's single without specifically crediting her writing. The lost *Fashion Beast* passage discusses the work's origins.

Auditing all thirteen new test citations changes the interpretation. Nine are film passages explicitly crediting Adoor Gopalakrishnan with writing or co-writing. All nine come from one original question. Three concern EPs released by Black Flag under a question asking for songs or albums. One credits Vince Gilligan with co-creation under a question asking about executive production. The latter four are counted in the keyed metric; their relation or format is weaker than the wording asks for. The rare-term control already recovered five of the nine film credits and all three EPs. The two Rosa Filmes questions contributed zero to the difference between the Qwen rewrite and original.

A post-hoc spelling control isolated the nine-film result. The question spells the surname *Gopalakrishan*. Qwen's query spells it *Gopalakrishnan*. Changing only that surname in the original retrieved exactly the same ordered ten passages as the Qwen rewrite. The same reader receipt therefore reproduced all nine writing credits. Restoring the misspelling in Qwen's otherwise unchanged query produced zero annotated films and zero returned names. This single case shows a verified benefit of fixing the search term before reading. It also explains why the larger improvement on this panel cannot establish a need for a second model family or a general rewrite policy.

The 100 route–question evaluations used 91 distinct source-reader calls and 60,938 tokens. Nine evaluations reused identical reader requests. The spelling control used one additional call of 468 tokens. All acquisitions were local and the sealed replays were identical. The tables charge rewrite tokens to each route using a rewrite. [Per-question answers and passage fingerprints](retrieved-answer-results.json)
