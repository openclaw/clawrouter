# Compiler-guided recovery of a cheap repair

On one previously exposed Go task, a strong draft followed by cheap, scoped
compiler corrections reached the same qualification as a strong-model repair
for less inference spend. This is a development result, not a held-out benchmark
or a recommendation to change default routing.

## Measured result

Both paths start from the same saved draft and include its $0.142484 selected
prefix cost. The cheap path includes its initial failed repair, not just the
successful corrections. Costs are client estimates in USD from observed gateway usage and pinned
catalog rates; invoice-settled charges are not evidenced.

| Selected path | Repair cost | Including shared prefix | Qualification |
| --- | ---: | ---: | --- |
| Sol repair | $0.133196 | $0.275680 | 15 public + 6 original checks |
| Luna repair, then two scoped compiler corrections | $0.019109 | $0.161593 | 15 public + 6 original checks |

The reduction is $0.114087: **85.7% of repair spend**, or **41.4% including the
shared prefix**. Both also pass two healthy-path diagnostics and an independent
source review. The diagnostic checks are separate from the 21 acceptance checks.

The initial Luna repair cost $0.007254 and failed compilation. Its first scoped
correction cost $0.005721; the second cost $0.006134. The strong repair and all
three cheap calls are retained in the accounting. Earlier exploratory runs are
excluded from both selected-path totals; these figures do not measure the cost
of discovering the workflow.

## Task and qualification

The task derives from [grpc/grpc-go issue 2102](https://github.com/grpc/grpc-go/issues/2102)
at `aa4eae656c8137762f4cb0065e80178b77acf2dc` (`grpc__grpc-go-2951`). The development
contract explicitly adds `resolver.ClientConn.ReportError(error)` and excludes
DNS integration. It is an amended task, not a complete upstream compatibility
claim. A wider metadata audit found earlier exposure; it is not unseen.

The public checks cover first-resolution errors, pick-first and round-robin,
READY/CONNECTING behavior, cancellation, close, wait-for-ready recovery, and
service-config-only updates preserving a resolver error. Six selected original
tests check compatibility. A frozen Go 1.23.5 Linux ARM64 toolchain and cached
modules run in serial containers with networking disabled, two CPUs and 2 GiB.

Qualification itself needed correction before this comparison:

- An older wait-for-ready probe required an internal error picker. It was
  replaced with an RPC-level blocking/recovery check. The old failures are not
  evidence of incorrect model behavior.
- Two service-config regression checks were added after observing that a strong
  draft cleared errors during config-only updates. The strong draft passed
  13/15; a handwritten positive witness passed 15/15. That witness was never
  included in model prompts.
- Acceptance still requires source review: passing these finite checks does not
  prove all asynchronous schedules or full upstream behavior.

## Recovery mechanism

The initial cheap candidate had two compiler defects: redeclaring an existing
variable with `:=`, and changing a method to require an argument absent from
existing test callers. Its intended address-versus-config distinction was useful,
so recovery kept the saved candidate instead of paying for another draft.

The existing scoped repair API resumed all eight saved editable files with
digest checks. Compiler feedback selected one editable file per round; other
candidate files stayed read-only. The first correction fixed the redeclaration.
Fresh compilation then exposed the incompatible method signature. A unique
declaration lookup mapped those read-only test callers to the editable method;
the second correction restored compatibility using an optional argument.

The caller supplied routing hints. They did not certify correctness or authorize
editing test files. Unrecognized or ambiguous locations yielded no hint. Native
compilation and all acceptance tests remained authoritative after each candidate.
Compiler stderr was retained ahead of verbose package output so the useful error
was not lost from the bounded feedback.

The relevant API settings were:

```js
{
  initialStrategy: 'scoped',
  initialOnly: true,
  resumeInitialCandidate: { files: savedFiles, expectedDigests: savedDigests },
  workerRepairSource: 'candidate',
  repairWorkerOnCompileFailure: true,
  maxWorkerRepairs: 1,
  maxWorkerRepairRounds: 2,
  requireCompilerVerification: true,
  expectedTests: 21,
  maxCompletionTokens: 2048,
}
```

The adapter used `openai/gpt-6-luna` with medium reasoning for corrections and
`openai/gpt-6.1-sol` with medium reasoning for the observed strong repair. Runtime
source was pinned at `11dda4f406df1285cd8219bbdd958e61f805177f`.

A cumulative new-spend/reservation cap of 125941 microdollars was chosen before
the two corrections: `133196 - 7254 - 1`. This guarantees that even the initial
failed cheap repair plus the allowed recovery remains strictly below the
observed strong repair cost. Per-call quotation and reservation still apply;
the two-call ceiling does not guarantee that a second call can fit. The cached
initial compiler failure was reused; five new native runs completed and were
retired. No new model download, VM or GPU allocation was used.

## Follow-up and limits

### Follow-up: three fresh cheap draws

After freezing the first recovery policy, three additional Luna calls used
byte-identical input to the earlier cheap direct repair. Each had one call,
2,048 output tokens and medium effort, with no fallback or manual correction
inside that direct-draw trial.

| Draw | Direct outcome | Estimated cost |
| --- | --- | ---: |
| 1 | Truncated response; rejected | $0.007483 |
| 2 | Nonunique source anchor; rejected | $0.001443 |
| 3 | Admitted candidate; compilation failed | $0.001237 |

Direct repair qualified **0/3**. A subsequent recovery of the only admitted
candidate used the unchanged compiler-routing policy and one Luna correction
at $0.006190. It passed all 21 acceptance checks, two healthy diagnostics, and
independent source review. Recovery's four native runs completed and were
retired, in addition to one compile run from the direct-draw trial.

Counting **all three failed draws**, the batch plus recovery cost $0.016353,
or $0.158837 with the shared prefix. Against the same $0.133196 strong repair
($0.275680 with prefix), that is 87.7% less repair spend and 42.4% less including
the prefix. The separate follow-up adds $0.016353 of estimated research spend;
it does not replace the earlier trial's charges or outcomes.

This is evidence that the saved-candidate mechanism can recover another sampled
draft. It is also evidence against assuming that a cheap direct repair is
reliable on this task. The direct-draw trial was fixed in advance; choosing to
recover its only admitted candidate happened afterward. The combined pipeline
was not a prospectively randomized comparison. All runs still concern the same
exposed task, not new tasks or an unseen benchmark.

### Remaining limits

The two paths share a seed, but this is not a randomized comparison: routing and
feedback were improved after the cheap failure was inspected. Prices and cache
state are observed, not controlled; latency was not measured. Both candidate
implementations passed source review, but they are not identical patches.

The useful finding is narrower than general fusion superiority: **a valuable
draft can survive cheap compiler mistakes, and bounded recovery can cost less
than a strong repair**. Freeze this policy before testing additional tasks;
include failed cheap attempts, retries and escalation in every cost comparison.
Keep a direct cheap baseline and a direct strong baseline. Do not promote the
policy from this one case.

[Machine-readable results](compiler-recovery-results.json) record integer costs,
qualification counts, bounds and hashes of local evidence. Raw gateway receipts
and source artifacts are retained locally and are not bundled here, so the
published summary alone is not an independently replayable execution package.
