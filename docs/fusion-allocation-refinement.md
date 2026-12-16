# Allocation-feedback refinement and anchor recovery

One cheap-model refinement reached the upstream reference's allocation counts while preserving the qualified YAML behavior. At the largest measured input it reduced allocations from **7,257 to 5,174 (28.7%)**, with identical output bytes. It came from the cheap-seed control, not the strong-seed arm. This is a concrete development improvement, not evidence that combining stronger and cheaper models beats the cheap-model control.

The original strict-anchor experiment reached its target **0/6** times. A separately frozen replay using existing unique-search relocation recovered one target-reaching candidate. The original result remains unchanged.

[Machine-readable results](fusion-allocation-refinement-results.json) include every outcome, cost and receipt hash. Candidate source, raw responses and native receipts are omitted; this is not a standalone reproduction package. The [allocation benchmark](fusion-yaml-allocation-test.go.txt) is unchanged from the [previous audit](fusion-yaml-allocation-evaluation.md).

## Fixed experiment

The two seeds are the passing direct Sol and direct Luna repairs from repetition 1 of the [planning trial](fusion-planning-evaluation.md). Both started with allocation counts of 142, 856 and 7,257 at 16, 128 and 1,024 additional mapping entries. Each seed received three Luna refinement attempts with the same measured allocation feedback, target counts, public regression, benchmark test and read-only source context. No reference implementation or held-out test content entered the prompts.

All six requests were frozen before dispatch, used an 8,192-token output limit, and completed before grading. Every public selection was saved before full tests ran. Passing artifacts then received allocation measurement. The target required all qualified functional tests, identical output hashes and allocation counts no higher than the reference at every input size: 97, 581 and 5,174. This task was already exposed; these are development samples, not independent held-out problems.

| Mode and seed | Full-suite successes | Allocation-target successes |
| --- | ---: | ---: |
| Strict anchors, Sol seed → Luna | 1/3 | 0/3 |
| Strict anchors, Luna seed → Luna | 2/3 | 0/3 |
| Unique-search replay, Sol seed → Luna | 1/3 | 0/3 |
| Unique-search replay, Luna seed → Luna | 3/3 | 1/3 |

The three strictly admitted artifacts all passed the full suite and reduced allocations by about 28% at the largest input, but stopped at 5,215–5,218 allocations. They missed the fixed target. Three other responses had incorrect line anchors and were rejected before any native test; those are artifact failures, not observed semantic test failures.

## Separate replay

The existing optional relocation rule accepts an exact search block only when it occurs once in the same frozen original file. It does not use fuzzy matching or move code between files. It preserves digest, overlap and native verification checks. The secondary replay applied that rule to all six original responses and verified that every strictly accepted artifact remained byte-identical. No model was called again.

All three rejected responses became admissible. The recovered cheap-seed candidate passed the original and added regressions, including all 91 root-package test/example entry points and 1,022 terminal test events. It matched the reference's allocation profile at every size. Both recovered strong-seed candidates failed compilation and remained rejected. This demonstrates why recovering an artifact must not bypass verification.

The strict experiment used nine native runs. The replay reused those receipts and added five runs: three public checks, one full check and one allocation profile. All saved receipts were audited without re-executing tests. The previously qualified original completion identities and statuses were preserved for every passing functional run.

## Cost and limits

Six new model calls cost **$0.022598**, including the three anchor-rejected responses. The two historical seeds cost $0.013482 together, so the generation cost represented by both seeds and all six refinements is **$0.036080**. Each seed was physically generated once and reused across its three refinements. Per-row chain costs in the JSON include the relevant seed; summing them would count seed generation three times.

The target-reaching candidate's seed plus refinement cost $0.008377 ($0.011276 at cache-neutral input rates). That is an individual sample cost, not the expected cost of a reliable policy. The three cheap-seed refinements together cost $0.011692, and the three strong-seed refinements cost $0.010906, excluding their different historical seed costs. No new source archive, model download or host was needed.

The benchmark counts allocations rather than elapsed time or allocated bytes. It uses a Go 1.27.3 macOS/arm64 host compiler to cross-compile the tests, then runs the binary in the pinned Linux/arm64 image. The results do not establish race-detector, internal-package or whole-repository qualification. Matching the reference on three synthetic sizes does not prove optimality or broader performance equivalence.

## Consequence

Concrete runtime feedback can improve a passing repair, and exact unique-search recovery can prevent a usable response from being lost to a line-number error. Keep these as opt-in, verifier-bound mechanisms. This experiment does not justify default routing changes or a stronger-model-first policy: the cheap-seed control produced the only target-reaching result, and that result was identified in a post-hoc replay. A fresh task and fixed end-to-end policy are still needed to establish transfer and reliability.

The opt-in [verified refinement workflow](fusion-verified-refinement.md) provides this selection rule while retaining a verified baseline through rejected or worse candidates.
