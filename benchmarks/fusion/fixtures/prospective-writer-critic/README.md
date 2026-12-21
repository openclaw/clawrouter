# Four-call fusion on fresh maintenance tasks

This comparison reruns the successful pretty-bytes workflow on three other source repositories. It includes every registered task. The three paths, patch budget, task selection and scoring rule were committed before inference. [Protocol](PROTOCOL.md) · [Source revisions and hashes](sources.json)

Each task has a public check, a differential panel whose pass count goes to the final editor, another panel reserved for final scoring, and a pinned upstream suite. Two worked inputs in the prompt also occur among upstream assertions: `roundToDown(-273.29, 12)` and `parseMilliseconds(1e22)`. The models receive no upstream suite counts, source, or failing-test names. For indent-string, the new text panel uses fresh words with the same combinations of indentation and line endings as the feedback panel. Its score measures transfer to new text under those options.

The three projects share a maintainer and language. One deterministic seed per task and path makes this a small paired replication. Paths have equal numbers of model calls. Different tokenizers, output lengths and model architectures mean they can consume different amounts of compute. Quantization digests, native request identities, stop reasons and token counts are recorded.

## Regrade the outputs

Run from this directory with Python 3.11+ and Deno. Set `cache` to a directory for the nine pinned public files. The fetch command reuses matching files and verifies sizes and hashes.

```sh
python3 -B run.py fetch "$cache" | diff - qualification.json
python3 -B run.py verify "$cache" | diff - scores.json
python3 -B -m unittest -q
```

Regrading applies the published edits to the pinned source. It reconstructs third-step selection, fourth-step decision, per-input preservation, all three panels, upstream outcomes, and the logical token total of each path. Exact native replay also requires the four sealed local journals.

```sh
python3 -B run.py replay "$cache" | diff - results.json
```

For a fresh acquisition on an empty journal set, use the same cache of checked source files and the pinned local Ollama models. Run `python3 -B run.py acquire "$cache"`. The stage journals deduplicate shared requests by digest. Each stage permits only the request set derived from the preceding stage.

## Supplemental input conditions

A pre-result review identified that the primary indent-string text panel repeated the feedback panel's formatting options. Before reading final grades, we froze 108 additional cases for the same patches. They exercise mixed Unicode and CRLF line endings with new indent strings, explicit tie/direction settings in round-to, and BigInt durations at day and safe-integer boundaries through 10⁶⁰ milliseconds. The BigInt oracle checks both types and values of returned components. The parent may already pass some or all of these cases. They test preserved behavior in additional conditions. They do not change the primary success rule or select edits.

```sh
python3 -B shifted_inputs.py "$cache" | diff - shifted-scores.json
```
## Results on the registered tasks

| Task | Four-call policy | Public | Feedback | Final transfer | Upstream | Additional conditions |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| indent-string | Llama → Qwen | 2/3 | 26/48 | 26/48 | 6/15 | 12/36 |
| indent-string | All Qwen | 0/3 | 0/48 | 0/48 | 0/15 | 0/36 |
| indent-string | All Llama | 2/3 | 16/48 | 16/48 | 6/15 | 12/36 |
| parse-ms | Llama → Qwen | 0/3 | 0/48 | 0/48 | 0/5 | 0/24 |
| parse-ms | All Qwen | 0/3 | 0/48 | 0/48 | 0/5 | 0/24 |
| parse-ms | All Llama | 0/3 | 0/48 | 0/48 | 1/5 | 0/24 |
| round-to | Llama → Qwen | 0/3 | 0/78 | 0/78 | 0/16 | 0/48 |
| round-to | All Qwen | 0/3 | 0/78 | 0/78 | 0/16 | 0/48 |
| round-to | All Llama | 0/3 | 0/78 | 0/78 | 0/16 | 0/48 |

| Four-call policy | Raw full solves | Full solves with per-input guard | Full solves with public-only retention | Input tokens | Output tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Llama → Qwen | 0/3 | 0/3 | 0/3 | 14,673 | 3,909 |
| All Qwen | 0/3 | 0/3 | 0/3 | 16,083 | 5,225 |
| All Llama | 0/3 | 0/3 | 0/3 | 13,380 | 2,689 |

The nine paths used 36 logical calls and 33 distinct local requests. Shared requests were executed once. Each path is charged its complete logical token use in the table. New paid inference was $0.

The pretty-bytes win did not replicate. Every policy solved zero of three repairs. Across the 36 upstream tests the unchanged parents pass 30. The raw mixed path passes 6, all Qwen passes 0 and all Llama passes 7. All three policies produced regressions. These totals weight tasks by test count.

The per-input guard kept the file presented to the fourth call in seven of nine paths. On the mixed path it preserved 17/36 upstream tests and 122/174 final transfer checks, up from 6/36 and 26/174 on the raw final edit. The opt-in public-only retention helper from [the direct-review change](https://github.com/openclaw/clawrouter/pull/2388) selected the same result as raw review on all nine paths. Neither policy solved a complete repair.

Reproduce the public-only decision against the same final attempts with Node:

```sh
node review-retention.mjs | diff - review-retention.json
```

The [second-draft comparison](DRAFT-SELECTION.md) replays all nine paths to test a different use of the fourth call on the same tasks. The [verified second-attempt comparison](VERIFIED-RETRY.md) tests an actual public-check selector on stochastic same-family and cross-family whole-file drafts.

The [candidate audit and edit-format comparison](ANCHORS.md) grades every intermediate submission and compares six new source-anchored drafts with their matched range-edit controls.

The [whole-file architect/editor comparison](WHOLE-FILE.md) tests direct generation and both directions of planning on the same upstream, differential and supplemental checks.
