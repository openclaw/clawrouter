# Returning the checked source from a Fusion repair

A caller-side source repair can deliver its working files as soon as a committed edit passes the caller's public tests. Enable this on single or adaptively routed trajectories whose answer is the source artifact.

```js
import { checkedRepairFilesHash } from '../scripts/fusion-trajectory.mjs';
import { runSingleModelTrajectory } from '../scripts/fusion-trajectory-models.mjs';

const runTests = async (_args, signal) => {
  const files = structuredClone(readWorkingFiles());
  const result = await runPublicTestsOn(files, signal);
  return { ...result, filesHash: checkedRepairFilesHash(files) };
};

const result = await runSingleModelTrajectory({
  ...options,
  tools: [...editTools, { ...testTool, name: 'run_tests', execute: runTests }],
  finalCheckTool: 'run_tests',
  checkedRepairFiles: () => readWorkingFiles(),
});
```

Supply the complete, ordered editable file list as `{path, content}` rows. Compute the digest on the snapshot actually passed to the test runner. The controller checks for a successful `edit_source` or `edit_sources` observation and a passing `run_tests({})` as the last committed action. Scheduled tools run first. If the current file list matches the test digest, `finishReason` is `checked_repair` and `JSON.parse(result.content).files` contains that snapshot. The normal history and call counts include the edit and test. An explicit model final answer goes through the ordinary final check and returns its own content. Check `finishReason` before decoding the source.

A missing digest, a changed snapshot or a snapshot callback returning `null` leaves the next model turn eligible under the usual limits. Invalid file data fails the run. Model-reviewed workflows retain their own completion contract and reject this option. Keep independent held-out or release checks for returned artifacts. A public suite can pass a patch with missing behavior.
