# Historical Fusion runtime

The content-addressed workflow snapshot preserves the exact `fusion-verified-workflow.mjs` bytes recorded by twelve historical studies. SHA-256: `ce10ffe437e351229bb3469591a8e7868f49ba23c68ad47c603fa18d9522308d`; source revision: `e3a45e2`.

Those evidence tests hash and replay the snapshot. Their recorded hashes and measurements remain unchanged. Current workflow behavior is covered separately by `test/fusion-verified-workflow.test.mjs`. Changing the current runtime must not rewrite what produced an older result. Other published-module checks continue to read the current source unless a corresponding historical snapshot is explicitly added.

The two challenger replays also use the byte-identical `fusion-review-comparison.mjs` snapshot (`f56eb031c18a47ea48a4c2f5953a298b1fe0d5111e34215cda69b5141770f206`) so its relative workflow import stays inside this historical source tree.

The anchored-edit snapshot under `e032f3e9f25e2533d75f65e5451c4eb67bc63cd4edb767ee50b5ee5af4f1e94f/` preserves the exact bytes used by older import-anchor and repair studies. Source revision: `3c17bfab2e7c31348bdb85fa04b5660b1613ed69`; Git blob: `7f020a48ae483f5097b467181af9e4f2a6f904b1`. It is a hash fixture, not an executable runtime tree. The loader selects it only for that module and exact recorded hash; unknown pins continue to read current source and fail the caller's hash assertion if they differ. Historical result files are unchanged.
