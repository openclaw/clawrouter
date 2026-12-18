# When the browser accepts a patch and the package manager rejects it

On React Hook Form issue 13464, a form displayed its initial value but lost it on submission with `shouldUnregister` enabled. We ran ten archived frontier patches in Chromium with React 18.3.1. Each passed the same two of three submission targets and all three behavior controls. The upstream reference had the same profile. Our reconstructed screen differs from the issue's linked sandbox, which was unavailable. [Upstream repair](https://github.com/react-hook-form/react-hook-form/pull/13464)

A chooser that required a better browser result kept its primary on every tie. On the three pairs that received identical issue text, every Opus primary failed the archive grade and every Sol peer passed. All five same-provider pairs received identical input and contained two failing Opus draws. Two additional mixed pairs had different input because two Sol requests omitted a trailing interface note. These are repeated draws on one issue. The fixture records all ten identities, patch hashes, issue hashes, and decisions. [Pinned public trajectories](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/tree/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8)

## What distinguished these patches?

After opening grades, we tested optional and required registered inputs alongside omitted, empty and nonempty unregistered values. Every patch passed all six cases. Six failed patches also added the same production dependency, `@testing-library/dom@^10.4.1`, without updating the parent lockfile. The four passing patches kept the original manifest. The upstream project installs with pnpm 9.

With a frozen lockfile, pnpm 9.15.9 accepted the parent, upstream reference and four unchanged candidates. It rejected all six changed manifests with `ERR_PNPM_OUTDATED_LOCKFILE`. Removing just the manifest edit from Opus draw 0 restored acceptance. Adding it to Sol draw 1 caused rejection. The archive provides no per-test failure logs, so the reason its grader failed is unknown.

| Equal-input pairs | Draw pairs | Primary solved | Browser selection solved | Retrospective manifest selection solved |
| --- | ---: | ---: | ---: | ---: |
| Opus 5 and GPT-5.6 Sol | 3 | 0 | 0 | 3 |
| Opus 5 and Opus 5 | 5 | 0 | 0 | 0 |

Across 1,100 patches on the other 110 July issues (64 repositories), the same edit occurred zero times. Only four patches changed the root package manifest, each with a lockfile change. This diagnostic made no switches on that panel. Among 268 equal-input mixed pairs there, the primary and selector each solved 167. No production selector is enabled by this fixture.

## Replay

Run `python3 -B replay.py` for the archived paired results. For native validation, supply a local React Hook Form Git repository containing both revisions in `study.json` and the path to pnpm 9.15.9:

```sh
python3 -B replay.py --source "$REACT_HOOK_FORM_REPO" --pnpm "$PNPM_9"
```

The command reconstructs the two distinct manifests, checks their SHA-256 digests and the reference blobs, then runs pnpm offline against a temporary copy of the pinned lockfile. A run without `--source` only replays recorded results. Upstream dependencies, browser binaries and model APIs are unnecessary for the package check.
