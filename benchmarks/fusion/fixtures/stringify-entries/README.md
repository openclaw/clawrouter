# Can a one-file Fusion repair survive browser bundling?

Restricting edits to the ESM wrapper gave Luna two repairs that worked in Node and failed Rollup. When the same brief included the observed Rollup diagnostic, both ESM-only repairs passed the upstream packaging suite. Joint Luna repairs passed in both stages. Mistral Small passed the packaging suite on zero of its eight calls.

The task comes from [safe-stable-stringify’s shared CommonJS and ESM exports](https://github.com/BridgeAR/safe-stable-stringify/pull/72). We assembled a partial integration from upstream source. It uses the implementation, CommonJS entry and package manifests at `c05878fe6ecce712ca3e40ab59af9b682ed2190d`, with the ESM wrapper from parent `8ed2781eca1f9cbcb15b8f686812ebed70efc2cf`. This is a seeded integration exercise. The earlier [semver experiment](../semver-coerce/README.md) started from an actual model-generated repair.

## Matched calls

Each row covers two calls per prompt. A score counts calls passing all four upstream subtests. Cost is the sum of gateway tariff estimates for the two calls, in USD. The per-attempt record also includes token counts and prices with prompt-cache discounts removed.

| Model | Editable entries | Initial passes | Initial cost | With browser feedback | Feedback cost |
| --- | --- | ---: | ---: | ---: | ---: |
| Luna | ESM | 0/2 | $0.001402 | 2/2 | $0.002156 |
| Luna | ESM + CommonJS | 2/2 | $0.001728 | 2/2 | $0.002242 |
| Mistral Small | ESM | 0/2 | $0.002664 | 0/2 | $0.002680 |
| Mistral Small | ESM + CommonJS | 0/2 | $0.002793 | 0/2 | $0.002808 |

The arms received the same source, a 2,048 completion-token limit and one full-file response per call. The CommonJS entry was supplied as read-only source in the ESM-only arm. Both arms always saw the common implementation and package manifests. The two blocks reversed the order of the four model/scope combinations. All 16 calls cost **$0.018473**. They produced 13 distinct wrapper pairs.

The initial brief asked for callable identity, matching named exports, both load orders and separate installed versions. The second stage added the browser requirement and the observed diagnostic that the default export was missing from `wrapper.cjs` under plugin-free Rollup. All calls started from the same integration seed. The feedback followed an observed failure on this task. The second stage measures targeted repair on a known failure. Two repeats per cell and a single package leave the cross-package effect unknown.

## What was graded

- The Node probe checks the callable returned by both public entry points, both upstream load orders, same-version copies, distinct versions, cache eviction and distinct ESM URLs. Both initial ESM-only Luna responses produced the same default import from `../wrapper.cjs`, and passed every Node check.
- The unchanged upstream `test-modules.js` checks entry-point identity, CommonJS re-evaluation, browser bundling with esbuild and Rollup, and TypeScript resolution. Both initial joint Luna repairs used the shared version-specific export and passed all four. Adding browser feedback to the ESM-only prompt yielded the shared-export implementation on both calls.
- Four controls cover the seed, upstream reference, a wrapper that clears the shared export during reload, and a Node-only re-export that fails browser bundling. Every distinct artifact and control was graded, including the visibly rejected outputs. The source and grades are in [results.json](results.json).

## Replay

Use an exported source tree or checkout at the pinned upstream revision. The driver verifies the source-file hashes, makes a fresh temporary directory for each artifact, and checks the observed outcomes against the recorded grades. A successful replay prints both expected passing and expected failing cases and exits zero. The Node replay uses only built-ins.

```sh
node replay.mjs /path/to/pinned/safe-stable-stringify node
```

For the package replay, make the test dependencies available in the upstream checkout or set `NODE_PATH` to a separate installation’s `node_modules`. The measured environment used Node 24.22.1 on Linux arm64, tap 16.3.10, Rollup 3.30.0, esbuild 0.21.5 with its platform binary, and TypeScript 5.9.3. Run this command from the fixture directory.

```sh
node replay.mjs /path/to/pinned/safe-stable-stringify package
```

To test one edited source tree against the Node checks directly, run `node probe.cjs /path/to/candidate extended`. A failing candidate exits nonzero. The experiment exercises the benchmark repair workflow and changes no live routing policy. The upstream wrapper excerpts carry the accompanying MIT license.
