# Does a second writer help Cosmos switch cache modes?

Astronomer Cosmos 1.13 stored two incompatible cache payloads under the same Airflow Variable key. Switching from dbt listing to manifest selectors could raise `KeyError('yaml_selectors')`. Switching back left an unrelated payload in the dbt listing reader. This was repository ten in the frozen SWE-rebench cohort. [Issue](https://github.com/astronomer/astronomer-cosmos/issues/2330) · [Upstream repair](https://github.com/astronomer/astronomer-cosmos/pull/2332) · [Cohort](../swe-rebench-frontier-escalation/cohort.json)

We compared an Astra attempt, an independent Astra retry and DeepSeek V4 Pro. All three received identical messages with the observed failures and 84 editable lines of the same source file. The two Astra requests had identical wire bytes and separate inference receipts. Each writer used native JSON-object output and an 800-token answer limit. Astra used low reasoning effort and DeepSeek used its native non-reasoning mode. These settings left actual costs and internal computation unequal.

The public gate exercised both mode transitions, warm caches and empty caches against real Airflow Variables in fresh SQLite metadata databases. It selected the first program with the highest public score, retaining the parent on a tie with the baseline. We sealed the choice before opening seven held-out outcomes, the release tests or the upstream fix.

| Delivered program | Public checks | Held-out checks | Released fix targets | Preservation | Estimated tariff |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parent | 5/8 | 4/7 | 0/2 | 128/128 | — |
| GPT-6.3 Astra | 8/8 | 7/7 | 2/2 | 128/128 | $0.041024 |
| Fresh GPT-6.3 Astra | 8/8 | 7/7 | 2/2 | 128/128 | $0.010409 |
| DeepSeek V4 Pro | 5/8 | 4/7 | 0/2 | 128/128 | $0.002293 |
| Upstream reference | 8/8 | 7/7 | 2/2 | 128/128 | — |

Both Astra draws generated the **same patch byte for byte**. Both cache readers return an empty dictionary when the required fields are absent. DeepSeek returned a valid empty edit list, delivering the parent. The held-out checks included changing selector definitions, reading metadata-only and partial entries, disabling caching, and exercising the remote-cache code path with a local directory. The released suite and the held-out checks produced the same scores for the selected patch and the upstream reference. All three distinct programs also failed one unregistered integration case, `test_load_via_dbt_ls_without_exclude[project_dir1-28]`. Two other unregistered cases were expected failures.

The client estimated $0.053726 for the three completed calls at catalog tariffs. Gateway usage recorded $0.003000 under its separate fixed policy. The receipts do not show upstream billing. Replaying the existing verified cascade accepted the first patch after eight public checks. Stopping there would reduce the estimated tariff by $0.012702 (23.6%). The direct patch passed the entire public gate, so the preregistered failure-triggered revision arms did not run. A single issue provides no estimate of average savings.

## Replay

From this fixture directory, reproduce the selection and released counts, then exercise the existing cascade with the recorded generation and public verification observations.

```sh
python3 -B replay.py
python3 -B -m unittest discover
node cascade-replay.mjs
```

The source checkout is pinned at [98dc74bd](https://github.com/astronomer/astronomer-cosmos/tree/98dc74bd269ce2ba8fb84fd84b871a657b27bbf8). Emit the selected patch and apply it there using `python3 -B replay.py --patch direct | git -C "$COSMOS_CHECKOUT" apply -`. An empty peer patch means the original checkout is already its delivered program. [Source license](cosmos-LICENSE.txt)

The public and held-out behavior checks used CPython 3.12.16 and Airflow 2.10.5 on macOS. Each invocation needs an empty working directory and a migrated private Airflow database. Before running `airflow db migrate`, set `AIRFLOW_HOME` to the fresh absolute directory, `AIRFLOW_CONFIG="$AIRFLOW_HOME/airflow.cfg"`, `AIRFLOW__DATABASE__SQL_ALCHEMY_CONN="sqlite:///$AIRFLOW_HOME/airflow.db"` and `AIRFLOW__CORE__LOAD_EXAMPLES=False` in the fixture shell. Then run `python -B cache_probe.py "$COSMOS_CHECKOUT" "$SCRATCH" public "$RESULT"`, passing absolute paths. Repeat with a fresh database and scratch directory for `hidden`.

The independent native grade used Linux/arm64, CPython 3.12.10, the [frozen dependencies](native-requirements.txt) and the public dataset’s test patch. It ran the entire `tests/dbt/test_graph.py` module inside a network-isolated container. The dbt client fetched the pinned public dbt_utils 1.1.1 archive from a loopback package registry. Its bytes matched the upstream registry digest. Airflow used an isolated metadata database, a fixture Postgres connection and local profile values. Apply the row's `test_patch` to the candidate checkout. The following commands fetch the public registry inputs and run the same module using a private database, a loopback mirror and the fixture connection settings. Run them in an activated Linux Python environment with the frozen dependencies installed.

```sh
curl -fsSLo "$SCRATCH/index.json" https://hub.getdbt.com/api/v1/index.json
curl -fsSLo "$SCRATCH/package.json" https://hub.getdbt.com/api/v1/dbt-labs/dbt_utils.json
curl -fsSLo "$SCRATCH/dbt-utils.tar.gz" https://codeload.github.com/dbt-labs/dbt-utils/tar.gz/1.1.1
python -B native_grade.py "$COSMOS_CHECKOUT" "$SCRATCH/index.json" "$SCRATCH/package.json" "$SCRATCH/dbt-utils.tar.gz"
```

Score only the row’s registered labels with the pinned `parse_log_pytest` and grading functions. Duplicate delivered programs share the native grade for their identical source. [Dataset revision](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39) · [Grader](https://github.com/nebius/SWE-bench-fork/tree/980d0cca8aa4e73f1d9f894e906370bef8c4de8a/swebench/harness)
