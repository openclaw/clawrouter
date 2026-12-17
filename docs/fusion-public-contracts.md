# Public feature contracts for Fusion

Existing tests can protect old behavior without checking a newly requested
feature. `assessGoPublicContracts` requires both: the complete original suite
and independently qualified public checks.

```js
import {assessGoPublicContracts} from '../scripts/fusion-go-public-contracts.mjs';

const verdict = assessGoPublicContracts({
  baseline: originalBaselineRun,
  candidate: originalTestsOnCandidate,
  contracts: [{
    id: 'feature',
    requiredTests: [{package: 'example/project', test: 'TestFeature'}],
    negative: publicChecksOnOriginal,
    reference: publicChecksOnKnownGood,
    candidate: publicChecksOnCandidate,
  }],
});
```

Each run supplies `stdout` from `go test -json` and its integer `exitCode`.
The caller must bind those outputs to the actual source, command and executor.
This helper checks event coverage; it does not authenticate receipts or run code.

A public contract is admitted only when its known-good run passes every required
test and its negative run fails a required test without unrelated failures.
Both runs must execute the same test identities. The negative cannot hide a
failure in an unrelated package with no test events.

Acceptance preserves all original passing identities and exactly the known
original skips, then requires every public contract to pass. Missing identities,
new skips and interrupted streams produce `valid: false`; they must stop the
attempt rather than trigger a purportedly conclusive repair. Malformed streams
raise an input error and likewise must stop the attempt.

A complete failed check produces `valid: true, passed: false`. The caller may
supply bounded public feedback to an explicitly enabled localized repair in
`runGatewayScopedRepair`. Admission, compiler and test corrections share the
configured repair budget. A conclusive compiler rejection is recognized only
when all unaffected original test identities and exact skips are accounted for.
Go may omit dependent packages that emitted no test identities in the baseline;
only a compiler rejection may tolerate those omissions, and reports them as
`unobservedTestlessPackages`. Missing test-bearing packages and unexpected
packages remain invalid. Passing acceptance still requires every original
package.

For complete test results, `assertions` is the original passing-identity count
plus the number of required identities across contracts. These counts include
Go parent/subtest identities, not independent statistical samples. Use the same
expected count in the scoped runner. Known baseline skips are reported separately.

Derive public checks from the issue, original source and public API contracts.
Keep canonical benchmark tests and their failure details out of model feedback.
A different canonical result remains a separate result; public-contract success
must not silently replace a frozen benchmark score.

Prefer a read-only materialized source tree, separate writable temporary/build
paths and a fresh cache for each candidate. Bind the original and contract runs
to the same candidate bytes. Wait for native execution and accounting cleanup
before closing the workspace or reporting the final result.
