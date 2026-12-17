# Sealed Go candidate grading

`fusion-hosted-go.yml` accepts an optional repository path under
`benchmarks/fusion/candidates/`. The candidate driver freezes both source
artifacts before running any evaluator phases. It performs the existing two
source qualification rounds and negative/reference/no-op/broad public controls,
then grades each artifact in three fresh source copies: original suite, public
behavior probe, and canonical tests. All phases reuse the same original-only
seed and isolated hosted runtime. No model endpoint is called by this workflow.

Candidate manifests currently support the GoZero tracing task and its one
editable handler file. Both artifacts must have passed the development public
probe. The whole selection and each file list are hashed. Receipts bind source,
profile, candidate bytes, output, and cleanup. A completed experiment may reject
both artifacts; `complete` does not mean either `accepted`. Acceptance requires
preserving original tests, passing the declared public behavior, and passing all
canonical regressions. Raw output and evaluator source stay out of artifacts.

The included `gozero-pair-v683.json` preserves two independently selected outputs
from the public [GoZero issue 2360](https://github.com/zeromicro/go-zero/issues/2360),
at base `6078bf1a049acc7b95ca2cecef6944269509f88e`, using the
[Multi-SWE-bench dataset](https://huggingface.co/datasets/ByteDance-Seed/Multi-SWE-bench).
The source follows the [upstream GoZero MIT license](gozero-LICENSE.txt); it is evaluation input, not
Clawrouter production code.

The first arm used two Luna attempts rejected for source-anchor mismatches and
then a fresh Sol fallback; the control used Sol directly. Both passed the local
public probe. The first arm cost $0.016266 and took 29.241 seconds; control cost
$0.014646 and took 13.878 seconds. Their shared discovery cost was $0.001402.
This is a negative efficiency result. Hosted acceptance was pending when these
inputs were sealed. No production behavior or default routing changes here.

The prospectively frozen line-range follow-up `gozero-pair-v684.json` changes
only the edit format for both arms on this already exposed task. Two Luna calls
passed the same public probe without fallback for $0.001492; direct Sol passed
for $0.014636. Including the same discovery charge in each arm gives an 82.0%
actual-cost reduction (80.8% using cache-neutral token pricing). Total workflow
latency increased by 19.2%. Original and canonical hosted checks are still
pending: this is a conditional public-probe cost result, not benchmark acceptance
or evidence of generalization.
