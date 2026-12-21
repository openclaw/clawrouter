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
