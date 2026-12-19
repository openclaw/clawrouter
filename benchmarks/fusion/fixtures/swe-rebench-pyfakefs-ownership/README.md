# Who owns a directly constructed fake filesystem?

A pyfakefs user returned a `FakeOsModule` from setup and let the local `FakeFilesystem` variable go out of scope. Even joining two path components raised a bare assertion. The observed message was empty. The traceback identified a weak-reference property on the path adapter and the wrapper that read it. The message-based Python locator abstained on the 40-file production snapshot. This was the ninth repository in a previously frozen cohort. [Upstream issue](https://github.com/pytest-dev/pyfakefs/issues/1284) · [Upstream fix](https://github.com/pytest-dev/pyfakefs/pull/1286) · [Cohort](../swe-rebench-frontier-escalation/cohort.json)

We froze 16 public checks before calling the writers. They exercised explicit filesystem references, directly retained OS and path handles, independent filesystems, and collection after dropping the handles. The first Astra request included 22 source lines around the failure and 22 around its caller. A second Astra request exchanged the caller for the public OS adapter’s constructor and ownership property. DeepSeek V4 Pro received the second request’s identical task and source text. The maximum output was 1,000 tokens per call. Astra used low effort and DeepSeek its native non-reasoning mode.

| Program | Public checks | Released targets on Linux | Released targets on macOS | Adjacent adapter checks |
| --- | ---: | ---: | ---: | ---: |
| Parent | 8/16 | 0/28 | 1/28 | 4/8 |
| Astra, traceback | 16/16 | 28/28 | 28/28 | 5/8 |
| Astra, constructor | 16/16 | 28/28 | 28/28 | 5/8 |
| DeepSeek, constructor | 8/16 | 0/28 | 1/28 | 4/8 |
| Upstream reference | 12/16 | 28/28 | 28/28 | 8/8 |

The first candidate passing all 16 public checks was selected before opening the release labels. That was the traceback patch. The constructor patch tied it. DeepSeek wrapped its answer in a code fence, which failed the registered JSON contract. Its delivered program fell back to the parent. Three completed calls cost $0.036268 at catalog tariffs.

All 28 released targets belong to a single real-versus-fake filesystem module. The release has no registered preservation labels. Both Astra patches allowed directly retained OS and path handles to work and the filesystem to be collected in the tested scenarios. In a **post-release** check, the standalone open, IO and shutil adapters still failed after dropping the direct filesystem reference. The reference passed all eight neighboring checks. On the reference version, all four collection checks found a filesystem still reachable after the probe dropped its handles and explicitly ran collection. One check observes two filesystems together. The local probe records that lifetime observation at one point in time.

## Replay

`python3 -B replay.py` reconstructs the choice from the original public checks and prints both platform scores. `python3 -B -m unittest discover` checks the stored evidence with the standard library. In a fresh checkout of [the pinned parent](https://github.com/jmcgeheeiv/pyfakefs/tree/50579559c7957f5350a5d2408e2827b355e1017c), apply an emitted patch and verify the module hashes and all 24 behavior observations.

```sh
python3 -B replay.py --patch trace > candidate.patch
git -C "$PYFAKEFS_CHECKOUT" apply "$PWD/candidate.patch"
python3 -B replay.py --verify trace --checkout "$PYFAKEFS_CHECKOUT"
```

For the reference program apply the dataset row’s `patch`. For the native grade apply its `test_patch`, run `pytest --no-header -rA --tb=line --color=no -p no:cacheprovider pyfakefs/tests/fake_filesystem_vs_real_test.py`, and use the pinned harness’s `parse_log_pytest` scorer. The Linux/arm64 run used CPython 3.12.10 and the macOS run used 3.12.16, both with pytest 9.0.2. [Dataset revision](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39) · [Grader](https://github.com/nebius/SWE-bench-fork/tree/980d0cca8aa4e73f1d9f894e906370bef8c4de8a/swebench/harness) · [pyfakefs license](pyfakefs-LICENSE.txt)
