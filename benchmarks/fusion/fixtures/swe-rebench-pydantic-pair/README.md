# What a passing CLI example misses

On the third task in a frozen seven-issue panel, jsonargparse-667, the parent accepts the JSON form of a tagged Pydantic model and rejects the dotted form. Five larger-model repairs made both user invocations work. Every repair also accepted the other valid tag in both forms and rejected an unlisted tag with a relevant parser diagnostic in both forms. The reference passed the single registered fix. All five repairs failed it. All six changes preserved 68/68 registered cases. [Public issue and fix](https://github.com/omni-us/jsonargparse/pull/667)

The two direct workers received the complete issue, the same 16 source windows from the original parent, and its exception locations. All successful edits had to fit those windows. The three subsequent Astra calls saw identical public results from both workers. One received no candidate patches, one saw the direct Astra patch, and one saw the two patches in hash order without model names. No worker saw the registered tests, reference fix or held-out cases. The self-revision returned the same bytes as direct Astra.

| Workflow | Generation legs | Catalog tariff | Public / held CLI | Registered fix / preservation |
| --- | --- | ---: | --- | --- |
| Direct Sol, also the cheap-first outcome | Sol | $0.047771 | 2/2, 4/4 | 0/1, 68/68 |
| Direct Astra | Astra | $0.133964 | 2/2, 4/4 | 0/1, 68/68 |
| Two drafts and Astra revision | Sol + Astra + Astra | $0.327299 | 2/2, 4/4 | 0/1, 68/68 |

Across the five actual calls the catalog tariff was $0.601827. The observed gateway policy charged $0.005. Public results from both workers were also provided to the draft-free and self-revision arms. Their marginal calls cost $0.135464 and $0.139064 respectively. These five arms share one issue and several inputs.

After grading we split the registered scenario into parsing, equality with the expected Namespace, and instantiation. For both tags all five repairs parsed and instantiated the requested class. In every case the intermediate parsed value failed the Namespace comparison. The untouched parent rejected both dotted inputs and the reference passed all phases. This post hoc diagnostic extends PingTask with an attribute from the registered scenario. It measures the specific missed behavior separately from the four prospectively frozen held-out cases.

## Could the original documentation recover the missing behavior?

After inspecting the registered test, we tested the parent documentation as an intervention. Fresh and two-draft Astra contexts received the same earlier source and public feedback, with passages on dataclass-like Pydantic models, Annotated validation and parse/instantiate examples from the frozen parent. Both returned applicable patches. Both passed all six CLI checks and preserved all 68 cases. Both still failed the Namespace comparisons and the registered fix. Their two new calls cost $0.183264 and $0.164684 respectively. This was a post hoc comparison on the same issue. The decision to add documentation was informed by the grade. The source windows and donor patches were fixed earlier.

## What changed when the writer saw actual value types?

The public report defines a standalone `PingTask` class. On the parent, parsing that explicit class produced a `Namespace`; instantiating it then produced a `PingTask`. On both direct repairs, using the original annotated union produced a `PingTask` at both phases for JSON and dotted inputs. Two new Astra requests received these observed type names plus the prior documentation and an explicit request to preserve the two-phase behavior. One saw no patches and the other saw both anonymous direct patches. Both repaired the intermediate type and passed the fix and 68/68 preservation cases. Their marginal tariffs were $0.175904 and $0.192884. In this experiment, acquiring both donors to get their observations costs $0.181735 in either workflow.

Both final repairs passed the two public cases. The frozen held-out classifier scored each at 2/4 because it recognized two specific error formats. The recorded CLI outcomes show that each repair rejected the unlisted tag in both forms, exited with status 2, left stdout empty and named the discriminator and the invalid value. The replay reports the frozen classifier and the observed diagnostics separately. These repairs were generated after the investigators examined the registered test. Both solved the same registered case.

## Does either repair handle another tagged schema?

After all nine generations were sealed, we introduced a second schema with a different discriminator, a branch with two literal tags, and one integer field per class. For each of three tags we tried JSON, dotted tag-first and dotted value-first inputs using both `typing.Union` and `A | B`. A pass requires the expected Namespace after parsing, the expected JSON after dumping, and the right class and contents after re-parsing and instantiating.

| Sealed source | Round trips |
| --- | ---: |
| Untouched parent | 0/18 |
| Reference | 18/18 |
| Five initial arms and two documentation-only arms | 0/18 each |
| Type feedback, draft-free Astra | 6/18 |
| Type feedback, Astra with both donors | 12/18 |

Both type-feedback writers passed JSON and tag-first inputs for all three tags under `typing.Union`. Only the mixed repair also passed those six cases under `A | B`. Neither handled value-first dotted inputs. These six rescues reflect one compatibility difference on one issue. The grid was designed after generation and the same issue informed the feedback. The result needs replication on new tasks before a routing change. [Round-trip checks](round_trip.py)

## Reproduce

Extract the single JSON task row from the pinned public table using Python with PyArrow. The replay verifies the base, public example, reference patch, grading patch and node lists. [Pinned task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet)

```python
import json
import pyarrow.parquet as pq

columns = ["instance_id", "base_commit", "problem_statement", "patch", "test_patch",
           "FAIL_TO_PASS", "PASS_TO_PASS"]
row, = pq.read_table("test-00000-of-00001.parquet", columns=columns,
                     filters=[("instance_id", "=", "omni-us__jsonargparse-667")]).to_pylist()
with open("task.json", "w") as file:
    json.dump(row, file)
```

The pinned issue-770 Linux amd64 image contains the exact issue-667 Git commit `2a4454abfb15172029fba222a69bd3c86164181a`. This replay uses Python 3.12.12 and Pydantic 2.12.5. The public report used Python 3.11.9. Run from this fixture directory with the JSON row at `$TASK_JSON` (an absolute path) and the image available locally.

```sh
image=swerebench/sweb.eval.x86_64.omni-us_1776_jsonargparse-770@sha256:14f8b2f467cdfad34dac79ab2731a1421b8ec731151a45ac2eb4e17fc89b3330
docker run --rm --pull=never --platform linux/amd64 --network none --read-only \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 --memory 4g --cpus 2 \
  --tmpfs /tmp:rw,nosuid,nodev,size=768m -e HOME=/tmp -e PYTHONDONTWRITEBYTECODE=1 \
  --mount "type=bind,src=$PWD,dst=/fixture,readonly" \
  --mount "type=bind,src=$TASK_JSON,dst=/task.json,readonly" \
  --entrypoint /opt/miniconda3/envs/testbed/bin/python "$image" \
  -B /fixture/replay.py /task.json /testbed direct-sol
```


Each candidate gets a fresh archive of the exact source revision. The runner executes the original CLI, four held-out variations and the post hoc parser checks before applying the registered test patch. It resolves four truncated pytest selectors by a unique parameter prefix and two renamed parameter IDs by their original argument and case index. Missing or ambiguous registered cases stop the replay. The extra collected test outside the registry does not enter its 69-case denominator. Candidate patches contain upstream context under the accompanying license.

Use `parent`, `reference`, `direct-sol`, `direct-astra`, `fresh`, `self` `mixed`, `docs-fresh`, `docs-mixed`, `types-fresh` or `types-mixed`. [Candidates](patches.json) · [Replay](replay.py) · [Upstream license](jsonargparse-LICENSE.rst)
