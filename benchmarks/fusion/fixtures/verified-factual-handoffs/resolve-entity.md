# Link a marked mention to a search candidate

Use the local resolver when a search has already supplied plausible people, places or other entities. Give it the words around the mention, stable candidate IDs, titles and any short descriptions available from the source. The `preferred` ID is the retriever's first choice. The reader sees anonymous labels in the order supplied.

```json
{
  "before": "The new album by ",
  "mention": "Meridian",
  "after": " was released on vinyl.",
  "preferred": "museum",
  "ranking": ["museum", "band"],
  "candidates": [
    {"id": "museum", "title": "Meridian Museum", "description": "Regional history museum"},
    {"id": "band", "title": "Meridian (band)", "description": "Recording and touring group"}
  ]
}
```

From this fixture directory, pass the packet and a private journal path. The result gives the chosen ID, strategy and measured calls and tokens. Each input and strategy can have its own journal. Repeating an acquired and sealed input replays its receipts. The runner checks the model digests for new acquisitions. [Pinned local models](synthesize.py)

```sh
python3 -B resolve_entity.py acquire packet.json result.jsonl --strategy cross_ranked
python3 -B resolve_entity.py replay packet.json result.jsonl --strategy cross_ranked --expect-sha256 JOURNAL_DIGEST
```

- `lead` gives Llama the titles for one reading.
- `qwen_cards` gives Qwen the same reversed title-and-description cards used by the Qwen challenger in `cross_cards`. It takes one reading, accepts a packet without a retriever preference, and supports `--qwen-label-schema`.
- `cards` gives Llama the titles and descriptions in reverse order for one reading.
- `same_cards` and `cross_cards` start with the title-only Llama reading. If it agrees with the upstream choice, return it. Otherwise the same Llama or a Qwen peer receives the candidates in reverse order with descriptions. A valid second answer decides. A malformed second answer preserves the valid lead answer or falls back to the upstream choice.
- `same_ranked` and `cross_ranked` ask the second reader for a title-only choice on disagreement. The caller supplies an additional `ranking` array containing every candidate ID in retrieval order, preferred first. Among the two proposed answers the resolver returns the higher-ranked valid ID.
- `same_defer` and `cross_defer` return a link only if the two readings identify the same candidate. A disagreement or invalid reading returns `{"decision": "defer", "candidate_id": null}` alongside usage. The retriever preference is optional for these strategies. A valid first reading always receives confirmation, and an invalid first reading defers after one call.
- `same_titles` and `cross_titles` run the same gates and second readers with titles alone.

Each reading needs 2–12 distinguishable choices. A one-reader strategy returns a null ID if the model fails to supply a valid label. The caller owns retrieval and any subsequent clarification. The CLI runs against the existing loopback Ollama endpoint.

To run the sparse card reader on a JSON array of supplied packets:

```sh
python3 -B resolve_entity.py acquire packets.json reads.jsonl --strategy qwen_cards --batch-order packet
```

On 66 ambiguous passages, Qwen scored 53 correct links using short Wikipedia category descriptions, 48 with blank card fields and 44 with neutral titles. Direct category Llama scored 55. These figures use the default unconstrained labels. The caller supplies descriptions in its request. [Matched card comparison and batch timings](category-handoff.md#direct-card-reader-batch-times)

## Held-out CLI replay

The packet-driven `cross_ranked` entry point reproduced all 64 held-out decisions from the first ShadowLink study using sealed local receipts. It returned 53 correct links, compared with 49 for direct Llama and 52 for the matched Llama reread. Seventeen passages required a second call. The measured cross-family route used 81 calls and 17,337 tokens. The description-based options are available for comparison. [Paired evidence and limitations](contextual-entity.md)

On an independent 192-passage panel, per-request `cross_defer` returned 120 correct and 11 wrong links, deferring 61 times. `same_defer` returned 134 correct and 21 wrong links, deferring 37 times. For forced answers on those same passages, direct Llama scored 144/192, the ranked Llama reread 147/192 and the ranked Qwen second reader 141/192. The higher peer precision under agreement came with lower coverage. When both policies instead had to reserve the same 144 answer slots, each returned 124 correct links. [Matched answer rates and transfer](selective-entity.md)

## Select eight or twelve candidates before reading

Use `--strategy lexical_width` with a full candidate pool, its semantic/popularity `ranking`, and a `lexical_winners` array containing the winning candidate ID from each of two lexical rankers. Both entries may identify the same entity. With an optional `preferred` ID, put it first in the ranking. The original `candidates` array sets presentation order independently of retrieval rank.

The resolver shows Llama the first eight retrieved candidates. If either lexical winner is among ranks 9–12 it appends the next four retrieved candidates, preserving the labels of the first eight. Shorter pools use the candidates available. The response includes `menu_size`, the selected ID and usage. There is one model call. On the [96-passage width benchmark](retrieval-width.md), the packet CLI reproduced all 20 widened menus, 78 correct choices and 21,858 tokens. Fixed menus of eight and twelve scored 74 and 77 respectively on that panel.

## Accept a displayed title as a choice

The single-reader `qwen_neutral` strategy shows Qwen the titles in reverse order with the neutral output instruction. It accepts a packet without a preferred candidate. Add `--accept-exact-title` to this or another strategy to accept either a valid display label or the exact title of a single displayed candidate. Labels take precedence. Ambiguous titles, label-shaped substitutes, malformed JSON, extra fields and incomplete generations remain invalid. With descriptions enabled only the title field participates in this comparison.

```sh
python3 -B resolve_entity.py acquire packet.json reading.jsonl --strategy qwen_neutral --accept-exact-title
```

The flag changes decoding only. You can compare both decoders against the same sealed single-reading journal. For a multistage strategy, the first decoded choice determines whether a second reading is needed. An incompatible journal reports a missing or unused escalation. [Independent title-decoding benchmark](title-choice-transfer.md)

Use `--strategy qwen_quorum --accept-exact-title` for a Qwen-first fusion decision. Supply the retriever’s first choice as `preferred`. A match ends the request after one reading. On disagreement Llama reads the same candidates and any two agreeing votes select the link. Three different choices defer. The result includes the decision, selected ID and usage.

Use `--qwen-label-schema` with either Qwen-first strategy to request a native JSON schema whose choice enum contains only the displayed labels. The schema applies to the Qwen reading. An escalated Llama request keeps its original format. The schema changes the request identity and uses its own journal. On the [96-passage transfer](title-choice-transfer.md), it returned valid labels on all 96 passages.

```sh
python3 -B resolve_entity.py acquire packet.json schema-quorum.jsonl --strategy qwen_quorum --qwen-label-schema
```

## Hand a disagreement to Llama

`--strategy qwen_handoff` starts with neutral Qwen. On agreement with `preferred`, return the Qwen link immediately. Otherwise return the actual Llama reading, including an invalid result if Llama cannot choose. This route suits callers who want an independent answer on disagreement. The quorum instead requires two agreeing votes. The two strategies use identical model requests, and both support the title and schema flags.

```sh
python3 -B resolve_entity.py acquire packet.json handoff.jsonl --strategy qwen_handoff
```

On [two forward panels](quorum-replication.md), the default handoff and direct Llama each gave 111 correct links in 144 passages. The handoff used 80 Llama reads and 144 Qwen reads. The schema variant used 73 Llama reads and gave 110 correct links.

## Resolve a batch

Pass a nonempty JSON array of the same packet objects and select a batch order.

```sh
python3 -B resolve_entity.py acquire packets.json batch.jsonl --strategy qwen_handoff --batch-order grouped
python3 -B resolve_entity.py replay packets.json batch.jsonl --strategy qwen_handoff --batch-order grouped
```

With `packet`, the resolver finishes each packet before starting the next. With `grouped`, it asks for all first readings before any escalations. Both return decisions in input order. The top-level usage counts distinct model requests. Per-packet usage describes the readings each decision used, including shared readings. Use the original order when resuming or replaying a journal. Measured batch completion includes waiting for all decisions.

The [six-batch serving comparison](serving-crossover.md) reports measured completion time and native load time for both orders and direct Llama.

## Check for omitted candidates before asking either model

Use `--strategy lexical_handoff` with the same full candidate list, `ranking` and `lexical_winners` as `lexical_width`. When either lexical winner lands in positions 9–12, Llama reads the expanded menu directly. Otherwise Qwen reads the first eight titles in reverse presentation order. A match with the first-ranked candidate finishes immediately. On disagreement Llama gets the eight-title menu and makes the final choice. The result includes the effective menu size and usage.

```sh
python3 -B resolve_entity.py acquire ranked-packet.json handoff.jsonl --strategy lexical_handoff
```

The [registered transfer](lexical-handoff-transfer.md) compares this route with the fixed-width handoff and single-reader widening.

## Allocate a dense-read quota across a batch

`resolve_margin_batch.py` accepts an array of ordinary entity packets with a retrieval `preferred` candidate and two to nine distinguishable titles. It runs neutral Qwen first, then sends up to the specified number of packets to Llama. Output preserves the input order and identifies each escalation. Repeated requests share a receipt, so several packet decisions can use the same physical read.

```sh
python3 -B resolve_margin_batch.py acquire packets.json margins.jsonl --quota 6
python3 -B resolve_margin_batch.py replay packets.json margins.jsonl --quota 6
```

The caller can also use `--quota disagreements` to spend one dense packet for each Qwen answer that differs from the preferred candidate, including invalid answers. Zero requests only Qwen. The default fit assigns higher priority to every disagreement than to every agreement, so the disagreement-count quota reproduces the existing handoff. Smaller budgets can change which disagreements receive help.

The fit combines retrieval agreement with the difference between the generated label token's log probability and its strongest observed same-shape alternative label. When no alternative appears among five returned tokens, the score uses a lower bound. An incomplete alignment leaves the choice unscored. Invalid generations have their own category. The runner retains the numeric projection, and uses the same strict label decoder as the original handoff.

The [calibration report](choice-margin-calibration-results.json) fits a smoothed estimate of the change in correctness on 96 previously studied passages. Disclosing the top five alternatives changed none of their Qwen answers. Eight answers were invalid and all 88 valid labels had an observed alternative. Measured checkpoints and candidate menus determine how well the fitted priorities generalize.

The [independent margin transfer](choice-margin-transfer.md) measures the caller on 96 other passages at matched and tighter budgets.

Add `--margin-only` to run without a fitted policy. The caller prioritizes invalid choices and unscorable choices, then spends the remaining quota on the smallest label margins. The [six-slot replication](choice-margin-replication.md) reports held accuracy, measured completion time, token counts and the direct-reader comparison.
