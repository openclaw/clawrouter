# Historical Fusion runtime

The content-addressed workflow snapshot preserves the exact `fusion-verified-workflow.mjs` bytes recorded by twelve historical studies. SHA-256: `ce10ffe437e351229bb3469591a8e7868f49ba23c68ad47c603fa18d9522308d`; source revision: `e3a45e2`.

Those evidence tests hash and replay the snapshot. Their recorded hashes and measurements remain unchanged. Current workflow behavior is covered separately by `test/fusion-verified-workflow.test.mjs`. Changing the current runtime must not rewrite what produced an older result. Other published-module checks continue to read the current source unless a corresponding historical snapshot is explicitly added.

The two challenger replays also use the byte-identical `fusion-review-comparison.mjs` snapshot (`f56eb031c18a47ea48a4c2f5953a298b1fe0d5111e34215cda69b5141770f206`) so its relative workflow import stays inside this historical source tree.
