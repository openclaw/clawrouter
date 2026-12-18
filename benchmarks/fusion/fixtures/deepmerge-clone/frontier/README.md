# Reviewing a large model's Deepmerge draft

Does a different reviewer help once a strong writer passes the visible checks? Two writers independently implemented the same clone-hook feature. Each writer then received a review from itself in a fresh context and a review from the other model. The original writer revised its draft once per review. [Upstream change](https://github.com/fastify/deepmerge/pull/13)

| Writer | Reviewer | Full path USD | Mixed pairs, value and trace / 600 | Three operands, value / 500 | Three operands, value and trace / 500 | Exact cases rescued / regressed |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| GPT-6.3 Astra | Solo | 0.085904 | 510 | 364 | 324 | — |
| GPT-6.3 Astra | GPT-6.3 Astra | 0.274812 | 514 | 370 | 324 | 8 / 8 |
| GPT-6.3 Astra | GPT-6.1 Sol | 0.213332 | 514 | 370 | 324 | 8 / 8 |
| GPT-6.1 Sol | Solo | 0.019511 | 514 | 370 | 324 | — |
| GPT-6.1 Sol | GPT-6.1 Sol | 0.049883 | 514 | 370 | 324 | 0 / 0 |
| GPT-6.1 Sol | GPT-6.3 Astra | 0.106906 | 514 | 370 | 324 | 0 / 0 |

Both Astra reviews repaired 14 returned values and broke eight. Including callback behavior, each repaired eight and broke eight. All six artifacts passed the public gate, the 52 parent and 59 updated package tests, and the earlier disjoint, compatibility and equal-key checks. A rule that retains the original draft on a public tie would have kept both solos.

Sol solo matched the most expensive path on every **reported aggregate** for about seven percent of its cost. The two solo drafts each satisfied eight exact cases the other missed. Counting a case as successful whenever either draft passed would give 332/500. Returning one artifact for the whole task cannot realize that per-case ceiling.

## Method

The prompt asked for an optional hook for copying nested class instances and Buffers, preservation of existing behavior and source Buffer identity on a same-key collision. Both models received the pinned parent file and produced complete CommonJS source at medium reasoning effort with a 4,096-token output ceiling. Each reviewer saw the identical writer draft, task, original source and outcomes of the same three public checks. It could return up to three findings with counterexamples. The writer received its original draft, public evidence and the assigned findings. Neither model saw held-out data or the upstream patch.

The primary gate takes the revision when it passes all three public checks. A secondary gate keeps the draft when both pass. The 500 held-out cases cross three operand types drawn from five choices, two nesting depths and two hook policies. The oracle compares the output's structure, input identities and callback sequence with the pinned upstream implementation. This measures compatibility on one historical package. Different callback behavior may still satisfy a user's prose request.

The ten unique, completed calls cost $0.539518 at the catalog tariffs applied to returned usage. Path costs include one draft, one review and one revision. The paths share drafts. The same-call controls do not guarantee equal spend. Both models used OpenAI. Earlier attempts with Anthropic and DeepSeek produced no candidate and are excluded from these ten calls.

## Replay

Use the two pinned upstream exports from the [parent fixture](../README.md). Run the existing replay with `--frontier` and optionally provide the TAP dependency directory to verify both package suites. The published line edits reconstruct each recorded candidate using its writer draft or the upstream parent. The replay checks per-case rescues, regressions and solo overlap against the stored results.

The study is motivated by GitHub's original-writer revision approach and JetBrains' finding that different reviewers can both rescue and spoil drafts. [GitHub HydraFusion](https://github.blog/ai-and-ml/github-copilot/project-hydrafusion-frontier-quality-via-multi-model-orchestration/) · [JetBrains cross-provider review](https://blog.jetbrains.com/research/2026/12/multi-code-review/)
