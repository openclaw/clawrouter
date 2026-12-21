# Choosing a larger fallback checkpoint

Use ten actual draws from each of four named LiveCodeBench submissions on the 40 calibration and 40 disjoint LeetCode tasks in the [multiple-example study](more-examples.md). The pool contains GPT-4o-2024-08-06, Claude 3.5 Sonnet-20241022, [DeepSeek-V3](https://huggingface.co/deepseek-ai/DeepSeek-V3) and [DeepSeek-R1-0528](https://huggingface.co/deepseek-ai/DeepSeek-R1-0528). V3 has 671B total parameters and activates 37B per token. The submitted R1 configuration uses temperature 0.6; the other three use 0.2. These are archived experiments on older questions and may include training contamination. There is no live provider receipt or billing data.

## Prospective comparison

Start from GPT. Keep it if all its public examples pass; otherwise make one retry. A replacement must gain a passing example without losing a pass. Compare the following policies:

- Repeat GPT; this is the primary equal-call control.
- Use a single fallback chosen on calibration from GPT, Claude, V3, R1 in that tie order.
- Choose a fallback separately for anchors passing zero examples and anchors passing at least one but fewer than all. With fewer than five distinct calibration problems contributing anchors to a category, use the global fallback.

Fit choices on calibration official full-suite outcomes only. Average over ten anchor indices and every eligible alternate (nine other indices for a same-checkpoint retry, ten across checkpoints). Each problem has equal weight. Score each candidate's net full-suite solves, including regressive replacements. Freeze the fitted choices before grading the additional models on the disjoint problems. Compare both choices against all direct models, each model's own checked retry, every fixed GPT fallback and the recorded pair ceilings. Winner selection after reading transfer labels is retrospective. Contrast different submission configurations rather than assigning differences to provider or parameter count.

Before scoring either DeepSeek checkpoint, also register R1 as a secondary first model. Fit its fallback separately on the original panel using the same two policies. Its tie order is R1, GPT, Claude, V3. This measures whether a second checkpoint improves on repeating the large reasoning model on exactly the same failures. Report this direction regardless of its outcome.
