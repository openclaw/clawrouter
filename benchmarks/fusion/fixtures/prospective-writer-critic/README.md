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
