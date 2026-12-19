# Learn which agent to use for a known support domain

Choose one model before starting a simulated customer-support episode. On a frozen calibration split, Claude Opus 4.5 high won for airline and telecom, GPT-5.2 high for retail. The same choice won calibration when entire scenarios were separated. The request-time selector receives only the domain name.

| Evaluation | Episodes | Always Opus | Always GPT | Domain route | Mean agent cost vs Opus / vs GPT |
| --- | ---: | ---: | ---: | ---: | --- |
| Held-out task IDs (primary) | 556 | 482 | 475 | 482 | 0.746× / 4.372× |
| Held-out scenarios (exploratory) | 592 | 513 | 515 | 521 | 0.772× / 4.575× |

**Primary split.** Train on 139 tasks and evaluate on 139 distinct tasks. The global calibration winner was GPT by two episodes. Domain routing gained seven passes over GPT (26 paired wins, 19 losses, +1.26 points, stratified task-bootstrap 95% interval −1.26 to +3.96). It tied always using Opus, with 25.36% lower mean archived agent cost. Fixed and routed policies all selected one agent per episode. A simulated episode can include many turns and provider calls. The retrospective best model per domain also scored 482.

| Domain | Evaluation episodes | Opus | GPT | Chosen |
| --- | ---: | ---: | ---: | --- |
| Airline | 100 | 87 | 86 | Opus |
| Retail | 228 | 184 | 184 | GPT |
| Telecom | 228 | 211 | 205 | Opus |

**Scenario overlap.** In telecom, 56 of the 57 held-out task IDs reused an exact calibration user scenario with a different initial state. Airline and retail had no such overlap. After observing this, we repeated the split with entire canonical scenarios assigned together. It left 89 scenarios for calibration (130 tasks) and 90 for evaluation (148 tasks), with zero overlap. The router scored 521/592 versus 515 for GPT, the strongest fixed model on that split (+1.01 points, 95% scenario-cluster interval −1.77 to +3.83). It used 22.80% less archived agent cost than Opus. This sensitivity reuses the same public dataset. Neither interval establishes an accuracy advantage. The benchmark measures historical simulator rewards and the archive's agent-only cost, which excludes user simulation and may differ from current prices.

**Does the domain label add anything beyond buying a mix of the two models?** A post-hoc control sets a fixed Opus probability using calibration costs and ignores the request domain. It projects 479.95 successes at mean cost 0.3880 on the original evaluation (router 482 at 0.3825). On the scenario split it projects 513.66 at 0.3829 (router 521 at 0.4066). Matching the router's *held-out* mean cost exactly yields 479.86 and 513.55 expected successes respectively. The latter comparison uses evaluation costs. Neither control ran additional simulations; these are linear expectations over the fixed-model records.

## Use the router

From the repository root:

```sh
node scripts/fusion-domain-router.mjs fit calibration.json > policy.json
node scripts/fusion-domain-router.mjs route policy.json retail
```

Supply the model IDs in tie-preference order. Each case has a unique ID, a known domain, an equal attempt count for every candidate on that case, and one success count per model in the declared order. For example:

```json
{"models":["agent-a","agent-b"],"cases":[{"id":"case-1","domain":"retail","attempts":4,"successes":[2,3]}]}
```

Training weights cases equally. Effectively tied scores (relative tolerance 1e-12 with a unit floor) prefer the earlier model. A new domain uses the global calibration winner. The CLI accepts a file or standard input via `-`. It returns a model ID and leaves provider calls and admission to the caller. Use domain labels already available to the application. The benchmark does not test a classifier that infers a domain from customer text.

To fit a cost-aware table, supply `maxSuccessRateDrop` in the calibration object and a `meanCosts` array on every case. Costs are mean cost per attempt, in a common unit, in the same order as the model IDs. With a drop of `0.02`, the fitter finds the highest calibration success rate in the domain and picks the cheapest model within two percentage points of it. Costs tied within 1e-12 of the minimum in relative terms favor higher success and then declaration order. A measured zero ties only with another zero. The global fallback uses the same rule on all calibration cases. Omitting the option preserves success-only selection. A value of zero uses cost to break success ties. Missing costs are rejected. Supply a zero only when it represents measured zero cost.

```json
{"models":["agent-a","agent-b"],"maxSuccessRateDrop":0.02,"cases":[{"id":"case-1","domain":"retail","attempts":100,"successes":[90,89],"meanCosts":[0.40,0.08]}]}
```

This example selects `agent-b`. The margin describes past performance; it provides no future quality or spend guarantee. See the [large-model transfer benchmark](TRANSFER.md) for matched, missing-price and unseen-domain results.

## Reproduce

From this directory, run `python3 -m unittest test_score` and `python3 score.py` with Node on PATH. The scorer fits the actual CLI using calibration records only and invokes the route command for the three known domains. Scoring retains all four episode rewards and the archive’s mean agent cost for each model and task. The November 2025 Opus model ID and GPT-5.2 agent used high reasoning with a GPT-5.2 simulated user. Within each domain both models used identical task definitions and non-agent settings. All 2,224 source episodes stopped normally, so recovery on an infrastructure error would never trigger here.

[inputs.json](inputs.json) pins eight decoded files from [Sierra's February submissions](https://github.com/sierra-research/tau2-bench/tree/9daa383b5fe51615248e320759c86a9e100ba5fa/web/leaderboard/public/submissions). To rebuild, save the uncompressed JSON under those filenames and run `python3 build.py /path/to/inputs /path/to/rebuilt.csv`, then compare with [tasks.csv](tasks.csv). The table includes anonymized task and scenario keys, four binary rewards per model, and per-task mean agent costs. The [protocol](protocol.md) distinguishes the frozen task split from the later scenario sensitivity.
