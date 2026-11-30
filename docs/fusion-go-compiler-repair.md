# Candidate repair for Go redeclarations

`repairGoRedeclaration` from `scripts/fusion-go-compiler-repair.mjs` proposes a
local correction for a narrow compiler error: a single variable redeclared
with `:=` when the compiler reports no new variables on its left side.

The caller supplies candidate files, permitted production edit paths and
compiler diagnostics. The helper checks the exact byte column, changes only
the indicated `:=` to `=`, and returns new files, edited locations and before /
after SHA-256 hashes. It does not mutate input files or execute code.

It returns `null` for unsupported diagnostics, test files, foreign paths,
stale locations, multiple variables or inline statements. It also bounds the
diagnostic size and number of proposed changes. A proposed candidate is not a
successful repair: compile it and rerun the same public validation before
accepting it. Keep final withheld grading separate from repair feedback.

```js
import { repairGoRedeclaration } from './scripts/fusion-go-compiler-repair.mjs';

const candidate = repairGoRedeclaration({ files, editPaths, diagnostics });
if (candidate) {
  // Evaluate candidate.files with the existing compiler and public checks.
  // Record candidate.edits and candidate.provenance with that evaluation.
}
```

This opt-in research helper does not change production routing or enable an
automatic code-editing workflow. Its purpose is to test whether a small,
compiler-directed correction can avoid an additional model call. Any cost or
quality claim needs an actual evaluation, including failed proposals.

## Native development replay

Three saved rejected drafts from the numeric-ID study were recompiled and
reproduced the original error. This helper proposed one token correction per
draft. Each corrected candidate passed the original 25 public and 26 combined
native test events without another model call. The three drafts contain two
distinct source artifacts; these are not three independent tasks.

This is post-hoc evidence on one exposed historical task. It does not replace
the original paid outcomes, establish prospective savings, or enable production
repair. The replay uses the same pinned Go compiler and network-disabled Linux
sandbox as the study. The private receipt is pinned below; its hash alone does
not make the replay independently reproducible.

- Source outcome SHA-256: `5caa16bb7f12ec659dbd1eb9f8df48bfef25fbf45eac77d2d321ac3c7460bdd8`
- Replay receipt SHA-256: `48d65eff5196d7adc86d506b81fc492264a012ec438307e3ab78de1ef88db224`
