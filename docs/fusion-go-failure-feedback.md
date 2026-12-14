# Compact Go failure feedback

Long passing-test logs can displace a useful failure diagnostic from a
bounded retry prompt. `goFailureFeedback` selects output belonging to failed
tests after validating the complete, explicitly supplied public roster.
Passing tests and package-level output do not consume the diagnostic budget.

The helper supports nested Go tests. Supply every expected terminal identity,
including parents, from the qualified public fixture. A missing, duplicate, or
unexpected test is rejected before output selection. Skips are rejected by
default. Pass intentional skips in `expectedSkippedTests`. Their names must
match both the terminal events and the receipt's `skipped` list in any order.
At least one test must pass or fail. Pass/fail flags and failed-test identities
must match the event stream.

```js
import { goFailureFeedback } from '../scripts/fusion-go-failure-feedback.mjs';

const feedback = goFailureFeedback(publicReceipt, [
  'TestImport', 'TestImport/apple', 'TestImport/discord',
]);
```

This API accepts a public-only execution receipt. It does not infer which
tests are public or project a mixed public/withheld run. Never construct the
expected roster from the candidate's own unvalidated result. Compiler
failures have no complete test receipt and retain their separate diagnostic
path.

`output` defaults to an 8,000-byte UTF-8 tail of failed-test output.
`outputTruncated` reports whether that output exceeded the limit. The limit
is configurable up to 65,536 bytes. Truncation preserves character boundaries;
it does not guarantee that every diagnostic fits. `passed`, `tests`, and
`failed` preserve the validated result independently of output truncation.

## Saved-receipt replay

An offline replay covered 26 valid public receipts from the
[MIME](https://github.com/openclaw/clawrouter/blob/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs/fusion-vcard-mime-study.md) and [contact-import](https://github.com/openclaw/clawrouter/blob/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs/fusion-go-import-study.md)
studies. Eight were failures. Their diagnostic text shrank from 22,173 to
4,509 UTF-8 bytes, a 79.7% reduction. All failure identities were retained,
and no failed-test output exceeded the new limit.
The [replay data](https://github.com/openclaw/clawrouter/blob/f72d83f6cf026abdc86ed4b8e9a74f31b6ea37e6/docs/fusion-go-failure-feedback.json) pins the helper and both
source results and retains each failed receipt's byte counts.

| Study | Valid receipts | Failed receipts | Prior diagnostic bytes | Compact bytes |
| --- | ---: | ---: | ---: | ---: |
| MIME | 16 | 7 | 17,903 | 3,171 |
| Contact import | 10 | 1 | 4,270 | 1,338 |

Two compile-failed contact-import attempts were outside this helper's scope.
This measured text size, not token billing, model repair quality, or end-to-end
latency. No inference was repeated, and routing defaults remain unchanged.

Run the regression tests with:

```sh
node --test test/fusion-go-failure-feedback.test.mjs
```
