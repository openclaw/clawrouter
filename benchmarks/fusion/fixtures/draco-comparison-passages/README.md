# Keep the subjects of a comparison in the writer's evidence

Two researchers can retrieve material for every product in a comparison and still give the final writer nothing about one of them. In the commercial-camera task below, interleaving the two ranked lists and taking six unique passages dropped Fujifilm with one model pool and Hasselblad with the other. In each case the omitted product was present further down a worker's list.

Run the replay with Node from the repository root.

```sh
node benchmarks/fusion/fixtures/draco-comparison-passages/replay.mjs
node --test test/fusion-comparison-passages.test.mjs
```

| Research question | Pool | Lost by six-passage round robin | Passage admitted in its place by subject coverage |
| --- | --- | --- | --- |
| Commercial camera | A + B | GFX100 II | D02.001 replaces D07.003 |
| Commercial camera | A + C | X2D 100C | D04.006 replaces D07.001 |
| Mumbai podcast studio | Both pools | None | Same packet |
| Dubai architecture firm | Both pools | None | Same packet |

The benchmark uses three original Perplexity DRACO questions, identified by UUID prefixes `10e9d085`, `4b089235` and `1516d849`. No task rubric was supplied to retrieval. The search library contained 204 passages from 16 product manuals, manufacturer pages and specialist articles. Every worker issued two queries within that library. A used Qwen3-Coder-Next (79.7B total parameters) for technical specifications. B used the same checkpoint in a separate context for workflow and limitations. C took B's role with Qwen3-Coder-30B. Each worker returned up to six passages with a two-per-document cap. The frozen rankings, publisher URLs, raw document digests and passage labels are in `inputs.json`. The replay starts from those rankings. [Original dataset](https://huggingface.co/datasets/perplexity-ai/draco/tree/ce076749809027649ebd331bcb70f42bf720d387)

## Use the selector in a Fusion benchmark

Import `selectComparisonPassages` from `scripts/fusion-comparison-passages.mjs`. Pass a list of requested `subjects`, worker `rankings` (arrays of globally stable passage IDs), a plain JSON object `passageSubjects` mapping passage IDs to subject strings, and a positive integer passage `limit`. Assign at most one known primary subject to each passage. Leave mixed or unknown entries unmapped when their subject cannot be established. Unmapped passages can still occupy spare slots. A provider's product identity metadata is preferable to matching arbitrary words in a model response.

The selector interleaves worker rankings, deduplicates IDs and reserves the earliest available passage for each distinct requested subject. It fills spare slots by original rank and preserves that order in the packet. If the budget cannot accommodate all represented subjects, earlier evidence wins. The result includes the original `roundRobin` prefix, the `selected` IDs, and the `missingSubjects` from the selected set. The caller owns passage length and token budgets.

For this fixture, labels describe the product named in the publisher's title or official product URL. On HP's page covering several workstation generations, only passages explicitly naming G11 are eligible for the G11 label. A mention or a link to a datasheet can satisfy product coverage while supplying no useful specifications. The replay measures access to a product's materials. Establishing an accurate claim still requires checking the cited passage, product generation, units and conditions. The helper runs offline and does not change gateway routing or acquire new sources.
