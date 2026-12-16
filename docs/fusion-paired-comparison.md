# Paired performance acceptance

`qualifyPairedComparison` in `scripts/fusion-paired-comparison.mjs` checks whether a candidate beats every declared control under a predeclared performance policy. It requires a complete set of paired measurements and applies each profile's threshold independently in every run. A fast result in one run cannot compensate for a failed run or a slower control comparison.

```js
import { qualifyPairedComparison } from './scripts/fusion-paired-comparison.mjs';

const comparison = qualifyPairedComparison({
  candidate: 'fusion',
  controls: ['cheap', 'strong'],
  profiles: [
    { id: 'public', maximumRatio: 1.05 },
    { id: 'heldout', maximumRatio: 0.95 },
  ],
  runs: 2,
  rounds: 6,
  samples: measuredSamples,
});
```

Each sample has `{ run, profile, round, variant, value }`. `run` and `round` are zero-based integers; `variant` is the candidate or a declared control. `value` must be finite and strictly positive, with smaller values better. Use the same units and workload for each pair. The example permits at most 5% public regression and requires at least 5% held-out improvement against both controls in each run.

Supply exactly one sample for every run × profile × round × variant combination. Order does not matter. Missing, duplicate, extra, unknown, non-finite and zero measurements throw instead of producing a verdict. The helper accepts 2–16 runs, 2–64 rounds, 1–8 controls and 1–16 profiles, subject to a 16,384-sample limit. Names must be nonempty strings of at most 128 characters; candidate, controls and profile IDs must be unique in their respective sets. Thresholds must be finite and strictly positive.

For each run, profile and control, the helper calculates candidate/control ratios within matching rounds. It takes the median of those ratios, averaging the two middle values for an even count. This differs from dividing the medians of two unpaired timing lists. Overflowed or underflowed ratios throw. A comparison passes when its median ratio is at most the profile's threshold. The return value contains `qualified` and `comparisons`; every comparison includes `run`, `profile`, `control`, `pairedRatios`, `medianPairedRatio` and `passed`. Qualification requires every comparison to pass. Inputs are not modified.

The caller owns measurement and experimental validity: freeze the policy before measurement, use independent processes where required, balance execution order, keep complete samples, and check output equivalence and source identity. The helper does not prove independence, enforce those experimental choices, or calculate statistical confidence. Labeling a profile `heldout` does not make it unseen. A passing ratio does not prove correctness or generalization.

Use this result as an additional candidate-verification condition in a [verified refinement](fusion-verified-refinement.md) workflow, after the existing behavior checks. Keep baseline verification distinct from a candidate's improvement requirement. Account for generation and measurement costs separately; this helper neither invokes models nor changes budgets or retry behavior.

The test suite replays all 144 samples from the [bounded Spew synthesis](fusion-spew-bounded-synthesis.md). It reproduces the rejection and every reported paired ratio. Synthetic cases cover passing policies and malformed inputs. This is an opt-in caller-side utility; it changes no Worker path or default routing policy.

The [Glob continuation study](fusion-glob-comparison.md) applies this gate after full correctness checks and preserves a rejected cheap control. Its follow-up comparisons remain explicitly post hoc.
