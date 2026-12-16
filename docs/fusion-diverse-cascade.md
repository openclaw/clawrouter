# Three-task verified cascade comparison

This fixed development panel compares one cheap draft with a fresh strong fallback against independent direct strong calls. Original/public verification decides whether fallback runs; hidden checks run only after all selections. Three repeats of each task remain three unique tasks.

| Task | Cascade passes | Direct passes | Actual cost ratio | Normalized cost ratio | Total time ratio | Median time ratio | Cost gate | Latency gate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| base36 | 3/3 | 3/3 | 0.203 | 0.146 | 1.178 | 1.146 | True | False |
| humanize | 3/3 | 3/3 | 0.630 | 0.752 | 1.536 | 1.765 | True | False |
| ordered-map | 3/3 | 3/3 | 0.071 | 0.065 | 0.903 | 0.815 | True | True |

The frozen panel gate **fails**. It requires every pair to pass, both cost ratios at most 0.8, and both total and median wall-time ratios at most 1.1, overall and separately for every task. This is a local development gate, not statistical or production qualification.

The narrow positive result is ordered-map: $0.001803 versus $0.025240, with median pre-hidden time 16.37 seconds versus 20.09 seconds. Both arms pass all three repeats. This is one repository task and does not establish transfer to other tasks. Two parser drafts fail visible precision checks and trigger fresh strong fallbacks; all other selections stop after the cheap draft. No selected visible pass fails hidden evaluation.

## Method

The actual `runVerifiedWorkflow` controller is pinned by revision and content hash in the [machine-readable result](fusion-diverse-cascade-results.json). Configuration: `strategy=cascade`, `draftAttempts=1`, `fallbackAttempts=1`, `fallbackMode=fresh`, `repairMissingDraft=false`, `maxAttempts=2`. Drafts use `openai/gpt-6-luna`; fallback and independent controls use `openai/gpt-6.1-sol`. Requests use medium reasoning, a maximum of 8192 output tokens and the default service tier. There is no cheap repair in this panel. All calls, including rejected proposals, count toward cost. Recorded tariffs are fixed for this study; normalized cost removes input-cache discounts.

Control-first and policy-first order alternate across the nine pairs. Wall time runs from before credential/provider invocation through original/public native verification and local bookkeeping. Initial workspace creation and delayed hidden grading are excluded from both arms. These sequential local measurements are subject to provider load and cache effects; they are not a controlled production latency estimate.

Completed 20 model calls and 58 native attempts. Total recorded model cost: $0.126610.

## Source and test coverage

- Base36 uses the [previous AppendDecode contract](fusion-base36-append.md) and is exposed by earlier studies.
- Humanize uses `github.com/dustin/go-humanize` v1.1.0, commit `40736da3e8ed16369b5e6f109548f243d43a7e34`. Its source was already present in recorded experimental inputs; this is an exposed task. The exact-decimal parser adds independent public and hidden groups. The 41 original root-package tests are included; the `english` subpackage is outside this test scope.
- Ordered-map uses `github.com/alchemy/json5` v0.2.0, commit `26d9d39d556a377e79fbaa9f2ed2816f1572833d`. It passed the recorded-input exclusion scan; this is not a claim that upstream/pretraining exposure is absent. Tests exercise key rename, order-preserving movement, comments and interleaved mutations. Of 79 original root top-level tests, `TestConformance` is an explicitly expected skip because the external JSON5 conformance submodule is absent.

The source archives were reused from local cache and verified against module checksums and GitHub source blobs. No archive or model weights were downloaded. Calibration preserved original tests and passed both fixture splits. Deliberately broken implementations were rejected. An initial serialization fixture used unquoted key markers; that test bug was corrected before inference, and unchanged qualification receipts were reused.

## Reproduction artifacts

`scripts/fusion-diverse-tasks.mjs` exports `diverseInstructions` and `diverseFixture(label, hidden)`. Each fixture provides its path, source, top-level test name, case names and expected outcome digest. Use it with the pinned upstream root package. Public and hidden fixture helpers have distinct names and can be compiled together. Only the named production source file may change; retain original tests. Base36 fixtures remain in `scripts/fusion-base36-append.mjs`.

The result includes all valid candidate patch paths and hashes, base/result file hashes, qualification receipt hashes, full paired measurements and frozen gate results. Apply each patch to its task's pinned original source, then run original tests and both fixture splits using Go 1.27.3 on Linux arm64. Module language versions remain unchanged. The fixture rename in this public generator avoids helper collisions; both calibration implementations pass combined-file reproduction separately from the frozen study.

Replay the public summary with:

```js
import fs from 'node:fs';
import {summarizePairedEfficiency} from './scripts/fusion-paired-efficiency-summary.mjs';
const result = JSON.parse(fs.readFileSync('docs/fusion-diverse-cascade-results.json', 'utf8'));
console.log(summarizePairedEfficiency(result.records, result.design));
```

Original upstream licenses accompany the task records. Raw provider responses and local filesystem paths are excluded. No production routing, deployment or defaults change.
