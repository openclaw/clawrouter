# Savings when all three readers are the same checkpoint

Three Qwen 397B attempts had the highest measured retail reward in the newer release, and three Opus 4.5 attempts did best on airline tasks. The [corroborated reader](order.md) can also run those policies. Skipping a third attempt after the second abstains saved **3.09% of Qwen agent tokens on retail** and **12.07% of Opus agent tokens on airline** compared with the existing agreement-only stop. Both returned the identical original transcript on every evaluated assignment.

| Domain | Repeated checkpoint | Earlier → new trajectories | Agent token reduction | Earlier → new recorded cost per 100 decisions |
| --- | --- | ---: | ---: | ---: |
| Retail | Qwen3.5-397B-A17B | 4,668 → 4,488 | 3.09% | Unknown |
| Retail | GPT-5.2 high | 4,840 → 4,696 | 2.58% | $21.34 → $20.86 |
| Retail | Opus 4.5 high | 4,828 → 4,588 | 4.92% | $97.78 → $92.93 |
| Airline | Qwen3.5-397B-A17B | 2,620 → 2,470 | 5.16% | Unknown |
| Airline | GPT-5.2 high | 2,396 → 2,264 | 6.07% | $32.52 → $30.21 |
| Airline | Opus 4.5 high | 2,528 → 2,288 | 12.07% | $108.50 → $95.58 |

Each retail row covers 1,992 rotated decisions and each airline row covers 1,008. Costs sum the archive's agent and simulated-user estimates and normalize by decision count. Qwen's zero-dollar entries leave its agent cost unknown. The earlier rule already stopped on two matching nonempty proposals. The newer rule also stops if the consulted peer supplies no proposal. On the three original paper checkpoints, agent token reductions ranged from 1.19–1.78% in retail and 2.40–6.64% in airline.

Each task has four stored simulations. The replay tries all 24 ordered assignments of three distinct simulations to the reader positions. Using both peer orders then gives the same aggregate calls, turns, and tokens by symmetry. Each order checks its selected source and archived transcript digest against the unconditional rule. The 18,000 assignments across both releases reuse 125 held task IDs; they are not independent interactions. These results measure historical agent work in a simulator. New model calls, live prices and latency are outside the measurement.

```sh
python3 -B benchmarks/fusion/fixtures/tau2-service-trials/order_inputs.py CACHE --repeat-checkpoints |
  node benchmarks/fusion/fixtures/tau2-service-trials/order.mjs
```
