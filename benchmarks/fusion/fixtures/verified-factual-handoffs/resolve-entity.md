# Link a marked mention to a search candidate

Use the local resolver when a search has already supplied plausible people, places or other entities. Give it the words around the mention, stable candidate IDs, titles and any short descriptions available from the source. The `preferred` ID is the retriever's first choice. The reader sees anonymous labels in the order supplied.

```json
{
  "before": "The new album by ",
  "mention": "Meridian",
  "after": " was released on vinyl.",
  "preferred": "museum",
  "candidates": [
    {"id": "museum", "title": "Meridian Museum", "description": "Regional history museum"},
    {"id": "band", "title": "Meridian (band)", "description": "Recording and touring group"}
  ]
}
```

From this fixture directory, pass the packet and a private journal path. The result gives the chosen ID, strategy and measured calls and tokens. Each input and strategy can have its own journal. Repeating an acquired and sealed input replays its receipts. The runner checks the model digests for new acquisitions. [Pinned local models](synthesize.py)

```sh
python3 -B resolve_entity.py acquire packet.json result.jsonl --strategy cards
python3 -B resolve_entity.py replay packet.json result.jsonl --strategy cards --expect-sha256 JOURNAL_DIGEST
```

- `lead` gives Llama the titles for one reading.
- `cards` gives Llama the titles and descriptions in reverse order for one reading.
- `same_cards` and `cross_cards` start with the title-only Llama reading. If it agrees with the upstream choice, return it. Otherwise the same Llama or a Qwen peer receives the candidates in reverse order with descriptions. A valid second answer decides. A malformed second answer preserves the valid lead answer or falls back to the upstream choice.
- `same_ranked` and `cross_ranked` ask the second reader for a title-only choice on disagreement. The caller supplies an additional `ranking` array containing every candidate ID in retrieval order, preferred first. Among the two proposed answers the resolver returns the higher-ranked valid ID.
- `same_titles` and `cross_titles` run the same gates and second readers with titles alone.

Each reading needs 2–12 distinguishable choices. A one-reader strategy returns a null ID if the model fails to supply a valid label. The caller owns retrieval and any subsequent clarification. The CLI runs against the existing loopback Ollama endpoint.

## Candidate description trial

The test uses two passages for each of 41 fresh ambiguous names, disjoint from both earlier studies. We froze the source descriptions before model inference. For each of 265 candidate URIs, we requested the corresponding English Wikipedia title from Wikidata and required its returned sitelink to match. The snapshot contains 262 matched items, 257 English descriptions, and each matched item's QID and revision. Unmatched candidates stay in the choice list with an empty description. The English structured descriptions are available under CC0. [Wikidata licensing](https://www.wikidata.org/wiki/Wikidata:Licensing) · [Candidate snapshot](entity-card-snapshot.json)

The archive combines 80% semantic similarity and 20% popularity to supply the preferred ID. Development on a separate set had already selected that ranker and the Llama lead. Both models see the same mark and candidate evidence on second readings. The descriptions come from a later public snapshot than the original passage collection. This experiment tests resolution given a retrieved candidate set that includes the intended ID. [ShadowLink comparison](contextual-entity.md) · [SCODEL study of concept definitions](https://arxiv.org/abs/2610.27637)

```sh
python3 -B entity_cards_trial.py acquire DATA_DIR card-study.jsonl
python3 -B entity_cards_trial.py replay DATA_DIR card-study.jsonl --expect-sha256 JOURNAL_DIGEST
```

The packet-driven `cross_ranked` entry point reproduced all 64 held-out decisions from the first ShadowLink study using sealed local receipts. The run gave 53 correct links, 81 charged calls and 17,337 tokens with zero new inference. Those passages establish CLI parity with the benchmark. The 82-passage trial tests transfer to new names.
