# Check prior task exposure

Before describing a Fusion experiment as unseen, inspect its historical selection
metadata with `auditTaskExposure()` from `scripts/fusion-task-exposure.mjs`.
Selection manifests, exclusion lists and prepared-contract maps can record the
same task in different shapes. Searching only one experiment format misses them.

```js
import {auditTaskExposure} from './scripts/fusion-task-exposure.mjs';

const report = auditTaskExposure({
  instanceId: 'example__client-42',
  inventoryComplete: true,
  manifests: [
    {id: 'prior-selection.json', content: JSON.stringify({selectedIds: ['example__client-42']})},
    {id: 'prior-exclusions.json', content: JSON.stringify({excludedTaskIds: ['example__client-42']})},
  ],
});
// report.status === 'recorded'
// Each event retains its manifest SHA-256, JSON pointer and event type.
```

Supply metadata manifests only. This helper performs no filesystem discovery,
network access or dataset decoding. Do not give it datasets, reference patches,
model responses or transcript archives. Use stable manifest labels when sharing
reports. It hashes the exact supplied text and emits matching identities and
metadata; it does not copy document contents into the report.

Supported identity fields are `selectedIds`, `selected`, `rows`, `excludedIds`,
`excludedTaskIds`, `attemptedIds`, `bodyInspectedIds`, `patchInspectedIds`,
`instanceId`, `instance_id`, and the keys of `contracts`. Array entries can be task
IDs or objects with `instanceId`/`instance_id`; exclusions may carry a `reason`.
`rows` and standalone identities mean selected tasks in these manifest layouts.
Selection, exclusion, contract preparation and model execution remain distinct
states. A selection record does not prove that a model was called.

`recorded` means at least one matching identity was found. It still reports any
coverage omissions. `unknown` means no match was found but the inventory or a
manifest could not be fully assessed. Missing documents, unrecognized structured
fields, malformed layouts and exhausted limits prevent an absence claim.

`unseen-in-supplied-inventory` is limited to the metadata inventory the caller
declared complete. It is not a global novelty or contamination guarantee. Leave
`inventoryComplete` false until the inventory has been reconciled. A different
task sharing the same repository or base commit is not the same task.
