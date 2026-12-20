# Frontier repair retries and caller checks

For latency-sensitive requests on these two historical audio tasks, GPT-6.1 Sol was both faster and more accurate than starting with GPT-6 Luna and escalating. The cascade reduced estimated worker spend by 21.6%. Across all 19 slots, the choice bought that saving at the cost of three repairs and roughly tripled median worker elapsed time. [Paired source and cost evidence](https://github.com/openclaw/clawrouter/pull/2201)

| Policy | Passing deliveries | Worker spend | Native requests | Median worker elapsed |
| --- | ---: | ---: | ---: | ---: |
| Luna | 5/19 | $0.153801 | 206 | 68.2 s |
| Luna, then Sol when needed | 16/19 | $1.305984 | 272 | 102.8 s |
| Sol | 19/19 | $1.666382 | 94 | 33.5 s |

An initial repair that passes every qualified caller check ends the run. An initial failure runs the second worker. A second repair replaces the first when it passes all caller checks, or when it is the only submitted source. The estimate includes failed worker attempts. Elapsed time sums the recorded worker durations for the sequential stages used, including historical tool and grader work. It excludes the new caller checks. No live endpoint latency was measured. At the same expected spend, a fixed single-worker mixture yields 15.66 expected solves. Choosing separate probabilities using hindsight on these two callers yields 16.52.

## Repeating the same worker

Five archived protocols contained two repeats under the same settings. On each protocol, use Luna repeat 0 as the first attempt and repeat 1 as the available second Luna, then reverse them. For a Sol escalation, use the Sol run paired with the initial Luna repeat. The same public rule determines whether to retry and which result to deliver. Each protocol contributes two equally weighted orderings. There are only two distinct issues.

| Policy | Passing deliveries across 10 orderings | Worker spend summed over orderings | Median worker elapsed |
| --- | ---: | ---: | ---: |
| Luna | 1 | $0.080904 | 85.5 s |
| Luna, then independent Luna | 2 | $0.152270 | 171.0 s |
| Luna, then Sol | 7 | $0.782918 | 156.2 s |
| Sol | 10 | $0.872911 | 59.1 s |

Both staged policies requested a second worker in eight orderings. Repeating Luna recovered the second Deepgram ordering. It recovered none of the eight OpenRouter orderings. The Sol cascade saved about nine cents compared with direct Sol on this subset. It delivered three fewer passing results.

| Protocol | Caller | Luna retry solves | Sol escalation solves | Direct Sol solves |
| --- | --- | ---: | ---: | ---: |
| Clarified contract | OpenRouter | 0/2 | 1/2 | 2/2 |
| Correction review, unaffected tasks | OpenRouter | 0/2 | 1/2 | 2/2 |
| Small contract | OpenRouter | 0/2 | 2/2 | 2/2 |
| Small transfer | OpenRouter | 0/2 | 1/2 | 2/2 |
| Independent repairs | Deepgram | 2/2 | 2/2 | 2/2 |

## Transfer to Cohere usage accounting

The same local 79.7B test author received the Cohere task requirements and the existing response and settlement callers. It had no candidate code, hidden grade or sample native response. The workers had already run. We froze the twelve predicted examples before replaying either archived repair against them. On each JSON or delimited terminal SSE example, the runner compared observed input, output and total tokens plus the cost under a synthetic tariff of one micro-unit per billed input token and four per billed output token. [Original two-file repair](https://github.com/openclaw/clawrouter/pull/374)

Only three examples agreed with the fixed revision. For example, Qwen supplied a scalar observed token count of 100, with 100 billed input tokens and 50 billed output tokens. It predicted a charge of 10,000 micro-units. The fixed revision reported unknown observed counts and a charge of 300. All three retained examples also passed on the **broken** revision, including two JSON examples and one SSE example.

The five complete Sol/Luna pairs all passed the three caller checks. Sol solved four, Luna solved two, and the selector recovered nothing. Seven further slots lacked a complete pair. On five of those Sol passed when Luna reached its tool limit, on one Sol exceeded its budget and Luna failed the grader, and on one both workers reached their tool limits. This is a separate historical issue with one generator call and zero new provider charges.

For an issue-specific reproducer, require a demonstrated failure on the broken revision and a pass on the fixed revision. Measure guard checks for previously working behavior separately. Neither reference agreement alone nor a larger model guarantees an informative selection signal. [Benchmark support for supplied reproducers](https://github.com/openclaw/clawrouter/pull/2202)
