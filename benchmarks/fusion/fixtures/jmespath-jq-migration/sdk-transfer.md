# Independent transfer to SDK query migrations

Freeze this protocol before generating predictions. The earlier result used 42 new compliance expressions and 16 CLI examples from one service. Test naturally occurring queries from a different source. Botocore 1.44.12 declares JMESPath expressions in its waiter and pagination configuration. Use each service's latest model version in that release. Compare outputs to jmespath.py 1.1.0 using native jq 1.8.2. Use the existing local 80B Qwen writer and the frozen 80B Qwen and 70B Llama artifacts. A fresh paid API call is unnecessary. [Botocore package](https://pypi.org/project/botocore/1.44.12/) · [SDK data and license](https://github.com/boto/botocore/tree/1.44.12/botocore/data)

**Population.** Extract waiter path, pathAny and pathAll arguments and paginator result keys, output tokens and more-results expressions. Require an operation response shape and a parsed expression different from all 100 previous tasks. Group unique ASTs into single fields, field chains, projections and other expressions. Sample up to 128 single fields and 80 per remaining group. Round-robin across services in deterministic hash order. Reserve two service-disjoint reporting splits. On up to 128 expressions, collect the same informed Qwen request as the previous experiment. Balance that subset across the four strata, spilling unused slots to the remaining strata. Freeze the exact panel, split, control membership and case hashes before opening any prediction.

**Documents.** Generate representative small responses using the SDK's operation output shapes and types. Give the checker four examples. Reserve separate schema-derived responses, structurally perturbed payloads, and distinct, bounded official operation response examples where supplied. Keep these three categories observable. Require variation in reference answers on the synthetic evaluation cases. Reject duplicate public, probe or held inputs within a query. Keep official sample values out of model prompts and public artifacts. This measures response extraction semantics, not a live AWS integration or complete SDK waiter behavior.

**Comparisons.** Measure the shipped compiler caller, its original Qwen compiler alone, and the execution-resolved Llama edit tried first. Include a deterministic zero-inference comparison for bare fields and field chains that checks each traversed object. Compare each as a library alone and with the same informed Qwen fallback. Also ask that Qwen on every query of the matched subset. Each route gets the same raw and code-span interpretations, checks, held evaluation, and frozen response per request. Reproduce the shipped four-document gate and its optional supplemental probes. Primary comparison is strict shipped library plus fallback against strict always-direct on the matched subset. Report all policies, cohort sizes, disjoint service splits, per-query wins and losses, errors among returned filters, abstentions and calls. Distinguish cold library construction from serving costs. A field-only win is insufficient evidence that a second model contributed. Report query-level paired effects against both simpler controls.

**Cost and scope.** Record observed control token counts and model-server durations. Time native execution separately. Off-policy serving costs are replayed from the actual outputs, not end-to-end online latency. Reuse the pre-existing checksummed binary, container, SDK package and installed weights. No routing defaults or model weights change.

The frozen panel has 291 unique queries across 154 services. The service-disjoint splits contain 134 and 157 queries. The 128 matched controls include 39 fields, 38 field chains, 38 projections and 13 other expressions. Across the full panel there are 1,164 public examples and 3,535 reserved responses: 1,746 shape-derived documents, 1,741 structural perturbations and 48 upstream documented outputs. We use small projections of SDK response shapes, not full schema-valid responses. Source package wheel SHA-256 is `d5df4cf868f2c4050999a0e6bc94e0a039017e719f4e27b2a8e87053856787b9`.

**Independence audit.** After freezing and before opening model grades, an input-only review found that removing the synthetic marker from a verification probe often recovers a held drift document with the same expected value. Preserve the registered primary outcome. Recompute every matched route with those near-duplicates excluded from held grading, without changing the delivery decision. Count distinct expression structures after consistently renaming field identifiers, and measure their overlap between service splits. A second service is not necessarily a second syntax pattern.

Before opening either set of native grades, add two component comparisons. Test the parent plus the Llama edit with the separately recovered Llama compiler omitted. Also try deterministic lookup before the unchanged shipped library. Report the identity of selected filters and the marginal gain over lookup plus the same direct fallback. The paired service bootstrap resamples services in this measured panel. It cannot estimate variation across new model draws.

For a transport and timing cross-check, choose two matched queries per syntax stratum by a separate fixed hash order. Run both gates through the actual migration function and the direct verifier. Replay the exact sealed Qwen response only when the actual caller asks for it, recheck the dispatched request hash and validate every returned filter on the reserved documents. Wall-time observations cover native stages on this machine. Adding the recorded Qwen duration gives a replay estimate excluding live queueing.

### Reproduce

The JSON verdicts and score replay need Python 3 and no model, SDK installation or network. From this fixture directory run:

```sh
python3 -B sdk_score.py | cmp - sdk-results.json
```

For native reproduction, set `sdk` to the `botocore/data` directory from the pinned wheel. Set `cache` to the existing query fixture cache containing the checked jq 1.8.2 arm64 binary. Use jmespath.py 1.1.0 and the pinned offline container in `grade.py`. Do not change SDK versions between acquisition and replay. The case manifest covers the selected source expressions, synthetic and official documents, eligibility, split and control membership.

```sh
python3 -B sdk_panel.py "$sdk" | cmp - sdk-panel.json
python3 -B sdk_overlap.py "$sdk" | cmp - sdk-overlap.json
python3 -B sdk_grade.py "$cache" "$sdk" | cmp - sdk-library-grades.json
# The two remaining commands require the sealed local Qwen receipts.
python3 -B sdk_grade.py "$cache" "$sdk" --direct | cmp - sdk-direct-grades.json
python3 -B sdk_caller_check.py "$cache" "$sdk"
```

For a new collection with the pinned local weights, `sdk_direct.py "$cache" "$sdk" --acquire` collects the matched controls. A new draw can differ from the recorded output. The published direct grades include per-case verdicts, output hashes and measured usage. They do not include model responses or SDK example values.

The matched subset intentionally oversamples complex expressions relative to the full SDK panel. Do not project its direct-call savings onto the full panel without workload weights. The replay also reports strict correct deliveries per normalized AST pattern so shared field-chain structures are visible.

For a diagnostic ceiling after grading, count a query if any frozen candidate passing that gate also passed every held response. This hindsight calculation is reported separately from executable caller scores and never selects a filter for the caller.
