# Fallback evaluation against independent controls

`scoreFallbackDecisions(rows, decisions)` evaluates an already frozen decision
panel. It does not train a policy or make provider calls. Each row contains the
draft outcome, independent strong outcome and their separate total model costs.
Each decision contains its own total routing cost, including retries.

A fallback pays for the draft, routing and independent strong attempt. A stop
pays for the draft and routing. Invalid decisions and failed public checks
always fall back. Costs include unsuccessful attempts. The strong-only baseline
pays only for its own attempt; it does not inherit the draft cost.

The development gate requires all of the following:

- No successful strong outcome is lost.
- Quality is at least strong-only and better than tiny-only.
- Total normalized cost is at least 20% below strong-only.

The scorer always returns `productionQualified: false`. It validates exact
trial membership, booleans, nonnegative safe integer costs and aggregate sums.
Use the same fixed tariff for every arm; normalized costs are not new spending.
