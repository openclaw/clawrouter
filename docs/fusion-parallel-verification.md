# Bounded independent verification

`runRepositoryPool` schedules independent verification tasks on one to three caller-owned execution slots. It returns results in repository order, even when checks finish in a different order. Every task still executes; it does not cache results or skip tests.

```js
import {runRepositoryPool} from '../scripts/fusion-repository-verification-pool.mjs';

const receipts = await runRepositoryPool(
  isolatedWorkspaces,
  repositories,
  async (workspace, repository, index, slotIndex) => {
    return verifyRepository(workspace, repository);
  },
  {signal},
);
```

Each slot runs at most one callback at a time. The arrays are snapshotted before dispatch; their objects remain caller-owned. Supply distinct isolated workspaces when callbacks mutate files, caches or process state. Do not share those workspaces with another active pool. The pool does not create resources, inspect receipt validity or accept candidate files; the caller must validate every receipt and assemble the complete task result.

A thrown or rejected callback stops further queued work. Already-started callbacks are awaited before the pool rejects with the first observed failure. Cancellation also stops queued work and waits for active callbacks. The caller must use bounded callbacks that settle after their native children and cleanup finish. An abort signal alone does not prove a subprocess stopped. Close the workspaces only after the pool settles.

Invalid slot counts, task arrays, callbacks and signals reject before dispatch. One slot preserves serial execution. Additional slots increase peak resource use; give candidate and control arms the same concurrency and warmup rules when measuring performance.

This is an opt-in caller-side utility. It changes no Worker route, verification verdict, retry policy or deployment default.
