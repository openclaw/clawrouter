# Source-bound Go subtest identities

`normalizeGoEntropyGroups` compares test identities when a reviewed, unchanged
Go test uses random text only as its subtest label. It retains every test
verdict and leaves the raw run untouched. This is an explicit alternative
identity profile, not strict raw-name matching or an automatic qualification.

```js
import {createHash} from 'node:crypto';
import {normalizeGoEntropyGroups} from '../scripts/fusion-go-entropy-groups.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const payload = {
  schema: 'fusion.go-entropy-source-contract.v1',
  sources: [{path: 'example_test.go', sha256: digest(originalTestSource)},
    {path: 'random.go', sha256: digest(originalRandomHelper)}],
  groups: [{package: 'example/project', parent: 'TestTable', sites: [
    {file: 'example_test.go', line: 20, count: 2, kind: 'Rand'},
  ]}],
};
const contract = {...payload, sha256: digest(JSON.stringify(payload))};
const normalized = normalizeGoEntropyGroups({
  run: {stdout: originalGoTestJson, exitCode: 0},
  contract,
  files: {'example_test.go': originalTestSource, 'random.go': originalRandomHelper},
});
```

## Contract production

The caller must establish the contract from source before evaluation. Prove
that each label is an unshadowed entropy-only call, its table is immutable and
unaliased, its loop has a fixed cardinality, and enumeration cannot be skipped,
repeated or interleaved ambiguously. Bind imports, entropy helpers and any
callback wrappers in `sources`. Every dependency that establishes those facts
must be present and hash-bound. The helper verifies hashes and observed events;
it does **not** parse Go or prove those semantic facts for the caller.

`Rand` accepts eight alphanumeric characters. `RandId` accepts sixteen lowercase
hexadecimal characters or the eight-character alphanumeric fallback. Go's
numeric collision suffix is allowed. These shapes alone are never evidence
that a label is random. Data-dependent names and unreviewed helpers remain exact.

Sites for one parent must come from the same file and be listed in execution
order with increasing source lines. Each site supplies its fixed child count.
Two sequential loops are separate sites, even under the same parent. Parallel
children are mapped by their **run/start** order, never their completion order.

## Verification boundary

Every declared parent and child must pass. Missing, extra, failed, skipped,
nested or interrupted children reject normalization. Changed source, invalid
line bounds, unknown name shapes and timeouts also reject it. Unrelated test
failures remain failures in the returned run.

Only matched `Test` identity fields change. Timestamps and raw `Output` text
remain unchanged, so normalized output hashes need not match across runs. The
result includes hashes of the raw run, normalized run and contract, plus group
and child counts. Preserve the raw result and its strict assessment alongside
any source-bound assessment.

This helper does not handle abbreviated dataset aliases, authenticate the test
executor or decide whether a task qualifies. Those require separate,
source-derived evidence and complete baseline/negative/reference checks. No
routing default or benchmark score changes merely by using this helper.

Validation: `node --test test/fusion-go-entropy-groups.test.mjs`.
