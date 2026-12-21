# When does a second family rescue a 671B model?

DeepSeek-R1 has 671B total parameters with 37B active per token. On the 1,000 everyday questions, its direct answer scored 766 and its reasoning-prompted answer scored 780. Choosing perfectly between those two answers could reach only 850. The existing three-worker policy already scores 856. Changing who gets to offer an answer matters even with a perfect selector. [DeepSeek-R1 report](https://arxiv.org/abs/2501.12948) · [Incumbent policy](AGREEMENTS.md)

## Buy a second answer on one fifth of questions

After the lead answers a batch, rank requests with a missing parsed choice first, then those mentioning multiple allowed labels, then the rest. Break ties by a stable hash. Within each workload, substitute the second model's valid answer on exactly floor(N/5) requests. Compare with the same number of calls on hash-shuffled requests. Both see only the original question. The baseline expectation below averages uniformly over all fixed-size subsets in each workload.

| Lead → second family | Cohort | Lead alone | Fixed hash control | Random expectation | Prioritized | Budget oracle |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| R1 direct → Palmyra 122B reasoning | Science / 998 | 881 | 885 | 889.5 | **911** | 964 |
| R1 direct → Palmyra 122B reasoning | Everyday / 1,000 | 766 | 781 | 781.4 | **814** | 900 |
| Palmyra reasoning → R1 direct | Science / 998 | 922 | 924 | 918.8 | **925** | 964 |
| Palmyra reasoning → R1 direct | Everyday / 1,000 | 842 | 833 | 834.0 | **833** | 900 |

Each direction spends 198 or 200 second calls. When R1 leads on everyday tasks, prioritization rescues 59 and loses 11 versus keeping R1. In reverse it rescues 11 and loses 20. If Palmyra leads and asks R1 **only on abstentions**, it scores 924/998 and 843/1,000 in 1,000 and 1,001 total calls. The incumbent scores 929 and 856. The quota is an offline batch comparison; filling it can overwrite correct answers. The oracle knows the key and may leave quota unused. [All costs, rescues, losses, and pilots](r1-opportunity.json)

## Who can supply the final answer?

Require a direct Mixtral 8x22B witness to confirm a change from direct R1 to reasoning-prompted R1. Without confirmation, retain the direct choice, including an abstention. This scores 912/998 and 809/1,000. Asking Mixtral before buying the second R1 response produces identical answers and saves 361,563 and 334,581 estimated tokens, although it makes more individual calls. If the final choice would be an abstention, the original schedule has already obtained the witness. Delivering its valid answer recovers **12 and 21** additional questions at the identical call and token counts, reaching 924 and 830. A scorer that requires a correct answer counts both a wrong choice and an abstention as errors. Applications that value abstaining would need a different objective.

## Research and scope

GitHub's Rubber Duck gives the author a different-family critic. In Copilot Fusion the controller can choose a direct answer, an escalation, or critique and revision. GitHub's overall result therefore cannot isolate the effect of critique. A controlled December study found that an apparent debate gain over equal-call independent sampling disappeared against private revision. We include two distinct same-model prompts here. They are archived generations, one per prompt, so there is no independent same-prompt stochastic repeat. [Rubber Duck](https://docs.github.com/en/copilot/concepts/agents/copilot-cli/rubber-duck) · [Project HydraFusion](https://github.blog/ai-and-ml/github-copilot/project-hydrafusion-frontier-quality-via-multi-model-orchestration/) · [Controlled debate study](https://arxiv.org/abs/2612.04570)

PBShareRouter studies the predicted benefit of spending a shared premium budget across requests. Our quota experiment isolates one simpler question: does the first answer predict whether another model will help? We do not implement its online multi-user controller. These questions were previously studied. The two policies use recorded answers and estimated tokens. These results establish neither live price nor open-ended agent performance. [Opportunity-aware routing](https://arxiv.org/abs/2612.18560) · [FusionBench release and official key matching](DEFERRED.md)

From this directory, with the existing cache layout:

```sh
uv run --no-project --with duckdb==2.0.1 python r1_opportunity.py "$CACHE"
```
