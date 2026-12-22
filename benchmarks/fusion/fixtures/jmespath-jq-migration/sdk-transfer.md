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

### Results on the independent SDK sample

The 1,334 latest-version service, paginator, waiter and example files in the cached Botocore package matched the size and SHA-256 records in its distribution metadata. All 291 expressions ran against the same frozen compilers. With supplemental checks and no serving model, the shipped library delivered seven correct results and abstained on 284. Lookup alone delivered 208 correct and abstained on 83. Lookup before the library delivered 215 correct and abstained on 76. None of the three returned a filter that failed a held document in this setting. The 215 consisted of all 128 bare fields, all 80 field chains, seven other expressions and zero of the 70 projections. Only the original Qwen compiler supplied any strict shipped-library result. [Opt-in lookup in the migration CLI](https://github.com/openclaw/clawrouter/pull/2429)

With only four public checks, the shipped library delivered 138 correct and 81 wrong. Every wrong delivery failed a drift input and one also failed a shape-derived response. Lookup before the library delivered 218 correct and one wrong. The two policies abstained on 72 each.

### Matched comparison on 128 queries

Correct means every reserved response matched the source. Wrong means the route returned a filter with at least one held failure. Serving calls omit prior construction.

| Gate | Route | Correct | Wrong | Abstained | Qwen calls | Output tokens |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Four examples | Always ask informed Qwen | 48 | 36 | 44 | 128 | 83,496 |
| Four examples | Field lookup → library, abstain on a miss | 87 | 0 | 41 | 0 | 0 |
| Four examples | Field lookup → Qwen | 86 | 8 | 34 | 51 | 64,202 |
| Four examples | Original Qwen compiler → Qwen | 53 | 45 | 30 | 41 | 63,426 |
| Four examples | Shipped compiler library → Qwen | 53 | 45 | 30 | 41 | 63,426 |
| Four examples | Llama edit first → Qwen | 53 | 45 | 30 | 41 | 63,426 |
| Four examples | Field lookup → library → Qwen | 91 | 7 | 30 | 41 | 63,426 |
| Supplemental | Always ask informed Qwen | 2 | 0 | 126 | 128 | 83,496 |
| Supplemental | Field lookup → library, abstain on a miss | 84 | 0 | 44 | 0 | 0 |
| Supplemental | Field lookup → Qwen | 79 | 0 | 49 | 51 | 64,202 |
| Supplemental | Original Qwen compiler → Qwen | 7 | 0 | 121 | 121 | 82,918 |
| Supplemental | Shipped compiler library → Qwen | 7 | 0 | 121 | 121 | 82,918 |
| Supplemental | Llama edit first → Qwen | 7 | 0 | 121 | 121 | 82,918 |
| Supplemental | Field lookup → library → Qwen | 84 | 0 | 44 | 44 | 63,624 |

With supplemental checks, lookup plus the frozen library delivered 84 correct and abstained on 44 using zero serving model calls. The direct fallback consumed 63,624 output tokens on those 44 misses and recovered no additional query. The 84 deliveries were 77 deterministic lookups and seven original Qwen compiler filters. The Llama edit and the independently generated Llama compiler supplied zero. The same total held after excluding marker-equivalent probes. Under four-example verification the fallback gained four correct deliveries but also returned seven wrong answers.


Each paired change below counts the same 128 queries. The 95% intervals resample services 2,000 times, with every observed expression in a sampled service moving together. Neither the fixture nor the interval is a random sample of production traffic.

| Strict comparison | Paired gains | Paired losses | Percentage-point difference | Service bootstrap 95% interval |
| --- | ---: | ---: | ---: | ---: |
| Shipped compiler library → Qwen vs Always ask informed Qwen | 5 | 0 | 3.91 | 0.0 to 9.09 |
| Shipped compiler library → Qwen vs Field lookup → Qwen | 5 | 77 | -56.25 | -75.45 to -39.24 |
| Shipped compiler library → Qwen vs Original Qwen compiler → Qwen | 0 | 0 | 0.0 | 0.0 to 0.0 |
| Parent and Llama edit → Qwen vs Original Qwen compiler → Qwen | 0 | 0 | 0.0 | 0.0 to 0.0 |
| Shipped compiler library → Qwen vs Parent and Llama edit → Qwen | 0 | 0 | 0.0 | 0.0 to 0.0 |
| Field lookup → library → Qwen vs Field lookup → Qwen | 5 | 0 | 3.91 | 0.0 to 9.09 |
| Llama edit first → Qwen vs Shipped compiler library → Qwen | 0 | 0 | 0.0 | 0.0 to 0.0 |

### Service and syntax transfer

| Matched group | Queries | Always Qwen correct | Shipped + Qwen correct | Lookup + library + Qwen correct |
| --- | ---: | ---: | ---: | ---: |
| A | 61 | 2 | 6 | 48 |
| B | 67 | 0 | 1 | 36 |
| chain | 38 | 0 | 0 | 38 |
| field | 39 | 0 | 0 | 39 |
| other | 13 | 2 | 7 | 7 |
| projection | 38 | 0 | 0 | 0 |

With held labels used only for diagnosis, the maximum correct count among strict-gate admissible model outputs was 7 of 128. Adding the deterministic lookup raised this candidate ceiling to 84. For the four-example gate the same ceilings were 53 and 91. These are hindsight limits for this frozen set of outputs.


The 291 expressions collapse to 21 normalized syntax patterns. The two service-disjoint groups share 5 of those patterns. The controls cover 76 services. Only 20 of the 128 have at least one official response in the held set. Most evidence is on generated response variations.

The marker-removal audit excluded 6 shape-derived, 1157 drift and 4 official documents that matched a probe after marker removal and had the same expected output. On the remaining held cases the strict matched counts were 2 correct for direct, 7 for the shipped hybrid and 84 for lookup before the library and fallback. The masks only affect held scoring. Full results include both policies and gates.

### Cost and actual caller checks

The 128 local control requests consumed 75,515 prompt tokens and 83,496 output tokens in 1,631.2 summed model-server seconds. 5 reached the output ceiling. The original library used six construction attempts in the previous study, including one timed-out request. Charging these to the first new matched batch gives 127 calls for the strict shipped hybrid and 50 for lookup before the library and fallback. A deterministic lookup alone has zero construction or serving model calls. There were no additional paid API charges or model downloads.

On eight separately sampled matched queries, every one of the 48 actual caller/verification paths reproduced its replayed availability, call count and full held verdict vector. The 291-query offline library grade took 304.972 seconds. The 128-query native control grade took 23.268 seconds. These are batch grader wall times, distinct from serving latency.

| Strict sampled route (8 queries each) | Serving calls | Timed native seconds | Recorded model seconds | Sum, seconds |
| --- | ---: | ---: | ---: | ---: |
| direct | 8 | 2.69 | 84.53 | 87.22 |
| shipped | 6 | 8.73 | 80.43 | 89.16 |
| lookupFirst | 2 | 5.51 | 78.45 | 83.96 |

Native timings include container startup and verification. The sum combines independently recorded local model durations with observed native time. An end-to-end serving comparison would also include queueing, transport and concurrency.
