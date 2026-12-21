# Confirm a challenger across option orders

For a disagreement between two models, put the trusted incumbent first and the challenger second in `suggestions`. A local Llama 3.3 70B judge ranks all four choices privately. If it ranks the incumbent first among the proposed pair, keep that answer. Otherwise reverse the four options and map the new ballot back to the original letters. A challenger must win both comparisons. An incomplete ballot keeps the incumbent.

```sh
printf '%s\n' '{"question":"Which is a primary color of light?","options":["red","yellow","brown","black"],"suggestions":["B","A"]}' |
  python3 -B rank.py --confirm-challenger
```

The response contains the original answer letter, the consumed calls with their token usage and whether the options were marked position-dependent. Use this mode for options that can change order without changing meaning. Set `"position_dependent": true` for questions where they cannot; the CLI returns the incumbent without a judge call. It also recognizes common references such as “both of the first two choices.” The judge never sees the suggestions. Two distinct valid proposed letters are required.

## Discovery and transfer design

On the original sample of 35 archived Claude 3.5 Sonnet and GPT-4o disagreements from the four confirmation subjects, the rule scored 25/35. Keeping Claude scored 20 and keeping GPT scored 10. Replaying the original 70B native receipts gave five rescues and zero harms against Claude (two-sided paired p = 0.0625), 51 judge calls and 10,251 judge tokens. The single private ballot also scored 20. This is a retrospective rule on an outcome-known sample. [Earlier adjudication study](README.md)

For transfer, exclude those 35 question IDs from all 692 eligible questions across the four confirmation subjects. Retain every remaining question, including questions where the two workers agreed on a wrong answer. Use the archived workers' common answer on agreement. On each of their remaining 60 disagreements, apply the frozen decision rule with the same Llama prompt, seed, schema and native settings as discovery. Check all 160 source objects and exact archived request parity. Both the native and reversed ballots are independent of the proposed letters. The four option texts must be position-independent; the candidates were checked before scoring. The held-out population includes 657 questions.

In a secondary cost comparison, read the archived Llama 3.1 8B answer for every question alongside Claude. If 8B agrees with Claude, skip GPT and the local judge. Otherwise obtain GPT, and resolve disagreement as above. Charge the extra 8B calls. Compare with returning GPT directly after those same 8B disagreements. Local judge tokens come from native receipts. Archived provider counts are logical calls. This comparison uses historical public model outputs and does not establish current API prices.

Use Python 3.11 or newer for the transfer journal.

```sh
python3 -B replay.py
python3 -B confirmation_transfer.py acquire HELM_CACHE confirmation.jsonl
python3 -B confirmation_transfer.py replay HELM_CACHE confirmation.jsonl --expect-sha256 JOURNAL_DIGEST
```

## Held-out result

| Decision | Correct / 60 disagreements | Correct / 657 total |
| --- | ---: | ---: |
| Claude 3.5 Sonnet | 35 | 595 |
| GPT-4o | 21 | 581 |
| Archived Llama 3.1 405B | 27 | 556 |
| Choose the higher proposal on the first 70B ballot | 28 | 588 |
| Require both ballot orders to replace Claude | 28 | 588 |

The early positive result did not transfer. The two-order rule changed 18 answers, rescuing five and spoiling twelve. One switch exchanged two incorrect answers. Its net loss was seven questions (two-sided paired p = 0.143). Claude and GPT agreed on 597 questions and were jointly wrong on 37 of those. On four other questions both disagreed and neither proposal was correct. All 60 disagreement questions were eligible for reversal. The judge made 60 first calls and 29 second calls, with one invalid ballot. The two orderings produced the same aggregate accuracy as using the first ballot alone. [Subject breakdown and receipt digest](confirmation-transfer-results.json)

With the 8B gate, the policy scored 590/657, with three rescues and eight regressions versus Claude. It used 657 Claude calls, 657 additional 8B calls, 285 GPT calls and 68 local judge calls (14,341 judge tokens). Ungated confirmation used 657 calls to each frontier and 89 judge calls (19,004 judge tokens). The gate saved 372 GPT calls while adding 657 8B calls. Handing the gated cases to GPT without a judge scored 586. The strongest fixed worker on this panel was Claude.

All 60 CLI decisions and the complete population score were verified against the native receipts. The new local journal digest is `51195bdb3cadd54e73d914680999be95e24061a906be996ef7cd47c6b7be407f`. Use the confirmation option to reproduce or compare policies. The held-out evidence favors the incumbent on these questions.
