# Frozen Mistral Chat identities

These five identities come from `extensions/mistral/openclaw.plugin.json` at
OpenClaw `31ad71a8addc1d42fbc5478f7e114860f5cbf6c7`. The source manifest retains
those exact upstream names and qualifies their facts against Mistral's primary
sources checked on 2026-11-03, with lifecycle and Large updates on 2026-12-30. Existing default model ordering is unchanged.

The shared [Chat endpoint](https://docs.mistral.ai/api/endpoint/chat) publishes
`max_tokens` so catalog clients can send the limit they quoted. Its 1,000,000
ceiling covers Large 4, not every model. With `fallback: model`, omitted, invalid
or alias-only limits reserve the selected card's own bound. This can reject an
old alias-only request on a tight budget. Send a positive `max_tokens` instead.

| Identity | Primary model source | Pricing disposition |
| --- | --- | --- |
| `codestral-latest` | [Codestral 25.08](https://docs.mistral.ai/models/codestral-25-08) | Deprecated; retirement scheduled for 2026-12-31. Standard input/cache/output: $0.30/$0.03/$0.90 per million tokens |
| `mistral-small-latest` | [Small 4](https://docs.mistral.ai/models/mistral-small-4-0-26-03) | Standard input/cache/output: $0.15/$0.015/$0.60 per million tokens |
| `devstral-medium-latest` | [Devstral 2](https://docs.mistral.ai/models/devstral-2-25-12) | Retired 2026-07-31; upstream alias, no independent tariff |
| `mistral-large-latest` | [Large 4](https://docs.mistral.ai/models/mistral-large-4-0) | Standard input/cache/output: $0.70/$0.07/$2.10 per million tokens |
| `mistral-medium-2508` | [Medium 3.1](https://docs.mistral.ai/models/mistral-medium-3-1-25-08) | Retired 2026-08-31; upstream alias, no independent tariff |

Mistral lists `mistral-large-latest` as an API ID for Large 4, not
[Large 3](https://docs.mistral.ai/models/mistral-large-3-25-12). Its published
1M context is represented as 1,000,000 tokens. The upstream alias is unchanged.

A token ceiling does not bound [hosted tools](https://docs.mistral.ai/studio/agents/agent-tools/)
or uploaded file processing. Large 4 Chat requires a whole-request price for
these under enforced budgets. This includes file IDs as well as document URLs.
Local function names are not hosted tool declarations. Fixed prices still apply.

Under [Mistral’s lifecycle policy](https://docs.mistral.ai/inference/model-lifecycle),
retired IDs may be rejected or served by their [listed alternative](https://docs.mistral.ai/models).
For Devstral 2 and Medium 3.1, Mistral may serve Medium 3.5. ClawRouter sends
the requested ID under fixed pricing and leaves eligibility to Mistral. It does
not rewrite the ID, retry with the replacement or inherit its rates. Codestral
remains routable pending retirement.

The price cards reserve a full context ceiling when an output limit is omitted;
this is not a declaration of a provider default or maximum output. Model facts
therefore omit the frozen client's output defaults. The [Priority Tier contract](https://docs.mistral.ai/inference/priority-tier)
qualifies a 1.75× multiplier on all rates. `auto` reserves that premium;
`standard_only` uses the standard card. For [Large 4 Chat](https://docs.mistral.ai/api/endpoint/chat),
`priority` and `fast` require Priority; `standard` is only a served tier. Missing
served-tier evidence retains conservative settlement instead of guessing a tariff.

For Large 4, a stored `standard_only` grant means `default` on either side of
policy and credential intersection. Without Priority in that intersection,
`auto` and omitted tiers are pinned to `standard_only` before dispatch.
[Document QnA](https://docs.mistral.ai/studio/document-processing/document-qna)
expands `document_url` chunks beyond the serialized reference. Enforced budgets
require a fixed request price until a whole-document bound is qualified.

Small's `none`/`high` and Large 4's `low`/`medium`/`high` follow the
[reasoning contract](https://docs.mistral.ai/inference/conversations/reasoning).
The registered-client fixture exercises typed reasoning chunks, exact model and
credential selection, `max_tokens`, and the captured Mistral replay hook's
nine-character tool IDs through the public OpenClaw stream entrypoint. It pins
OpenClaw `d8bb939408aa4d2be7df0161748edb52ebf3b1fb`; that runtime pin is separate
from the frozen identity evidence above. Its Large default does
not replace ClawRouter's existing Medium default.

The fixture verifies original IDs and fixed charges when Medium 3.5 replies,
and no dispatch or charge for those aliases under manifest pricing.
Codestral, Large and Small exercise their
manifest tariffs, cached input and Standard or Priority settlement through the
supported SDK payload callback. Each admitted request has a SQLite receipt.

Cancellation is after actual partial response delivery. Acceptance requires the
SDK's original guard acquisition, reader and release, the Worker's exact first
caller outcome, source cancellation and joined producer/callback work without
expiry, and cancellation accounting. Retained read rejections are not rewritten
as fulfillment. Independent source, release, observer and cleanup failures stay
fatal. This does not qualify physical disconnect propagation before response
headers. Provider-error cleanup separately requires the controlled SSE error,
the actual SDK error callback and returned output.

Native qualification comes from a fresh successful hosted consumer on the exact
PR head, not from fixture authorship or another provider's result. No Agents,
Conversations, built-in tool charges, or newer model IDs are introduced by these
Chat rows. Synthetic transport responses do not establish live account access.
