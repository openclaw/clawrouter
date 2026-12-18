# Frontier repair with a failing repository test

A jsonargparse user supplied two examples for a union of nested dataclasses. On the reported source revision the table configuration worked and the file configuration failed. A model-generated change fixed both examples but broke a previously working optional dictionary configuration. A second model-generated change preserved the dictionary behavior and missed the file case. [Upstream change](https://github.com/omni-us/jsonargparse/pull/839)

The first three single-call attempts received the complete public issue and 7,160 bytes of fixed source excerpts. None produced an applicable patch. Two later arms let a locator choose source from the full 24-module index and let a GPT-6.3 Astra writer replace numbered lines. Both produced applicable patches. The verified edit union used the two user examples to accept both edits. The union retained the first patch’s regression.

We ran the three relevant test files from the **original parent**, before applying the benchmark test patch. That run identified the optional dictionary regression. Three fresh Astra contexts then received the same public issue, original source windows, existing test definition and failure diagnostic. One received no draft, one received the Astra-localized patch and one received both patches. The fresh and two-draft arms independently returned byte-identical diffs. All three revisions passed the two examples, every previously passing parent test and all 54 designated tests.

| Patch or workflow | Public examples / 2 | Previously passing tests / 381 | Registered fix / 1 | Registered preservation / 53 | Catalog USD |
| --- | ---: | ---: | ---: | ---: | ---: |
| Untouched parent | 1 | 381 | 0 | 53 | — |
| Upstream reference | 2 | 381 | 1 | 53 | — |
| Astra locator and Astra writer | 2 | 380 | 1 | 52 | 0.363628 |
| GPT-6.2 Sol locator and Astra writer | 1 | 381 | 0 | 53 | 0.261375 |
| Verified edit union | 2 | 380 | 1 | 52 | 0.625003 |
| Fresh Astra with regression feedback | 2 | 381 | 1 | 53 | +0.179044 |
| Astra self-revision with feedback | 2 | 381 | 1 | 53 | +0.175404 |
| Astra two-draft revision with feedback | 2 | 381 | 1 | 53 | +0.182464 |

All runs retained one inherited skip in the 382 parent cases. The visible regression also occurs among the 53 registered preservation tests. The other 52 preservation checks and the designated fix test were withheld from the revisions. The last three prices cover an additional writer request each. All three used discovery from the earlier locator/writer arms. The three initial unsuccessful requests cost another $0.177362. This is a post hoc comparison on one public issue with two model variants from one provider. It establishes a repair after feedback and no incremental solve from adding the second draft on this issue.

## Run the patches locally

Extract the single JSON task row from the pinned public table using Python with PyArrow. The replay verifies the base, public example, reference patch, grading patch and node lists. [Pinned task table](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/blob/34d5a58864acf91613740a09ec5d205228dcfa39/data/test-00000-of-00001.parquet)

```python
import json
import pyarrow.parquet as pq

columns = ["instance_id", "base_commit", "problem_statement", "patch", "test_patch",
           "FAIL_TO_PASS", "PASS_TO_PASS"]
row, = pq.read_table("test-00000-of-00001.parquet", columns=columns,
                     filters=[("instance_id", "=", "omni-us__jsonargparse-839")]).to_pylist()
with open("task.json", "w") as file:
    json.dump(row, file)
```

We reused the cached issue-770 Linux amd64 environment. It contains the exact issue-839 Git commit `a2c72c1b46af12bbf9998bab330e0e4f62cd5e88` and Python 3.12.12. Parent and reference controls qualified in this alternate image. Run from this fixture directory with the JSON row at `$TASK_JSON` (an absolute path) and the image available locally.

```sh
image=swerebench/sweb.eval.x86_64.omni-us_1776_jsonargparse-770@sha256:14f8b2f467cdfad34dac79ab2731a1421b8ec731151a45ac2eb4e17fc89b3330
docker run --rm --pull=never --platform linux/amd64 --network none --read-only \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 --memory 4g --cpus 2 \
  --tmpfs /tmp:rw,nosuid,nodev,size=768m -e HOME=/tmp -e PYTHONDONTWRITEBYTECODE=1 \
  --mount "type=bind,src=$PWD,dst=/fixture,readonly" \
  --mount "type=bind,src=$TASK_JSON,dst=/task.json,readonly" \
  --entrypoint /opt/miniconda3/envs/testbed/bin/python "$image" \
  -B /fixture/replay.py /task.json /testbed fresh-feedback
```

Replay `parent`, `reference`, `astra-localized`, `sol-localized`, `edit-union`, `fresh-feedback` or `self-feedback`. The two-draft feedback arm uses the same bytes as `fresh-feedback`. Each run reconstructs the original source in a temporary directory. The script executes the user and repository tests first and applies the published benchmark tests last. It reports the visible preservation case separately. The upstream license for patch context is included. [Patch bytes](patches.json) · [Replay](replay.py) · [Upstream license](jsonargparse-LICENSE.rst)
