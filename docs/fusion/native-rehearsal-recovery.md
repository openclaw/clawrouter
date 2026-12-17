# Native rehearsal: development recovery

A Luna-only recovery now passes 22 lifecycle checks, 11 unchanged preservation
checks, and independent source review. It required 21 calls across failed and
successful variants. This is a recovered solution on a known task, not a fresh
policy win. Default routing remains unchanged.

| Retained candidate | Calls | Observed estimate | Cache-neutral estimate | Original public + preservation | Expanded public + preservation |
| --- | ---: | ---: | ---: | --- | --- |
| Sol joint control | 1 | $0.055369 | $0.048594 | 18/18 + 11/11 | 20/22 + 11/11 |
| Luna development recovery | 21 | $0.049104 | $0.040769 | Not a frozen comparison | 22/22 + 11/11 |

These are client estimates from pinned catalog prices, not invoices. The recovery
includes every earlier paid branch, including malformed patches and rejected
candidates. Local validation, fixture development and review are unpriced. The
lower model cost does not establish an end-to-end cost or latency advantage.

The [machine-readable report](../../benchmarks/fusion/native-rehearsal-recovery-report.json)
retains stage costs and artifact hashes. The [recovered candidate](../../benchmarks/fusion/candidates/native-rehearsal-recovered.json),
[control](../../benchmarks/fusion/candidates/native-rehearsal-control.json), and
[public probes](../../benchmarks/fusion/probes/native-rehearsal/) do not change
production rehearsal source.

## Task and changing evidence

The task is [PR #1134](https://github.com/openclaw/clawrouter/pull/1134), at source
`52d8239cfe4a9de082b224c682a7c7fa1978c46c`, with reference
`5c8d2012eb7e047ca67e615839b5bc6fdb4b3223`. It adds private, content-free resumed
command diagnostics and coordinates forward/recovery clients without replaying
uncertain work. Models received original source and public requirements, not
reference implementation or original test bodies.

The first comparison used 18 public checks and 11 original preservation checks.
The control passed all 29. Cheap drafts, joint repairs and current-file repairs
improved public scores but initially lost seed diagnostics. Passing the public
checks alone was insufficient: the unchanged tests rejected that regression.

Review corrected two underspecified public checks. Readiness polling may overlap
forward completion; recovery launch must wait for completion. The launcher may
receive arguments alone or a recognized client-script prefix; the command,
direction and version arguments remain exact. Earlier scores retain their
original fixture identity.

Four later probes cover owned-child cleanup, SIGTERM-resistant child escalation,
and forward/recovery overlap turn-start diagnostics. The retained control fails
the two cleanup probes. This expanded check set was not frozen before generation,
so it is diagnostic evidence rather than a new held-out comparison.

## Repairs that survived review

Current-file coordinates preserved earlier edits, but line-range replacements
still duplicated or removed closing braces. Exact-text edits avoided that issue;
some anchors omitted the source line's leading whitespace. Opt-in indentation
completion recovered two such anchors without changing source text or relaxing
hash, overlap or payload checks. A saved-response replay passed 19 public and 11
preservation checks without new model calls.

Source review then found two further defects: SIGTERM alone could leave a child
alive indefinitely, and later overlap operations retained stale stage labels.
Subsequent model repairs added bounded, same-child escalation and stage changes
before readiness, followup, evidence validation and journal saving. The final
candidate passed 22+11 checks and closed the remaining P0–P2 source findings.

The useful implementation result is stronger patch admission and verification.
The next efficacy test must freeze the complete policy and evaluate new tasks;
this iterative recovery must not be counted as that test.

## Reproduce retained candidates

Use a disposable checkout at the source revision with its matching dependencies.
Materialize the selected candidate's `files` entries verbatim. Copy the public
probe directory contents into `test/`, preserving `fixtures/`, and create
`.artifacts/`. The trial used cached Node 24.22.1 on Linux ARM64, disabled network,
and disposable real child processes with mocked RPC/control dependencies.

```sh
node --check scripts/native-rehearsal-client.mjs
node --check scripts/native-rehearsal-actions.mjs
node --check scripts/deploy-native-qualification.mjs
node --no-warnings --loader ./test/loader.mjs --test \
  test/client.test.mjs test/actions.test.mjs
node --no-warnings --experimental-transform-types \
  --loader ./test/canonical-loader.mjs --test \
  test/native-rehearsal-client.test.mjs
```

The first test command has 22 checks; the second runs the 11 original checks.
This does not qualify a hosted deployment or actual native protocol behavior.
