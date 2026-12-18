# Choose between two candidate patches with a frontier judge

Give a judge the issue and two anonymous patches twice, reversing the order on the second request. Accept the peer patch only if both judgments select it. Keep the primary patch on disagreement or abstention. A ballot names the displayed slot, so two votes for A select different candidates when the order reverses.

```sh
python3 patch_ballots.py select primary B A
python3 patch_ballots.py replay
python3 patch_ballots.py scope
```

The first command prints `peer`. The replay maps the saved votes back to patch identities and matches each candidate’s UTF-8 SHA-256 to its archived grade before scoring. The scope command reconstructs the result on the full eligible list from invariant grades and the verdicts on every pair where the choice mattered. Both commands run locally without a provider.

## Request a second vote only when it can change the selection

After the first judgment, run `python3 patch_ballots.py next primary A` if the primary was displayed as A and the judge chose A. It prints `primary`, which is final. A vote for the peer prints `reverse`. In that case, swap the two patches, ask the same judge again and pass both votes to `select`. An abstention on the first call also keeps the primary.

Python callers can use `judge_pair(primary_patch, peer_patch, first_a="primary", judge=vote)`. The callback receives the two patches in display order and returns `A`, `B` or `abstain`. It should use the same issue and fresh judge context for each invocation. The helper returns the selected identity. It waits for the first vote before deciding whether to dispatch the second. Experiments measuring order sensitivity still need both votes.

On the 30 recorded comparisons, conditional dispatch would have used **45 of 60 judge calls** and selected the same patch on every pair. At the recorded tariffs those calls total **$2.797968**, compared with $3.729168 for both orders. On the nine discordances in the 38-issue replay it would have used 14 of 18 calls, costing $1.084516 versus $1.409392. The 29 other pairs in that scope have no recorded judge costs. All estimates concern the judge only. A caller previously dispatching the two votes in parallel must wait for two sequential responses on a peer-first verdict.

## Study design

The candidates are real submitted patches from Nebius’s July SWE-rebench trajectories, on the same `swelike` scaffold. Every primary is Claude Opus 5 draw 0. In the mixed arm the peer is GPT-5.6 Sol draw 1. In the same-model control it is Opus draw 1. Neither the issue grades nor the original worker names entered a judge prompt. [Nebius dataset and license](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard-trajectories/blob/ed7fa382d5a6bbdd1524a0fde184f76fc88982e8/README.md)

GPT-6.3 Astra received two fresh calls per pair with medium reasoning effort, a 1,536-token completion limit and a structured choice of A, B or abstain. Both calls received the same issue description and verbatim candidate diffs. The first displayed candidate alternated by issue, and the second call reversed that order. There was no repository checkout or test execution available to the judge. This measures selection among already generated patches. [Research on presentation order in LLM evaluation](https://aclanthology.org/2024.acl-long.511/)

The UI pilot started with 11 issues from six UI repositories. We selected ordinary UI behavior changes with distinct, nonempty candidates and at most 22,000 combined UTF-8 bytes of issue text and patches. Within each repository the lowest SHA-256 of the issue ID took precedence among eligible issues. Three Marimo issues concerned the compiler, runtime or file watcher. Five issues from five repositories qualified for the pilot.

The replication applied the frozen judge to eight different repositories containing compiler, formatter, linter or language-service issues. Its system prompt still described a “UI issue.” Each primary faced both peers in opposite orders, giving both arms identical judge-call counts. The frozen list covered 24 issues in 11 repositories. Within the size and eligibility limits, we took at most one issue per repository in issue-ID hash order and stopped at eight. Scores were read after the ballots were sealed in each study. Previously inspected aggregate outcomes existed for the larger July Opus and Sol cohort.

The UI repository list was facebook/lexical, marimo-team/marimo, mui/base-ui, react-hook-form/react-hook-form, ueberdosis/tiptap and vuejs/core. The replication list was astral-sh/ruff, fallow-rs/fallow, gleam-lang/gleam, ivov/lisette, ludo-technologies/pyscn, microsoft/typescript-go, openrewrite/rewrite, oxc-project/oxc, PerryTS/perry, rust-lang/rust-analyzer and ubugeeei-prod/vize. The pilot used the shared issue-description text when the archived prompts differed by a trailing interface note. The replication took the primary worker’s issue description.

## Diagnostic on pairs with different grades

The first two studies selected issues before considering whether the candidates had different outcomes. In a separate diagnostic, we excluded their 13 issues and screened 98 remaining issues. Seventy had distinct nonempty patches within the same input-size limit. We admitted 38 ordinary application, language-tooling and data-handling issues by inspecting the public issue and candidate scope before checking for disagreement. All 38 eligible IDs are in the [frozen scope list](frontier-diagnostic-scope.txt). For these, a preparation routine could read only whether the two grades differed when choosing the panel. Nine pairs differed across eight repositories. We took the lowest issue hash in each of those repositories. The judge saw the same issue-and-diffs prompt as in the pilot, with no grade or indication that the pair was discordant. This evaluation estimates how well the judge chose among these eight informative pairs. Its selection rate cannot be applied to an unfiltered workload.

## Recorded results

| Panel | Issues | Opus primary | Peer alone | First order | Reverse order | Two-order rule | Best available | Judge calls | Judge cost estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| UI, GPT peer | 5 | 4 | 3 | 4 | 5 | 5 | 5 | 10 | $0.4330 |
| Compiler, GPT peer | 8 | 6 | 6 | 6 | 6 | 6 | 6 | 16 | $0.8925 |
| Compiler, second Opus | 8 | 6 | 6 | 6 | 6 | 6 | 6 | 16 | $0.9943 |
| Discordant pairs, GPT peer | 8 | 4 | 4 | 7 | 6 | 7 | 8 | 16 | $1.1971 |

The UI rule switched on two issues. It rescued the React Hook Form reset case and preserved the other four outcomes. On the Lexical case the first presentation favored the failing patch. Reversing the order changed the judgment and the fallback kept the passing primary.

On every compiler issue, all three drafts shared the same grade. The judge agreed with its reversed verdict on seven of eight pairs in each arm. Switching changed no scores. The two compiler arms share eight primary generations, giving 24 distinct candidate attempts and 32 judge calls there.

On the discordance panel the judge agreed across orders on five issues. It promoted three passing peers and kept every passing primary, for three rescues and zero regressions. Two of the eight repositories also appeared in the earlier studies, on different issues. The first presentation alone also scored seven. These controls leave the incremental benefit of paying for a second verdict unresolved.

## Full 38-issue replay

After the initial diagnostic, one eligible discordant pair remained because another issue represented its repository. Two fresh verdicts on that Marimo SQL notebook case kept the passing Opus patch. The prompt, ordering rule, judge and fallback were unchanged. The missing pair's grade direction was inferable from the prior aggregate, and the judge saw only the issue and anonymous patches.

On the frozen 38 eligible issues, 25 of the 29 grade-invariant pairs passed. The rule chose the passing patch on eight of the nine discordant pairs. That gives **33/38**, versus **30/38 for Opus** and **29/38 for Sol**, with three rescues and zero regressions relative to Opus. The best available candidate passed on 34/38. This is a retrospective result on the listed issues. Grade agreement makes 29 selections immaterial to accuracy. The 18 decisions on the nine discordant pairs cost an estimated $1.409392. An online router would need to buy both candidate generations and identify when to judge, so this figure is only the evaluation's marginal judge cost.

Across all phases there were 60 fresh judge calls and 52 distinct archived candidate attempts for the 22 issues actually judged in 19 repositories. The judge cost estimates sum to $3.729168 from observed token usage at the gateway catalog rates. Candidate charges were absent in this archive. End-to-end cost and a direct Astra coding-agent baseline remain unmeasured. No production traffic or default router was changed.
