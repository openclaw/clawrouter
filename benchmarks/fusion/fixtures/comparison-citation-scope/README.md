# Bind a research citation to the product being compared

A workstation comparison cited a 256 GB memory specification for both the HP ZBook Fury G11 and a Lenovo ThinkPad. The cited page advertised the newer HP G1i and also mentioned the G11. A real passage ID and a verbatim quote alone could carry the error straight into a procurement report.

`bindComparisonCitations` in `scripts/fusion-comparison-citations.mjs` accepts the caller's requested fields, the exact spans shown in this writer request, and the model's field selections. Return rows follow the requested field order. Only a `bound` row carries a span ID that the caller can look up in its original source. Duplicate selections invalidate that field. A missing answer, explicit abstention, unavailable span, unknown subject, and different subject have separate statuses. Extra fields in the model output have no effect.

```js
const rows = bindComparisonCitations({
  fields: [{ id: 'memory', subject: 'ZBook Fury G11' }],
  spans: [{ id: 'manual.4@2', subject: 'ZBook Fury G1i' }],
  selections: [{ fieldId: 'memory', spanId: 'manual.4@2' }],
});
// [{ fieldId: 'memory', status: 'different-subject', spanId: null }]
```

Assign subjects from trusted source metadata. A multi-product page needs section-level attribution to bind an individual span. Use `subject: null` for unresolved spans. Providing every span in the search index would discard the writer's access boundary. A bound span can still quote a storage figure for a memory question or describe generic tethering without establishing compatibility with the requested desktop software.

## Replay the field audit

```sh
node benchmarks/fusion/fixtures/comparison-citation-scope/replay.mjs
node --test test/fusion-comparison-citations.test.mjs
```

A local 79.7B Qwen3-Coder-Next writer selected evidence for two fields per product on three inspected DRACO procurement tasks. The broad search used queries from 79.7B and 30.5B Qwen planners. A second search used four product and decision-specific queries. Each single search used four query slots. The combined packet drew from both searches and ranked passages per product and field. All three writers received six passages and the same 800-token output ceiling. These diagnostics followed an examination of the original benchmark rubrics. [DRACO source](https://huggingface.co/datasets/perplexity-ai/draco/tree/ce076749809027649ebd331bcb70f42bf720d387)

| Fields answered by the selected passage | Broad | Focused | Combined |
| --- | ---: | ---: | ---: |
| Microphone inputs and headphone monitoring | 2/6 | 4/6 | 5/6 |
| Workstation memory ceiling and upgrade form | 1/6 | 4/6 | 4/6 |
| Desktop camera tethering and connection transport | 2/6 | 2/6 | 1/6 |

The combined audio packet recovered Zoom's mic input and independently controlled headphone output counts together. The combined camera packet lost a direct example of the Phase One IQ4 tethered to desktop Capture One. An in-camera processing description could not replace that evidence. The combined packet answered 10/18 fields, tying the focused packet.

Across all nine outputs the writer made 48 nonempty selections for 54 fields. Agent reviewers judged 25 selections to directly answer the requested field for the exact product. The binding check retained all 25 among 39 eligible selections. It withheld eight references to the unscoped mixed-generation HP page and one span outside its writer's packet. Fourteen eligible selections still failed the substantive evidence check. This result evaluates citation admission on three cases; it supplies no production answer-quality estimate.

`study.json` stores the exact field selections and passage admission metadata for replay. Each passage entry contains the zero-based product index (or null for the mixed HP page) and the count of numbered spans. The `supported` IDs record a manual, arm-blinded agent judgment of the actual excerpt against the requested field. Raw publisher text and report content are omitted. The helper is opt-in benchmark code.
