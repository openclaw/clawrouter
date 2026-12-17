# Supported edit consensus

`mergeSupportedEdits` provides an opt-in, deterministic composition step for
already generated repair candidates. It keeps an exact anchored edit only when
at least two distinct `sourceId` values propose it. It never invokes a model or
consults a test result while selecting edits. Callers must validate the resulting
candidate before accepting it.

This experiments with repeated edit evidence discussed in
[PatchFusion](https://arxiv.org/abs/2607.01597). It is a smaller mechanism, not an
implementation or reproduction of that paper's full algorithm or results.

## Inputs and output

```js
import { mergeSupportedEdits } from './scripts/fusion-supported-edits.mjs';

const result = mergeSupportedEdits({
  task,
  originals,
  expectedDigests,
  candidates: [
    { id: 'first', sourceId: 'model-a', edits: firstEdits },
    { id: 'second', sourceId: 'model-b', edits: secondEdits },
  ],
});
```

Every candidate must refer to the same complete source inventory and digests.
All candidates are checked before any votes are counted, including candidates
whose edits receive no support. Coordinates and search text must match the
original source. This does not repair invalid anchors or apply sequential edits.

`id` identifies a candidate. `sourceId` identifies its generation source; retries
or repair descendants from the same source must retain that identity. The caller
owns this provenance binding. Different strings do not prove independent model
generation. A source contributes at most one vote to an edit, regardless of how
many candidates repeat it. Returned evidence lists both source and candidate IDs.

The helper compares exact path, line, search and replacement text. It omits
unsupported edits and no-ops. Supported edits are ordered deterministically.
Conflicting supported edits cause the entire composition to abstain. An empty
consensus or an oversized composition also abstains. Invalid inputs throw before
selection. On abstention, `files` is null and `edits` is empty; `reason` and
`evidence` retain the decision. There is no implicit fallback to a candidate.

The limits are eight files, eight input candidates, eight edits per candidate,
and eight composed edits. Existing anchor payload and source-file bounds also
apply. These limits keep this step bounded; this is not an arbitrary patch merger.

## Qualification and limits

Focused tests cover complementary edits, exclusion of unsupported changes,
same-source vote deduplication, overlap rejection, deterministic ordering,
source immutability, invalid candidates and composed payload/file limits.
Synthetic composition tests establish those mechanics, not repair quality.

A zero-call replay used the original-source Luna and Sol candidates from the
[reserve-drain study](reserve-drain-results.md). Six and eight deterministic
line-diff edits reconstructed their saved source exactly. The candidates shared
no exact edit atoms, so the selector abstained. No native tests ran because it
produced no candidate. This known-case replay does not establish a quality gain.
The [replay record](../../benchmarks/fusion/supported-consensus-report.json)
binds the inputs, module bytes and decision without publishing prompts.

Different edit segmentation can hide equivalent changes, and distinct models
can agree on incorrect code. Exact support is evidence of agreement, not
correctness. The helper is not connected to default routing. A fresh frozen
comparison must account for every candidate-generation call and evaluate the
selected output against independent task requirements before promotion.
