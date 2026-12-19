# Who owns a directly constructed fake filesystem?

A pyfakefs user returned a `FakeOsModule` from setup and let the local `FakeFilesystem` variable go out of scope. Even joining two path components raised a bare assertion. The observed message was empty. The traceback identified a weak-reference property on the path adapter and the wrapper that read it. The message-based Python locator abstained on a snapshot of 16 package modules and 24 files under `pyfakefs/pytest_tests/`. This was the ninth repository in a previously frozen cohort. [Upstream issue](https://github.com/pytest-dev/pyfakefs/issues/1284) · [Upstream fix](https://github.com/pytest-dev/pyfakefs/pull/1286) · [Cohort](../swe-rebench-frontier-escalation/cohort.json)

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

## What was inside the rejected response?

After release grading, we removed the single Markdown fence from the saved DeepSeek response and passed its four edits through the original source-range validator. The [response and reconstructed patch](posthoc-peer.json) are available for replay. The patch passed 28/28 released targets on both operating systems, 12/16 original public checks and 5/8 adjacent checks. All four collection checks still found a reachable filesystem. The open, IO and shutil standalone cases still failed. This replay used the original response and no additional model call. The registered selector scored the delivered fallback as shown in the table.

Apply the patch to a separate checkout of the pinned parent to reproduce the offline audit. Both probe scripts print case-level expected and actual values. Run the released module as described below for the native grade.

```sh
python3 -c 'import json, sys; sys.stdout.write(json.load(open("posthoc-peer.json"))["patch"])' | git -C "$PYFAKEFS_CHECKOUT" apply -
python3 -B ownership_probe.py "$PYFAKEFS_CHECKOUT"
python3 -B adapter_probe.py "$PYFAKEFS_CHECKOUT"
```

## Replay

`python3 -B replay.py` reconstructs the choice from the original public checks and prints both platform scores. `python3 -B -m unittest discover` checks the stored evidence with the standard library. In a fresh checkout of [the pinned parent](https://github.com/jmcgeheeiv/pyfakefs/tree/50579559c7957f5350a5d2408e2827b355e1017c), apply an emitted patch and verify the module hashes and all 24 behavior observations.

```sh
python3 -B replay.py --patch trace > candidate.patch
git -C "$PYFAKEFS_CHECKOUT" apply "$PWD/candidate.patch"
python3 -B replay.py --verify trace --checkout "$PYFAKEFS_CHECKOUT"
```

For the reference program apply the dataset row’s `patch`. For the native grade apply its `test_patch`, run `pytest --no-header -rA --tb=line --color=no -p no:cacheprovider pyfakefs/tests/fake_filesystem_vs_real_test.py`, and use the pinned harness’s `parse_log_pytest` scorer. The Linux/arm64 run used CPython 3.12.10 and the macOS run used 3.12.16, both with pytest 9.0.2. [Dataset revision](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39) · [Grader](https://github.com/nebius/SWE-bench-fork/tree/980d0cca8aa4e73f1d9f894e906370bef8c4de8a/swebench/harness) · [pyfakefs license](pyfakefs-LICENSE.txt)

### Replay traceback-based source selection

Run `node traceback-replay.mjs /path/to/pristine/pyfakefs` in this directory. Set `PYTHON` to the Python interpreter for the ownership probe if needed. The replay verifies the 16-module inventory digest, runs the parent, and passes its actual frame records through Fusion's locator and validated worker handoff.

Eight of 16 public checks raised a message-free assertion on the parent. Message search abstained on all eight. With 44 source lines per failure, six traces exposed both of the original Astra edit spans in `fake_path.py`. Reapplying those edits through the line-edit resolver reproduces the recorded patch's module digest. The two OS-only traces localized `fake_os.py`, outside that patch. The eight failures represent two distinct trace shapes. This is a retrospective source-access comparison using an existing writer output. The original full-issue score and inference cost belong to the original run.
