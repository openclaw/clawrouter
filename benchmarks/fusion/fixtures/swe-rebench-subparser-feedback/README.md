# Does more feedback change a nested parser repair?

On SWE-rebench issue 707, two independent models and four feedback-assisted revisions returned the same three-line change, byte for byte. The parser had read the correct values, then instantiated the class at the wrong path. Every model patch prefixed the destination when moving a class argument group into its parent parser. [Issue change record](https://github.com/omni-us/jsonargparse/pull/707) · [Captured model patch](model-patch.json)

Each direct model saw the same public issue, numbered parent source, edit schema and 4,096-token completion ceiling. Four fresh GPT-6.3 Astra sessions received either three public pass/fail flags or the corresponding observed parsed values, object types and key locations. Within each pair, one request also received the two anonymous direct patches. Both drafts passed the public check. Keeping their identical bytes in the two-draft conditions reflects the experiment as run.

| Arm | Marginal catalog USD | Workflow catalog USD |
| --- | ---: | ---: |
| Direct GPT-6.2 Sol | 0.041576 | 0.041576 |
| Direct GPT-6.3 Astra | 0.159984 | 0.159984 |
| Flags only | 0.161824 | 0.363384 |
| Flags and both drafts | 0.167584 | 0.369144 |
| Observed state only | 0.166384 | 0.367944 |
| Observed state and both drafts | 0.172144 | 0.373704 |

Each revision used the public execution results for both donors, so its workflow includes both direct calls. The six unique requests totaled $0.869496 at catalog tariffs. The account recorded six fixed $0.001 charges. These are separate cost measures.

| Source | Public reproduction | Held-out variations | Registered fix | Registered preservation |
| --- | ---: | ---: | ---: | ---: |
| Original parent | 0/1 | 0/12 | 0/1 | 38/38 |
| Published reference | 1/1 | 12/12 | 1/1 | 38/38 |
| Every model arm | 1/1 | 12/12 | 1/1 | 38/38 |

The public issue omitted configuration fragments. The reconstruction supplies the file to the root parser. Both controls missed non-default values on a separate literal child-default-file placement. The twelve variations were fixed before generation and cross three layouts (deeply nested, sibling groups, and a root alongside a child group), two transports and two payloads. They all exercise one issue. Both models came from one provider. This issue offers no opportunity for a selector to improve on either direct model.

## Reproduce the results

Extract the issue row from the pinned Nebius table with PyArrow. The table and issue-derived reproductions use CC BY 4.0. The upstream license for the patch context is included. [Task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet) · [Upstream license](jsonargparse-LICENSE.rst)

```python
import json
import pyarrow.parquet as pq

columns = ["instance_id", "base_commit", "patch", "test_patch", "FAIL_TO_PASS", "PASS_TO_PASS"]
row, = pq.read_table("test-00000-of-00001.parquet", columns=columns,
                     filters=[("instance_id", "=", "omni-us__jsonargparse-707")]).to_pylist()
with open("task.json", "w") as file:
    json.dump(row, file)
```

The cached issue-770 image contains the exact issue-707 parent and Python 3.12.12. The reporter used 3.10.13. From this fixture directory set `TASK_JSON` to the absolute path of the extracted row. Run each of `parent`, `reference` and `model`. The runner checks the reference, grading patch and registered test IDs, then replays against a fresh source archive and reports each grid cell.

```sh
image=swerebench/sweb.eval.x86_64.omni-us_1776_jsonargparse-770@sha256:14f8b2f467cdfad34dac79ab2731a1421b8ec731151a45ac2eb4e17fc89b3330
docker run --rm --pull=never --platform linux/amd64 --network none --read-only \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 --memory 3g --cpus 2 \
  --tmpfs /tmp:rw,nosuid,nodev,size=650m -e HOME=/tmp -e PYTHONDONTWRITEBYTECODE=1 \
  --mount "type=bind,src=$PWD,dst=/fixture,readonly" \
  --mount "type=bind,src=$TASK_JSON,dst=/task.json,readonly" \
  --entrypoint /opt/miniconda3/envs/testbed/bin/python "$image" \
  -B /fixture/replay.py /task.json /testbed model
```
