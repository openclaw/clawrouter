# Generated probes must not veto the strong fallback

A fresh snapshot-repair comparison failed the development gain gate. Strong-only
solved all three trials; Fusion solved two and cheap-only solved none. One
qualified generated verifier rejected correct repairs, including the strong
fallback. An offline replay of the advisory escalation rule recovered a saved
correct fallback. That replay is diagnostic evidence, not a new benchmark score.

## Frozen comparison

The [Crawlkit change](https://github.com/openclaw/crawlkit/commit/e234f14b1fc34869155aec85464e5eeb76608bd2)
prevents empty snapshot generations from accumulating. Three trials rotated the
order of cheap-only, strong-only and Fusion. Workers used `openai/gpt-6-luna`
and `openai/gpt-6.1-terra`, with at most three attempts per arm.

Each Fusion trial paid for three independent small-model test generators. A
probe qualified only after compiling, completing without skips and failing the
original implementation. At least two qualified probes permitted cheap, cheap,
strong attempts. Otherwise Fusion used three strong attempts. Under the tested
rule, all qualified probes could veto every candidate, including the fallback.

All original test source was preserved. The Linux runtime executed 72 original
test functions; two explicitly declared platform-specific tests were excluded.
Public execution covered unchanged, changed and empty generations. Held-out
execution covered failed and unlisted generations. The visible test body still
contained mode-specific branches: this was held-out execution, not secret tests.
Reference and held-out outcomes were unavailable to generation and selection.
Full evaluation ran only after all nine selections were frozen.

| Arm | Full successes | Actual cost | Normalized cost | Total workflow time |
| --- | ---: | ---: | ---: | ---: |
| Cheap-only | 0/3 | $0.009727 | $0.027387 | 88.49 s |
| Strong-only | 3/3 | $0.049019 | $0.091288 | 57.67 s |
| Fusion | 2/3 | $0.036300 | $0.131113 | 257.94 s |

All 26 calls cost **$0.095046**. Fusion costs include every generator. Normalized
cost removes the price advantage of cached input tokens using the pinned price
schedule; it is not an additional charge. Workflow time includes generation,
verification and repair for that arm; totals are sums over three trials.

The frozen development gate required three Fusion and strong successes, fewer
than three cheap successes, Fusion actual and normalized costs below 80% of
strong-only, and Fusion time no more than twice strong-only. It failed. Lower
actual cost alone does not establish a quality-preserving gain.

## False-veto diagnosis

Trial one's first generator passed the original-failure qualification but
failed the author reference. It also rejected both the second cheap repair and
the strong fallback, which passed the full author suite. The other two trials
lacked a probe quorum and abstained to strong execution; both succeeded.

After observing that failure, an offline diagnostic selected already paid
public-passing fallbacks before grading them. It made five new native executions:
three reference/probe checks and two full-suite checks of rejected candidates.
The resulting saved-output selection passed three of three full evaluations.
The original prospective score remains **2/3**.

A separate replay through the reviewed caller-side workflow exercised advisory
escalation: a rejected cheap draft escalated, and a strong fallback still required
compiler and runtime success. The selected fallback passed. Its saved worker
charges were $0.009554; adding $0.006798 for generators preserves the original
$0.016352 trial charge. There were no new model calls or charges. Replay wall
time measures local control flow and must not be reported as inference latency.

## Limits and disposition

The [machine-readable summary](fusion-advisory-probes.json) includes all call
charges, trial outcomes and receipt hashes. Detailed private receipts are
retained; this summary is not a standalone reproduction bundle. Native
Autoresearch Swarm ledger replay checked all 26 settlements, idempotency and
overspend rejection. It did not run the Swarm scheduler or authenticate a remote
worker, and it does not promote this result to a scientific confirmation.

Keep advisory escalation opt-in. This result supports removing a generated
verifier's ability to veto a runtime-passing strong fallback. It does not show
that the revised policy is cheaper, faster or more accurate on fresh tasks.
No deployment or default-routing change is justified by this study.
