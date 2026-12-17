# Asset propagation: fixed-policy result

The frozen Luna-first policy did not improve this task. Both terminal candidates
passed 11 public probes but failed one of 29 original preservation checks. Neither
candidate is accepted. Fusion was 18.6% more expensive after removing reported
cache effects and 11.7% slower through public selection.

| Arm | Calls | Observed estimate | Cache-neutral estimate | Public | Preservation | Generation + public verification |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sol control | 1 | $0.016474 | $0.014864 | 11/11 | 28/29 | 107.3 s |
| Luna draft, one Luna repair, Sol fallback | 3 | $0.011740 | $0.017634 | 11/11 | 28/29 | 119.9 s |

The observed discount is confounded by cache and arm order. It is not a policy
cost gain. These are client estimates from pinned catalog rates, not invoices.
Elapsed time includes synthetic 30-second deadline probes and excludes subsequent
original-test grading; it is not production request latency.

The [report](../../benchmarks/fusion/asset-propagation-report.json),
[control candidate](../../benchmarks/fusion/candidates/asset-propagation-control.json),
[fusion candidate](../../benchmarks/fusion/candidates/asset-propagation-fusion.json),
and [public probes](../../benchmarks/fusion/probes/asset-propagation/) retain the
outcome. Neither candidate changes production source.

## Fixed comparison

The task is [PR #323](https://github.com/openclaw/clawrouter/pull/323), at source
`c130b15727021498493d541df168141f1d93528f`, with reference
`ebde1ab2f865dc5d4d90dc8b5f8a504dfacbfdef`. Successful asset reads from another valid
runtime may retry within the existing per-asset budget. Missing/malformed proof,
HTTP errors, wrong bytes and transport failures remain fatal. Diagnostics retain
safe path, status and version metadata.

Before inference, the experiment fixed one Sol control call, followed by a Luna
file draft, at most one current-file Luna repair, and one Sol fallback if needed.
Both arms received the same original source, task contract and public probes.
Anchored edits used opt-in indentation completion. The original 29 checks were
withheld from prompts and repair feedback and ran only after candidate selection.

Native qualification checked original and reference preservation, positive and
negative public behavior, complete source copies, dependency hashes, log/receipt
bindings and cleanup. Public fixture defects found during qualification were
corrected before inference: asset filenames follow the existing publication
contract, elapsed bounds do not assume a particular clock, and malformed header
text is excluded from diagnostics. No trial candidate, policy or test was changed
after paid inference began.

## What failed

The first Luna draft was admitted but passed only 1/11 public checks. Its repair
searched for a single-line block that did not exist in the current candidate, so
admission rejected it. Neither indentation completion nor unique relocation could
safely recover that nonexistent search string. The planned Sol fallback then
passed all public checks.

Both Sol-generated terminal candidates failed the original positive fixture using
the symbolic target version `green`. They tightened version handling beyond the
existing successful equality behavior. Independent source review found no P0–P2
issue, but original-test grading still rejected both. This demonstrates why source
review and new behavioral probes do not replace preservation tests.

Total model cost was $0.028214 observed and $0.032498 cache neutral across all four
calls. All 18 qualification/trial containers were verified absent, and the source
snapshot stayed unchanged. Native verification used fake service responses;
inference consists of the four accounted model calls above. No hosted deployment
was performed.

## Reproduce terminal candidates

In a disposable checkout at the source revision with matching dependencies,
materialize the selected artifact's `files` entries. Copy the public probe to
`test/asset-propagation.test.mjs`. The experiment used cached Node 24.22.1 on Linux
ARM64, Git, and `toml-eslint-parser@1.0.3` with a pinned dependency inventory.
Create `.artifacts/` for the original fixture repositories.

```sh
node --check scripts/deploy-console-assets.mjs
node --test test/asset-propagation.test.mjs
node --test test/deploy-console-assets.test.mjs test/deploy-train.test.mjs
```

The first test command has 11 checks; the second has 29. Retain their separate
outcomes. One task is a smoke result, not a general statement about model fusion.
