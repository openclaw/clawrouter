# Complete repair cascade on Go tasks

This prospective comparison uses the existing Kong, repr and TOML development tasks, twice each. It follows the [Node cascade check](fusion-node-repair-cascade.md), where all eight cheap drafts passed and repair never activated. The three Go sources were already exposed in earlier experiments.

The candidate starts with a medium-effort cheap draft, allows one no-reasoning cheap repair after an admitted draft fails public verification, then uses a fresh medium-effort strong fallback if needed. The control uses an independent medium-effort cheap draft and goes directly to fresh strong fallback on failure. Missing artifacts skip repair; provider or verifier exceptions stop the route.

Order is counterbalanced within each source across two blocks. Outputs are not shared between policies. All twelve route selections are fixed before full-suite grading.

| Policy | Full-suite passes | Usage-priced cost | Cache-normalized cost | Total route time |
| --- | ---: | ---: | ---: | ---: |
| Repair before fallback | 5/6 | $0.179626 | $0.258829 | 477.946s |
| Immediate fresh fallback | 4/6 | $0.165324 | $0.278880 | 408.207s |

The predeclared gate **failed**. It requires candidate 6/6 full passes, no quality loss, at least one actual changed-artifact cheap repair rescue, and no higher total cost on either basis or total route time.
Observed ratios: usage-priced cost 1.0865; normalized cost 0.9281; route time 1.1708. Actual repair rescues: 0. Quality losses: 0. There were 4 cheap repair calls and 9 strong fallback calls. All four cheap repairs failed public verification. The extra candidate pass came from an independent TOML draft, so it does not demonstrate a repair benefit. All three failed selections also failed public verification; no public-passing selection failed the full suite.

| Case | Policy | Full suite | Stages | Route time |
| --- | --- | --- | --- | ---: |
| kong-1 | repair-first | pass | draft → draft-repair → strong-fallback | 135.903s |
| kong-1 | fresh-fallback | pass | draft → strong-fallback | 65.344s |
| repr-1 | fresh-fallback | pass | draft → strong-fallback | 101.161s |
| repr-1 | repair-first | pass | draft → draft-repair → strong-fallback | 120.096s |
| toml-1 | repair-first | pass | draft | 23.412s |
| toml-1 | fresh-fallback | fail | draft → strong-fallback | 53.994s |
| kong-2 | fresh-fallback | pass | draft → strong-fallback | 80.349s |
| kong-2 | repair-first | pass | draft → draft-repair → strong-fallback | 93.228s |
| repr-2 | repair-first | fail | draft → draft-repair → strong-fallback | 79.983s |
| repr-2 | fresh-fallback | fail | draft → strong-fallback | 84.088s |
| toml-2 | fresh-fallback | pass | draft | 23.272s |
| toml-2 | repair-first | pass | draft | 25.325s |

A repair counts as a rescue only when an admitted draft failed public verification, the repair changed its source artifact, and the repaired selection passed both public and full tests. Retrying an unparseable answer does not qualify.

Independent draft generations can differ in quality, difficulty and execution time. Pairing prompts and reversing order do not isolate the causal effect of the repair policy. Any aggregate difference includes those variations. This is a small exposed development panel, not production or unseen-source validation.

## Configuration and evidence

The candidate uses the published `runVerifiedWorkflow` cascade with `draftAttempts: 2`, `repairMissingDraft: false`, `fallbackMode: "fresh"`, `fallbackAttempts: 1` and `maxAttempts: 3`. The control uses one draft attempt and two total attempts. The caller selects medium effort for draft/fallback and none for draft-repair. Both policies have an 8,192-token output cap.

- Existing Go source bundles, original public/full contracts, import-anchor recovery, fixture hashes, pinned toolchain and isolated native checks are retained. Tests and dependencies are not edited by model candidates.
- Complete execution: 25 physical model calls and 40 native checks, costing $0.344950. Every actual attempt is included.
- Route time includes generation, verification and caller overhead. Full-suite grading happens afterward; totals are not reconstructed from old component timings.
- Raw response edits, usage, requests and published-controller decisions were independently replayed without further model or native calls.
- No gateway default or deployment change. Earlier experiment gates remain unchanged.
- The separately added `shouldRepairDraft` callback is not enabled in this frozen run; these results do not evaluate diagnostic-gated repair.
- Published workflow revision: `ef51dcbdd9387f548ea8c9f4cd4dc1978ff721a2`.
- Protocol SHA-256: `556e7323894d49daf858b5b46e2fdc7a72cad171042e7694794943342e604770`.
- Result SHA-256: `90d0f1ef7fd8bee626cfd0330eb87abe0f4a48d22c710ef255b6ffe3a0ad1e68`.
- Raw prompts, completions and native receipts remain local. Hashes identify the evidence but do not make the study fully publicly reproducible.
- Costs use provider-reported tokens and pinned standard rates, not independently checked invoices. Normalized costs remove cache-price effects.

The cheap and strong models are [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) and [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), using Responses at the standard tier.
