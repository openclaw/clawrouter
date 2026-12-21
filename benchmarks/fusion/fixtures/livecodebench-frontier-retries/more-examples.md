# Does checking more examples improve the handoff?

Hold the ten existing GPT-4o and Claude programs per problem fixed. Keep two panels separate: the 40 LeetCode tasks from the [first-example study](README.md) and 40 disjoint tasks selected by title and the presence of at least two runnable examples in the same pinned archives. The latter involve strings, lists, arrays, or collections. Freeze the following IDs before reading their official grades or grading their programs:

```
2791 2808 2810 2844 2845 2849 2850 2857 2867 2876 2878 2879 2891 2893 2915 2916 2919 2952 2955 2979 3151 3154 3163 3164 3166 3171 3176 3195 3207 3209 3211 3213 3219 3220 3221 3223 3225 3227 3242 3262
```

Compare first-example selection with checking all statement examples. Use the original ordered input arguments, allow unordered output where the task explicitly permits it and retain each example's pass bit. Keep an anchor when all its examples pass. A candidate must fix at least one failing example and preserve every passing example. Score the official full-suite label only after selection. Compare direct, same-family and mixed retries in both directions for both verifiers. Report the actual mean logical calls and the difference between mixed and same-family success for the same trigger. At the all-example trigger, also keep the first-example-only acceptance rule as an equal-dispatch control. A uniform extra dispatch of the first-example policy would discard additions whenever the original passed that example. The extra model draws are archived. Test execution is local.

The primary comparison is the GPT anchor switching to Claude versus repeating GPT using all examples on the disjoint panel. Secondary comparisons measure whether testing more examples improves the full-suite result, how often additional dispatch actually changes an answer, and whether the mixed route beats direct Claude or a Claude retry. Use per-task probabilities; the overlapping draw pairs share anchors. This protocol makes no production price or latency claim.

For a second budget control, thin all-example retries uniformly to the observed mean retry rate of the first-example policy on each panel and anchor. Use the exact expectation of this randomization. This requires only public-trigger counts. Its call rate matches in expectation. Score this control before comparing the result to spending extra calls.
