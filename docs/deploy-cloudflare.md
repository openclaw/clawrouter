> Production deployment: use **Deploy ClawRouter** on `main`, with no inputs.
> [Deployment compatibility](deployment-compatibility.md) is the canonical operator
> and developer contract. Older train/qualification instructions below describe
> historical releases and diagnostic tools, not required deployment steps.

# Deploy ClawRouter on Cloudflare

ClawRouter’s edge runtime is a TypeScript Worker. Revocation-critical runtime
policy lives in serialized Durable Object authority so access can be revoked
without a redeploy. Per-grant Durable Objects own upstream credential material
and serialize OAuth rotation. Cloudflare KV stores one-time migration seeds,
assignment rules, redacted grant metadata, and operational health.

For the isolated non-production profile used by AWS FakeCo clients, follow
[FakeCo staging](fakeco.md). Its locked resource names and dedicated workflow
must be used instead of overriding the production deployment ad hoc.

## Large HTTP staged release

`config/deployment-hold.json` controls whether source is held out of the production
train. When held, scheduled selection exits without deploying; manual selection and
`pnpm cf:deploy` refuse. The hold is read from the selected commit, so an
environment variable or a different control checkout cannot release it. Remove
the hold only in a reviewed follow-up after separately authorized infrastructure
preparation and a compatible recovery version exist. This does not disable the
workflow or change an already deployed Worker. The current file has `hold: false`;
the native source, artifact and hosted-qualification guards still apply.

For a compatible control repair that must precede a native payload replacement,
use the separately qualified `native-control` bridge described in
[native controller qualification](native-cutover-qualification.md#compatible-control-adoption).
It adopts current control with exact old native bytes using the ordered cutover
and compatible recovery engine; it is not a percentage rollout or a source-guard
override. A subsequent separately authorized `native-cutover` replaces the payload.

The new `v6-large-http` Durable Object classes and cron configuration require
an additive deployment before any percentage rollout. Do not bypass the train's
non-versioned configuration or secret-lineage checks. Ordinary rollback across
class creation is unavailable; recovery must retain the new classes, private
native assets, control token, callbacks and outstanding accounting owners.

After building and rendering the exact reviewed release, prepare three local
configurations sharing the same immutable Worker, native and dashboard assets:

```sh
pnpm cf:large-http:release prepare .wrangler.generated.toml .wrangler/release
pnpm cf:large-http:release verify .wrangler/release/manifest.json
```

Packaging does not deploy. It removes build hooks, hashes every asset and config,
and refuses artifact/configuration drift. Bootstrap stops both large ingress and
native starts. Compatible blue enables native lifecycle while keeping large
ingress closed. Green opens ingress. Both controls default to enabled outside
these explicit release artifacts. Blue and green have identical native settings
and fingerprints, including the content-addressed private runtime.

The reviewed execution sequence is bootstrap, idempotent control-secret
provisioning, compatible blue, warm/readiness proof, then upload green and advance
through the approved activation. A single cutover after readiness is sufficient
when the session-continuity rehearsal supports it; gradual percentages are not a
requirement. `cf:large-http:provision` only creates a
missing secret, verifies its presence and never rotates an existing value or
retries an ambiguous write. Secret creation is its own version/lineage boundary;
attest the resulting version and establish blue afterward. Do not put it inside
the train's preserved-secret upload sequence.

Before production authorization, rehearse that sequence and recovery using
separate Cloudflare resources and synthetic credentials/upstream. Verify
mixed-version private callbacks, normal connection reuse/reconnects, bounded
maximum/overflow behavior, once-only accounting, admission stop and exact
retirement/absence. Keep native lifecycle enabled during a traffic split.
Closing ingress preserves capacity; `/v1/admin/large-http` with
`{"accepting":false}` stops new admission and drains it. Retain uncertain
nonretryable deliveries and debt for reconciliation; never replay inference.
Recovery selects a compatible post-migration version, not pre-migration main.
Once large traffic has been admitted, that version must preserve the supported
large-body envelope. An ingress-closed staging blue cannot restore those large
conversations; it is a temporary fail-closed control until compatible service
returns.

The deployment requirement is session continuity, not uninterrupted execution.
An active request, stream or Codex turn may fail briefly. An isolated rehearsal
must deploy during a real Codex turn, then complete a subsequent turn in the same
saved session using prior conversation context. Record the session ID, active
request/turn and deployment timestamps, recovery duration and any scripted or
human intervention. Reconnection alone is insufficient. Do not add socket handoff
or live request migration solely to prevent a temporary failure. Never blindly
replay uncertain upstream inference; preserve its continuation/accounting owner
and use an assessed resume or a distinct follow-up question.

These artifacts do not supply production authorization or an executable launch
manifest. Record exact source/config/version identities, live preflight,
observations, stop conditions, cost decisions and recovery receipts separately.
Existing performance results still apply only to their measured inputs; this
release-control change requires its own behavior proof and affected validation.

## Required Bindings

- `POLICY_KV`: one-time migration seeds for access policies, issued credential
  hashes, principal bindings, users, and provider connections, plus assignment
  rules, OAuth grants, and provider health records. After each resource family
  is marked migrated, request paths do not fall back to its KV records.
- `USAGE_QUEUE`: metered usage events and durable budget-settlement retries,
  with this Worker configured as producer and consumer.
- usage DLQ, named by `CLAWROUTER_USAGE_DLQ`: separate queue for usage or
  settlement messages that exhaust automatic retries.
- `BUDGET_LEDGER`: SQLite-backed Durable Object budget ledger.
- `ACCESS_CONTROL`: SQLite-backed Durable Object authority for policies,
  credential hashes, user state, provider kill switches, serialized user/group
  policy-binding mutations, and session entitlement lookup.
- `GRANT_CREDENTIALS`: one Durable Object per upstream grant. It owns raw API
  keys and OAuth tokens, serializes refresh, and commits rotating access and
  refresh tokens as one generation.
- `USAGE_LEDGER`: tenant/policy-sharded SQLite-backed Durable Objects. The
  [usage storage tiers](personal-usage-reporting.md#storage-tiers) retain
  individual transaction detail for 24 hours, 15-minute totals and duplicate
  receipts for 30 days, then non-personal daily totals without a fixed expiry.
  At 8 GB per database, maintenance prunes the oldest finished daily summaries
  first. Compaction is irreversible. The ledger never stores prompt or completion
  bodies; request content retention uses the separate `CONTENT_ARCHIVE` binding.
- `CONTENT_ARCHIVE`: encrypted R2 storage for policy-retained LLM request bodies.
  `pnpm cf:deploy` creates the bucket and installs a 30-day lifecycle rule before
  every deploy. Run `pnpm cf:content:provision` directly when provisioning only.
- provider secrets such as `OPENAI_API_KEY`, `OPENROUTER_API_KEY`,
  `MINIMAX_API_KEY`, and `TAVILY_API_KEY`.
- provider config vars required by the selected routes, such as
  `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION`, and `AWS_REGION`.

`OPENROUTER_SITE_URL` is optional attribution. OpenRouter requests require an
API key; set the site URL only when you want the `HTTP-Referer` attribution header.

`FIRECRAWL_API_KEY` is optional: Firecrawl's scrape route is usable without it
at the provider's free rate limit. Configure it when higher Firecrawl limits
are required.

## Provision

Set the account and API token before creating the runtime resources. The token
needs queue creation and Workers KV Storage Write permissions:

```sh
export CLOUDFLARE_ACCOUNT_ID=...
export CLOUDFLARE_API_TOKEN=...
pnpm cf:provision
```

Both production and FakeCo create KV through the Cloudflare API using the exact
deployment namespace title. Missing credentials stop provisioning before any
resource changes. An existing namespace title is an error; inspect its ID with
`pnpm exec wrangler kv namespace list` before configuring an existing deployment.

Protect the browser console with Cloudflare Access before treating the custom
domain as ready:

```sh
export CLOUDFLARE_ACCOUNT_ID=...
export CLOUDFLARE_API_TOKEN=... # must be able to manage Zero Trust Access apps/policies
export CLAWROUTER_ACCESS_GITHUB_ORGS=openclaw
export CLAWROUTER_ACCESS_ADMIN_EMAILS=you@example.com
pnpm cf:access
```

`pnpm cf:access` creates or updates a self-hosted Access application for the
console and session/admin paths on `clawrouter.openclaw.ai`, installs an allow
policy, and prints the
`CLAWROUTER_ACCESS_TEAM_DOMAIN` and `CLAWROUTER_ACCESS_AUD` values that the
Worker uses to verify Access JWTs. Add `-- --dry-run` to inspect the plan
without calling Cloudflare, or `-- --set-github-vars` to synchronize GitHub
Actions configuration after provisioning. For production, the administrator-email
list is a same-named encrypted Actions secret; the other settings remain variables.
FakeCo retains its separate variable inputs. In GitHub Actions,
`-- --write-github-env` writes those same values into `GITHUB_ENV` so the
current deploy job renders and deploys a Worker that can verify Access JWTs.
`CLAWROUTER_ACCESS_GITHUB_ORGS` accepts `org` or `org/team` selectors and
resolves the account's sole GitHub identity provider. Set
`CLAWROUTER_ACCESS_GITHUB_IDP_ID` when multiple GitHub identity providers
exist, or set one `CLAWROUTER_ACCESS_IDP_IDS` value when the deployment token
cannot list identity providers. `CLAWROUTER_ACCESS_ALLOWED_*` remains available for explicit email or
email-domain exceptions; multiple include rules are ORed by Cloudflare Access.
These settings control who can pass Cloudflare Access;
`CLAWROUTER_ACCESS_ADMIN_*` controls who is an admin inside ClawRouter.
`CLAWROUTER_ACCESS_SERVICE_TOKEN_IDS` creates a separate Service Auth
(`non_identity`) policy for automation. The default path-scoped Access
destinations are `/dashboard/*`, `/v1/session*`, `/v1/playground/*`,
`/v1/admin/*`, and `/v1/oauth/callback`. This stays within Cloudflare's
five-destination per-application limit while still protecting the console
entrypoint and the Access-backed session and quota usage, playground, admin, and OAuth callback
APIs. `/v1/entitlements` still verifies the Access JWT inside the Worker, but is
not a separate Access application destination. Override
them with `CLAWROUTER_ACCESS_PATHS` only if the API contract changes. Do not add
`/` on the shared API hostname: Cloudflare Access
path inheritance would protect the public `/v1/*` API too. Root reaches Access
by redirecting to `/dashboard`.
Set `CLAWROUTER_ACCESS_IDP_IDS` to one identity provider to enable automatic
redirect to that provider; otherwise Access shows its normal login selector.
When `-- --set-github-vars` is used, an empty local admin list clears its managed
GitHub setting: the production email secret or the corresponding domain/FakeCo
variable. The plan prints only the administrator-email count.

For safety, provisioning refuses to report success when the target Access
application already has extra policies, because a stale broad policy could keep
granting access. Remove the extra policies first, or set
`CLAWROUTER_ACCESS_KEEP_EXTRA_POLICIES=1` when those policies are intentional.

Set these GitHub Actions secrets for workflow deploys:

```text
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID
CLAWROUTER_ADMIN_TOKEN_SHA256
CLAWROUTER_POLICY_KV_ID
CLAWROUTER_POLICY_KV_PREVIEW_ID
CLAWROUTER_SMOKE_KEY
CLAWROUTER_ACCESS_ADMIN_EMAILS        # exact comma-separated administrator list
CLAWROUTER_CLOUDFLARE_AI_GATEWAY_OPENAI_API_KEY # optional legacy Universal smoke-only key
```

### Administrator input adoption

Before adopting the encrypted email input, populate the repository secret with
the exact existing value, preserving order, separators, case and line endings.
Complete this one-time setup before merging so scheduled releases can continue.
The read-only selector compares the input with the verified deployed binding
before provisioning, configuration rendering or uploads. On first adoption,
missing or different input stops the run with a value-free error; the live
version, saved configuration and existing administrators remain unchanged.
After adoption, the existing exact-prefix, single-address addition rule remains.
The workflow does not fall back to the old variable; future email-list edits
belong in the secret. The old variable is retained, not deleted or rewritten.

This is an explicit exception to automatic adoption: repository configuration
must be copied once, rather than migrated by the deployment controller. The
workflow token has neither repository Variables read nor Secrets write authority.
Adding a broader credential solely for this copy would expand the deployment's
privileges. The setup exception requires approval before merge; it is not a
runtime-state or access-policy migration. If merged before setup, the schedule
stays enabled but attempts stop safely in selection until setup is corrected.

Production provisioning uses quoted dotenv input on stdin, not the GitHub CLI's
plain secret-body stdin path, which trims trailing CR/LF. Administrator text stays
out of command arguments. The actual client boundary must preserve those bytes.

The rendered Worker binding and authorization rules are unchanged. GitHub masks
the job input before step output; raw upload stdout/stderr are also suppressed so
abbreviated binding values cannot escape full-value masking. Upload version IDs,
exit status, rollout receipts and recovery checks remain available. Deployment
readback prints only the current deployment ID, version IDs and traffic allocation,
not author metadata or historical bindings. CLI failures report fixed categories
and remedies for startup, authentication/permissions, rate limits, connectivity,
timeouts, cancellation and excessive output; unknown failures remain generic.
Raw diagnostics are never included in those messages. No runtime
credential rotation, policy mutation, schedule change or state migration is needed.

Set the queue variables when overriding their defaults. Set the Access
variables when the console is protected by Cloudflare Access. Bedrock also
uses one non-secret Region variable:

```text
CLAWROUTER_USAGE_QUEUE                 # optional, defaults to clawrouter-usage
CLAWROUTER_USAGE_DLQ                   # optional, defaults to clawrouter-usage-dead-letter
CLAWROUTER_CONTENT_BUCKET              # optional, defaults to clawrouter-content
CLAWROUTER_ACCESS_TEAM_DOMAIN
CLAWROUTER_ACCESS_AUD
CLAWROUTER_ACCESS_ADMIN_DOMAINS       # optional comma-separated admin domains
CLAWROUTER_ACCESS_DEFAULT_TENANT      # optional, defaults to default
CLAWROUTER_PROVIDER_AWS_REGION        # non-secret Bedrock Region, for example us-east-1
```

Production uses the **Deploy Cloudflare** weekday train described below. Manual
production dispatches require a reviewed full `expected_sha` matching the `main`
event SHA; scheduled runs choose a green commit without a manual input. FakeCo
remains explicitly dispatched with its existing full-SHA guard.

The production train does not provision Access apps, domains, or new environments.
Do Access provisioning separately with explicit operator authorization. Its old
`provision_access`, `access_*`, `worker_url`, and ignored KV-preflight-skip inputs
are removed; the train is locked to `clawrouter-edge` on
`https://clawrouter.openclaw.ai`. The first guard runs before checkout. Candidate
checkout is verified again before dependency execution. Old workflow refs retain
old behavior; do not dispatch historical workflows for a controlled deployment.

Check the deploy surface without printing secret values:

```sh
pnpm cf:doctor
```

The doctor verifies local deploy env, Wrangler auth, required GitHub Actions
secret names, the provider smoke plan, and provider binding coverage. It reports
provider env names that are missing locally as warnings because provider secrets
normally exist only on the deployed Worker. The mandatory deployed smoke is the
authoritative check that selected live-provider bindings work.
Install the GitHub CLI as `gh`, or set `CLAWROUTER_GITHUB_CLI` when using a
wrapper binary.

Cloudflare moves a message to `CLAWROUTER_USAGE_DLQ` after the usage consumer
exhausts `max_retries`. An unconsumed DLQ retains messages for four days. Treat
any DLQ depth as an operator incident: inspect the failed message, repair the
underlying Durable Object or Worker issue, and replay it to `USAGE_QUEUE`
before that recovery window expires.

A UsageLedger `/snapshot` CPU-limit reset can also fail queued `/ingest` calls
before they execute; zero-CPU ingest failures can therefore exhaust retries.
Check the shard's snapshot failures as well as the failed ingest. Exact snapshot
rollups remove those aggregate scans only after the shard's historical migration
completes. The `usage_rollup_maintenance` alarm log reports database bytes and
migration watermarks without principal IDs or event content. Idle alarms report
whether retained events exist (`hasEvents`), not the count.

Provider API keys are Cloudflare Worker secrets, not GitHub repository files:

```sh
export CLAWROUTER_ADMIN_TOKEN=...
export CLAWROUTER_ADMIN_TOKEN_SHA256=$(printf '%s' "$CLAWROUTER_ADMIN_TOKEN" | shasum -a 256 | awk '{print $1}')
printf '%s' "$CLAWROUTER_ADMIN_TOKEN_SHA256" | pnpm exec wrangler secret put CLAWROUTER_ADMIN_TOKEN_SHA256 --config .wrangler.generated.toml
pnpm exec wrangler secret put OPENAI_API_KEY --config .wrangler.generated.toml
```

Provider-secret changes are intentionally **outside the unattended train**.
Wrangler 4.147 supports `versions upload --secrets-file` and `versions secret
bulk`, but the script-version API inherits omitted secrets from the **latest
uploaded** version, not the deployed blue. It cannot pin that inheritance to a
version ID. A secret-changing rollback can additionally require Cloudflare's
`force=true` guard override. These contracts make an abandoned candidate unsafe
to inherit automatically; the train does not bypass that guard or rotate secrets.

The former `configure_provider_secrets` input and provider-secret environment
transport are removed from the train. Before and after upload it verifies that
every newer version back to blue is an annotated train upload that preserves
secrets. Rehearsed/aborted code-only versions are safe ancestors. An unrelated
upload interrupts that proof and stops before exposure; the owner of that upload
must reconcile it rather than letting a rejected secret update leak forward.
No secret values are read, copied into the controller, or printed.

Perform an explicitly authorized secret operation separately while no train is
running, then establish and smoke a stable, SHA-tagged deployment before resuming
trains. `pnpm cf:secrets` remains an **immediate** operation for that managed
provisioning path, including FakeCo; never use it during a split. Its dry-run
prints binding names only. Lanseq remains optional and uses `LANSEQ_API_KEY` when
configured; absent transport values never remove existing Worker bindings.

Provider configuration values are not included in that secret bulk operation.
In particular, `AWS_REGION` is a non-secret Worker variable rendered under
`[vars]`, not a Wrangler secret.

AWS Bedrock uses SigV4. Bind these values before enabling the Bedrock provider:

```sh
export AWS_REGION=us-east-1
pnpm cf:config
pnpm exec wrangler secret put AWS_ACCESS_KEY_ID --config .wrangler.generated.toml
pnpm exec wrangler secret put AWS_SECRET_ACCESS_KEY --config .wrangler.generated.toml
pnpm exec wrangler secret put AWS_SESSION_TOKEN --config .wrangler.generated.toml # optional
```

For GitHub Actions, set `CLAWROUTER_PROVIDER_AWS_REGION` as a repository
variable. The deploy workflow maps it to `AWS_REGION` while rendering the
Worker; provider secret bulk uploads only the access key, secret key, and
optional session token. See [Amazon Bedrock](aws-bedrock.md) for IAM,
credential grants, raw request formats, fixed-cost policy requirements, and
live smoke configuration.

Cloudflare AI Gateway needs the gateway coordinates plus the API token used for
gateway authentication. The manifest binds account and gateway IDs from Worker
config, not caller-supplied path parameters.

The existing universal route accepts Cloudflare's ordered array of provider
requests through `/v1/proxy/cloudflare-ai-gateway/universal` (in `body`) or
`/v1/native/cloudflare-ai-gateway/` (as the request body). Cloudflare
[continues to support this deprecated endpoint](https://developers.cloudflare.com/ai-gateway/usage/universal/)
for existing integrations. An enforced budget requires a fixed policy request
price because the fallback array has no single model price. Request retention
omits per-entry credential headers; see [the retention contract](content-retention.md).

```sh
pnpm exec wrangler secret put CLOUDFLARE_ACCOUNT_ID --config .wrangler.generated.toml
pnpm exec wrangler secret put CLOUDFLARE_AI_GATEWAY_ID --config .wrangler.generated.toml
pnpm exec wrangler secret put CLOUDFLARE_API_TOKEN --config .wrangler.generated.toml
```

The bundled Cloudflare AI Gateway smoke now prefers the declared Messages
operation: `/v1/proxy/cloudflare-ai-gateway/messages`, selecting
`cloudflare-ai-gateway/claude-sonnet-4-6` with `max_tokens: 16`. The Worker sends
`claude-sonnet-4-6` to `/anthropic/v1/messages` using the selected gateway
credential. The gateway must resolve the provider credential through its stored
BYOK or Unified Billing configuration. This declaration is not live account or
SDK qualification.

`CLAWROUTER_CLOUDFLARE_AI_GATEWAY_OPENAI_API_KEY` and
`CLOUDFLARE_AI_GATEWAY_SMOKE_MODEL` apply only when a Universal smoke target is
selected; they neither choose Universal nor supply credentials/model overrides
to Messages. Existing Universal routes remain available. Gateway vendor pricing
is unknown: an enforced budget requires an explicit policy-fixed request fee,
with authoritative admission and settlement. That fee does not certify vendor
invoice cost or establish account entitlement. See
[Cloudflare native Messages](cloudflare-native-messages.md).

## Render and Deploy

Render a deployable Wrangler config:

```sh
export CLOUDFLARE_ACCOUNT_ID=...
export CLOUDFLARE_API_TOKEN=...
export CLAWROUTER_POLICY_KV_ID=...
pnpm cf:preflight
pnpm cf:config
```

`CLOUDFLARE_API_TOKEN` must be able to write `POLICY_KV`. This is not just a
preflight nicety: Wrangler rejects deploys for Workers with KV bindings when
the token cannot write the bound namespace.

GitHub deploys render Wrangler config with `CLAWROUTER_OMIT_ROUTES=1` so normal
script updates do not require zone-level Worker route permissions after the
custom domain route has already been provisioned.

For an explicitly authorized initial install or manual lifecycle operation only:

```sh
pnpm cf:deploy
```

Normal production updates use the automated train, not this immediate-cutover
command.

## Health report

Hourly invocation outcomes per deployed version, from Cloudflare's
`workersInvocationsAdaptive` analytics:

```sh
CLOUDFLARE_ACCOUNT_ID=<account> pnpm cf:health-report -- --hours 24
```

Each line shows requests, the client-disconnect share, the failure share
(exceptions, CPU/memory limits, load shedding) and the active versions.
`<- version change` marks a deploy; `FLAG` marks hours above 10% disconnects or
1% failures. A spike that starts long after a version change and is not shared
by the previous version points at a client, not the release. The token needs
Account Analytics Read; without `CLOUDFLARE_API_TOKEN` the command uses the
local `wrangler auth token`. `--json` prints the summary for scripts.

### Responses WebSocket failures

Invocation success and outer HTTP status do not describe every operation on a
WebSocket. Failed active operations emit one `responses_websocket_failure`
warning at their first termination decision. Completed/incomplete operations and
ordinary client disconnects emit no failure warning. Existing usage receipts and
accounting remain authoritative; this diagnostic does not retry or replay work.

Filter Worker logs by that event, or inspect existing traffic with
`pnpm exec wrangler tail clawrouter-edge --search responses_websocket_failure --format json`.
Stop the tail when the bounded observation finishes. Correlate the generated
`request_id` with usage receipts; `connection_id` groups operations on one socket.

| Field | Meaning |
| --- | --- |
| `outcome` | Owned termination: upstream terminal `failed`/`error`, disconnect, protocol rejection, router failure/limit or timeout |
| `protocol_reason` | Fixed rejection subreason: frame type/size, JSON/frame shape, control acknowledgment or response identity/ownership |
| `upstream_signal` | Observed upstream `close`, transport `error` or `error_frame`; null when none was observed at that decision |
| `upstream_close_code` | Numeric upstream close-event code, when available; never a close-reason string |
| `error_code`, `error_status` | Allowlisted code and bounded numeric status; absent values are null, unrecognized codes are `other` |
| `sent`, `execution_started` | Whether the operation was sent and whether upstream execution-start evidence was observed |

An upstream error after an interrupt still conservatively owns an
`upstream_disconnect` outcome; `upstream_signal: error_frame` distinguishes it
from transport closure without changing settlement. Local dispatch errors can
also have `outcome: error`; an error outcome or usage 502 alone does not prove
provider fault. Unknown close codes and absent start evidence do not authorize
replaying uncertain work. This observes termination decisions, not later
accounting failures after a successful terminal.

Only fixed fields and generated correlation IDs enter the warning. Request or
response content, arbitrary error codes/messages, headers, credentials and close
reasons are excluded. There are no per-token events or additional upstream or
foreground backend calls. Serialization and existing Cloudflare log ingestion
occur on failures, so diagnostic volume follows failed-operation volume.

## Smoke

The deployed smoke checks health, root-to-dashboard redirect behavior, that the
dashboard and session paths are gated before the Worker can return console HTML
or fallback JSON, provider snapshot size, key inspection when a smoke key is
present, and that every provider has an executable smoke target. It must also
run at least one live golden-provider request and writes the timestamped result
to `health/providers/<provider-id>` in `POLICY_KV`:

```sh
export CLAWROUTER_BASE_URL=https://...
export CLAWROUTER_SMOKE_KEY=clawrouter-live-svc_docs-...
export CLAWROUTER_SMOKE_LIVE_PROVIDERS=openai
pnpm cf:smoke
```

With `CLAWROUTER_SMOKE_VERSION_ID`, every Worker response must prove the selected
version (existing Cloudflare Access challenges remain exempt). GET/HEAD responses
proving a different valid version are discarded and retried for at most 30 seconds
per request; missing or malformed proof fails immediately. Before its first POST,
the smoke requires five consecutive honored health reads one second apart within
30 seconds, resetting on any fallback. POSTs are never replayed. The train retains
its five-minute overall smoke limit, including these waits.

Each provider POST has a unique request ID. After recording its health result,
the smoke uses the same key to poll `GET /v1/usage` for that request's successful
event, matching provider and HTTP status. It reports the independent event ID
only after observing the event in the caller's durable usage snapshot.
Polling lasts at most 100 seconds **per successful provider**, with a two-second
interval and a ten-second limit covering each fetch, body read, and disposal.
This does not bound the existing provider POST or the entire smoke run.
Authentication, redirects, unsupported endpoints, and malformed snapshots fail
visibly; transient reads and missing events retry within that bound. A failed
usage check preserves the provider health result and does not repeat the POST.
All selected providers still run before failures are reported.

The snapshot exposes only the latest 100 caller-visible events. A busy caller
can evict a smoke event before inspection, so timeout means visibility is
unconfirmed, not proof of data loss. Queue delivery has stalled for about a
minute in production (2026-10-26), so the bound sits above that while
staying inside the train's five-minute smoke command limit for one provider.
Inspect usage and queue delivery before deciding on another paid request.
This check proves event visibility, not budget settlement or the contents of
the ingestion acknowledgment.

Select more golden providers with a comma-separated list:

```sh
export CLAWROUTER_SMOKE_LIVE_PROVIDERS=openai,tavily
pnpm cf:smoke
```

Bedrock live smokes require a model and matching model-native body. The default
targets Amazon Nova; override both together when the Region, IAM policy, or
model differs:

```sh
export CLAWROUTER_SMOKE_LIVE_PROVIDERS=aws-bedrock
export CLAWROUTER_SMOKE_MODEL_AWS_BEDROCK=bedrock/amazon.nova-lite-v1:0
export CLAWROUTER_SMOKE_BODY_AWS_BEDROCK='{"schemaVersion":"messages-v1","messages":[{"role":"user","content":[{"text":"Reply with exactly: ok"}]}],"inferenceConfig":{"maxTokens":16}}'
pnpm cf:smoke
```

See [Amazon Bedrock](aws-bedrock.md) before selecting another model: request
bodies are model-specific and the smoke operation is raw `InvokeModel`.

For GitHub Actions deploys, the configured production URL, `live_providers`,
and the smoke key are mandatory. When the current Worker exposes key inspection, preflight blocks
deployment if the smoke credential is invalid or its policy denies a selected
live provider. An unavailable current Worker only warns so first and recovery
deploys remain possible. `all` runs every provider smoke target and requires a
proxy smoke key with access to every selected provider. Readiness reports live
checks as `verified`, `failed`, or `stale`; a configured provider without a live
check is `unverified`.

The deploy workflow's optional `openai_smoke_model` input selects the OpenAI
smoke model. Leave it empty to use the first eligible catalog model, currently
`openai/gpt-5.6`. Set `live_providers=openai` and
`openai_smoke_model=openai/gpt-6-astra` to use Astra for that same single provider
request. This does not reorder models or change keys or budgets. For a local
smoke, the equivalent existing override is
`CLAWROUTER_SMOKE_MODEL_OPENAI=openai/gpt-6-astra`.

The Chat smoke keeps its small 16-token cap. The router maps it to
`max_completion_tokens` for Astra, which includes reasoning tokens, so the
request may produce no visible answer. A successful smoke proves the HTTP
request and its durable usage-event visibility; it does not validate generated
text, WebSockets, or native Codex behavior.

## Cloudflare Access Console

Protect the Worker route with a Cloudflare Access application. Use
`pnpm cf:access` for the standard `clawrouter.openclaw.ai` route, then set
`CLAWROUTER_ACCESS_TEAM_DOMAIN` to the team domain and `CLAWROUTER_ACCESS_AUD`
to the Access application audience tag before deploying. ClawRouter verifies
the `cf-access-jwt-assertion` signature against the team certs endpoint before
it trusts the email or role.

`pnpm cf:access` reads every page of the account's Access applications before
making changes. It updates the unique self-hosted app whose primary domain or
public destination exactly matches a configured protected path or the bare
`CLAWROUTER_ACCESS_DOMAIN` hostname. An existing app's display name can differ;
the update keeps its ID and audience tag. Display names alone never select an
app for update.

If multiple apps match, resolve their overlapping destinations in Cloudflare
before rerunning. If only the display name matches another destination, verify
`CLAWROUTER_ACCESS_DOMAIN` or choose a distinct `CLAWROUTER_ACCESS_APP_NAME` for
the new deployment. Both cases stop before app or policy writes. A new app is
created only when neither destination nor name matches. Policy checks also read
every page before applying the existing unmanaged-policy guard.

The browser console is fail-closed in the Worker. `/` redirects to
`/dashboard`, and `/dashboard` redirects to `/dashboard/home`; the default
Access app protects `/dashboard/*`.
Old top-level console paths such as `/playground`, `/admin`, `/account`,
`/routes`, and `/console` redirect under `/dashboard`. Public and client-facing surfaces stay under
the API paths such as `/v1`, `/v1/health`, `/v1/providers`, `/v1/routes`, and
proxy endpoints.

After Access is configured, an unauthenticated request to `/` should be handled
by the Worker with a redirect to `/dashboard`, `/dashboard` should redirect to
`/dashboard/home`, and `/dashboard/home` should be handled by Cloudflare
Access before it reaches the Worker. A raw `401` JSON response with
`access_session_required` on `/dashboard/*` means the Access
application is not protecting the console path or the Worker was deployed
without the Access team/AUD vars.

Access users are materialized automatically on sign-in as enabled `user`
records with no policy bindings. Admins are resolved only from
`CLAWROUTER_ACCESS_ADMIN_EMAILS` or `CLAWROUTER_ACCESS_ADMIN_DOMAINS`;
`access/users/<email>` records do not grant admin rights, and admin rights do
not bypass policy bindings.

```json
{
  "role": "user",
  "tenantId": "default",
  "enabled": true,
  "groups": []
}
```

`GET /v1/session` reports the verified Access session and carries its
policy-scoped entitlements/readiness payload.
`GET /v1/entitlements` remains available for deployments that also protect that
compatibility route. The admin UI can call admin routes through the same-origin
Access session; the admin bearer token is only a fallback for automation or
emergency access. Browser OAuth providers return to `/v1/oauth/callback`, which
must also require the same verified Access admin session that started the flow.

Admins can inspect materialized Access users, update tenant/status/groups, and
assign explicit user or group policy bindings in the console or API:

```text
GET /v1/admin/access-users
PUT /v1/admin/access-users/<email>
PUT /v1/admin/access-user-grants/<email>
GET /v1/admin/policy-bindings
PUT /v1/admin/policy-bindings
GET /v1/admin/assignment-rules
PUT /v1/admin/assignment-rules/<rule-id>
POST /v1/admin/assignment-rules/reconcile
```

`PUT /v1/admin/access-users/<email>` patches identity fields and preserves
omitted fields. `PUT /v1/admin/access-user-grants/<email>` atomically updates
the identity and replaces its complete direct-policy set.

The authoritative record is stored in `ACCESS_CONTROL`. A pre-existing
`POLICY_KV` record at `access/users/<email>` is imported once during migration:

```json
{
  "role": "user",
  "tenantId": "default",
  "enabled": true,
  "groups": ["maintainers"]
}
```

Bindings are indexed in `ACCESS_CONTROL` by principal so the request path reads
only the signed-in user and their groups. Pre-existing `POLICY_KV` records are
one-time migration input:

```json
{
  "policyId": "maintainer_models",
  "principalType": "group",
  "principalId": "maintainers",
  "enabled": true,
  "priority": 10
}
```

Lower priority numbers win when multiple bindings allow the same provider.

Automatic assignment rules are stored separately from users and manual
bindings. Authentication performs at most one assignment-state migration;
unchanged sessions are read-only. Saving a rule reconciles known users, and the
admin endpoint supports explicit reconciliation with verified external
evidence. Policy grants
use a rule-owned `assignment.<rule-id>` group, so reconciliation never replaces
manual direct user bindings. On a GitHub Access sign-in, the Worker reads
Cloudflare Access's same-origin identity endpoint, requires the identity email
to match the verified Access JWT, and uses its organization/team records as
verified evidence for enabled GitHub rules. This refresh also enforces
`revokeOnLoss` when organization or team membership changes; unchanged evidence
does not write authority state. The cookie and raw identity response are never stored. Explicit admin reconciliation remains
available; a reconcile without GitHub evidence retains existing GitHub-derived
assignments instead of treating unknown membership as loss.

```json
{
  "enabled": true,
  "kind": "email_domain",
  "subject": "example.com",
  "groups": ["maintainers"],
  "policyIds": ["maintainer_models"],
  "priority": 10,
  "revokeOnLoss": true,
  "provenance": "cloudflare_access"
}
```

Use `POST /v1/admin/assignment-rules/reconcile` with `{"all":true}` to
reconcile all known users against email rules. For a verified GitHub
reconciliation, send one `email` plus an evidence object with `source:
"github"`, `verified: true`, and normalized `githubOrgs`/`githubTeams`.

The console also exposes a Cloudflare Access-backed playground for
OpenAI-compatible routes and manifest-proxy service routes. Model playground
calls send requests through `/v1/playground/*`; service playground calls send to
the selected `/v1/playground/proxy/<provider>/<endpoint>` route using the same
manifest request wrapper as `/v1/proxy/*`. Upstream calls still obey stored
policy provider allowlists, provider readiness, OAuth grants, and budget limits.

## Session credential API

All newly minted keys expire. `expiresAt` accepts an ISO-8601 UTC timestamp;
omission defaults to 180 days. Personal keys may live at most the smaller of
`CLAWROUTER_CREDENTIAL_DEFAULT_TTL_DAYS` (180) and
`CLAWROUTER_CREDENTIAL_MAX_TTL_DAYS` (366). Admin explicit expiries may use the
configured maximum. Both optional vars pass through Cloudflare and self-host
configuration rendering. Legacy absent/null expiries continue working.

Lists return `expiresAt`, `expired`, and `serviceTiers`; expired keys have
`active: false`. `POST /v1/session/credentials/<id>/rotate` renews an enabled
key, including an expired one, with a fresh hash and default lifetime. Its body
still accepts only `secretSha256`. Ownership, held policy and enabled-state
checks remain in force. Expiry is checked at each admission, including
WebSocket turns and continuation controls; dispatched work completes.

Creation accepts `serviceTiers`, a list narrowing the policy's effective tiers;
null inherits policy access. The dashboard offers 30/90/180-day validity, Fast
on by default, and opt-in Ultrafast only for policies granting it. Daily policy
allowance and `limitHint` appear beside My keys. See [member rollout](member-keys.md).


A verified Cloudflare Access session can manage proxy credentials owned by its
normalized email. These routes do not require the admin role:

```text
GET /v1/session/credentials
PUT /v1/session/credentials/<credential-id>
POST /v1/session/credentials/<credential-id>/revoke
```

`GET` returns only the caller's credentials as `credentialId`, `policyId`,
`enabled`, and `active`. `PUT` accepts `policyId` and `secretSha256`; the Worker
forces `principalId` to the signed-in email, binds the current policy generation,
and rejects policies outside the session's effective user and group bindings.
Credential ids use 4-128 alphanumeric or underscore characters. A principal may
have at most 25 enabled credentials, while rotating an existing owned id remains
allowed. To bound control-plane storage, old disabled self-service records are
pruned once a principal reaches 100 retained ids. Existing ids owned by another principal cannot be claimed. Mutation
requests require a same-origin browser request. The console generates 24 random
secret bytes, sends only their SHA-256 digest, and reveals the complete
`clawrouter-live-<credential-id>-<secret>` key once.

## Admin API

Policies additionally accept `dailyBudgetMicros`, `serviceTiers: {allowed, models}`,
and `limitHint`. Daily limits use UTC days and the policy's existing budget
scope. `limitHint` is trimmed plain text, at most 300 characters, with no control
characters. Tier lists use canonical lowercase IDs, at most eight per list and
32 catalog-model overrides. Only `openclaw_stable` may grant Ultrafast, and only
on `openai/gpt-6.1-sol`. `team_server` cannot grant Fast/priority or Ultrafast
on any model; dispatch enforces this for legacy policies and credentials too.

Credential create/PUT accepts `expiresAt` and `serviceTiers`. Admin PUT preserves
an existing expiry and tier restriction when omitted; omission of `secretSha256`
also preserves an existing secret, allowing operators to stamp legacy expiry
without rotation. A new ID still requires the hash. Null expiry is rejected.


Admin requests use either a verified Cloudflare Access admin session or
`Authorization: Bearer <admin-token>`. For bearer auth, the Worker compares the
SHA-256 hash of that token with `CLAWROUTER_ADMIN_TOKEN_SHA256`; the raw admin
token is never configured in the Worker. Retain the raw token in the operator
secret manager; only its SHA-256 hash belongs in the Worker and GitHub Actions.

```text
GET /v1/admin/overview
GET /v1/admin/bootstrap
GET /v1/admin/tenants
GET /v1/admin/usage
GET /v1/admin/policies
GET /v1/admin/credentials
GET /v1/admin/connections
GET /v1/admin/access-users
GET /v1/admin/policy-bindings
GET /v1/admin/provider-status
GET /v1/admin/provider-health
GET /v1/admin/upstream-grants
GET /v1/admin/assignment-rules
PUT /v1/admin/access-users/<email>
PUT /v1/admin/access-user-grants/<email>
PUT /v1/admin/policy-bindings
PUT /v1/admin/policies/<policy-id>
PUT /v1/admin/credentials/<credential-id>
PUT /v1/admin/connections/<provider-id>
PATCH /v1/admin/connections/<provider-id>
PUT /v1/admin/upstream-grants/<policies|tenants>/<scope-id>/<token-ref>
PUT /v1/admin/assignment-rules/<rule-id>
POST /v1/admin/policies/<policy-id>/revoke
POST /v1/admin/credentials/<credential-id>/revoke
POST /v1/admin/upstream-grants/<policies|tenants>/<scope-id>/<token-ref>/revoke
POST /v1/admin/upstream-grants/<policies|tenants>/<scope-id>/<token-ref>/refresh
POST /v1/admin/upstream-grants/<policies|tenants>/<scope-id>/<token-ref>/authorize
POST /v1/admin/assignment-rules/reconcile
```

Policies, credentials, and provider connections are separate control-plane
records. A policy defines service scope and budgets, a credential contains only
the proxy secret hash plus its `policyId`, and a provider connection can stop a
provider globally. The TypeScript admin UI hashes generated key secrets in the
browser before issuing a credential. Credential ids must use alphanumeric or
underscore characters because the issued live key format is
`clawrouter-live-<credential-id>-<secret>`. Admin policy writes must include
`providers`. Deliberate wildcard policies must send an empty list with
`"allProviders": true`; omitted or implicitly empty scope is rejected. The
console also stores `tokenRole` metadata from policy templates such as
`sandbox`, `user`, `service`, and `ops`; enforcement still comes from the saved
provider allowlist and budget fields.

Legacy `GET|PUT /v1/admin/keys...`, `POST /v1/admin/keys/<kid>/revoke`, and
`GET /v1/admin/users` remain compatibility aliases. The revoke alias treats
`<kid>` as a credential id and never disables a shared policy. The key mutation
API materializes a same-id policy and credential and accepts the same shape as
`pnpm cf:key:put`, but with `secretSha256` instead of a raw key secret.

Access user records are not role-grant records. Cloudflare Access creates the
identity, `ACCESS_CONTROL` stores tenant/status/groups, policy bindings
grant service access, and ClawRouter admin rights come from the Access admin
email/domain allowlist configured on the Worker. `ACCESS_CONTROL` makes
policies, credentials, user status, binding mutations, and session grant
resolution strongly consistent. Provider kill switches use the same serialized
authority; provider requests only resolve the selected connection.

For independent connection edits, use `PATCH` with only the changed fields:
`{"enabled": false}` disables a provider without changing its label or budget;
`{"monthlyBudgetMicros": 50000000}` changes its cap without enabling it.
Omitted fields stay unchanged. Set `label` or `monthlyBudgetMicros` to `null` to
clear them; an empty label also clears it, while a zero budget blocks spending.
The response contains the committed connection. Concurrent edits to different
fields are merged in the authority; edits to the same field use the last
accepted value. Unknown fields and read-only spend observations are ignored.
Existing `PUT` clients retain their defaults: omitted `enabled` becomes `true`,
omitted `label` becomes `null`, and omitted `monthlyBudgetMicros` stays unchanged.

## Keys and Revocation

Proxy keys use this shape:

```text
clawrouter-live-<kid>-<secret>
```

Register a same-id policy and proxy credential:

```sh
export CLAWROUTER_BASE_URL=https://clawrouter.openclaw.ai
export CLAWROUTER_ADMIN_TOKEN=...
# Required when Cloudflare Access protects /v1/admin/* for automation:
export CF_ACCESS_CLIENT_ID=...
export CF_ACCESS_CLIENT_SECRET=...

printf '%s' "$CLAWROUTER_PROXY_SECRET" | pnpm cf:key:put -- \
  --kid svc_docs \
  --secret-stdin \
  --providers openai,tavily \
  --monthly-budget-micros 100000000 \
  --request-cost-micros 1000
```

Key commands call the admin API to update serialized authority.
`--providers` is required unless the operator
deliberately passes `--all-providers`; omitting scope never creates an implicit
wildcard. Policies and credentials carry the same policy generation.
Authorization rejects mixed generations, and replacing an existing id rejects
changing policy scope and secret in the same operation. `--local` uses the same
authenticated API on a running local Worker. It defaults to
`http://127.0.0.1:8787` when `CLAWROUTER_BASE_URL` is unset and rejects non-loopback
targets. Configure that Worker's `CLAWROUTER_ADMIN_TOKEN`; there is no offline KV
fallback. `--binding` and `--config` are rejected before reading secrets. Replace
them with the API URL and token. Do not use old CLI versions or raw KV writes to
change keys after authority migration.

Revoke access:

```sh
pnpm cf:key:revoke -- --kid svc_docs
```

The edge runtime checks serialized `ACCESS_CONTROL` authority on proxy
requests. Disabling a credential revokes one issued key. Disabling a policy
revokes every credential, Access user, and Access group bound to it. Neither
operation rotates upstream provider credentials. Never use `--local` to revoke
a deployed credential.

Disabling an Access user also denies proxy keys whose `principalId` identifies
that user, including subsequent turns on an existing Responses WebSocket.
Re-enabling the user restores those keys if their credential and policy remain
enabled. Unowned service keys and keys without a materialized owner record are
unaffected. Removing a policy binding alone does not revoke already-issued keys;
disable the owner, credential, or policy when offboarding requires that result.

Inspect a key without making an upstream provider call:

```sh
curl "$CLAWROUTER_BASE_URL/v1/key/inspect" \
  -H "authorization: Bearer $CLAWROUTER_KEY"
```

When `ACCESS_CONTROL` and `POLICY_KV` are bound, the response verifies syntax,
registration, secret hash, enabled state, tenant, budget, and provider
allowlist. The endpoint never returns the key secret or stored secret hash.

The stored policy and credential shapes are separate:

```json
{
  "enabled": true,
  "generation": "policy_...",
  "providers": ["openai", "tavily"],
  "tenantId": "default",
  "tokenRole": "service",
  "monthlyBudgetMicros": 100000000,
  "requestCostMicros": 1000,
  "budgetScope": "policy"
}
```

```json
{
  "enabled": true,
  "secretSha256": "<sha256 of key secret>",
  "policyId": "svc_docs",
  "policyGeneration": "policy_..."
}
```

`providers` is an allowlist. The admin API requires at least one provider;
`pnpm cf:key:put` requires `--providers` or the explicit `--all-providers` flag.
A raw stored policy with an empty list allows every configured provider and
should be reserved for deliberate operator use. `monthlyBudgetMicros: 0` denies
requests immediately. A non-zero `monthlyBudgetMicros` uses the `BUDGET_LEDGER`
Durable Object before upstream calls. `requestCostMicros`, when present, is a
fixed per-request override. When it is omitted, models with versioned manifest
pricing reserve a conservative token cost and settle against provider-reported
usage. Any budgeted route without manifest pricing fails closed with
`pricing_required`; unbudgeted routes retain the one-micro fallback.

`budgetScope` may be `policy` or `principal` and defaults to `policy`, which
keeps one shared monthly pool for service-token policies. Use `principal` for
maintainer policies: proxy credentials use their `principalId` (or credential
id when unowned), while Access sessions use the signed-in email, so each
maintainer receives an independent monthly window.

When upgrading an existing policy, either add versioned pricing for every
route it can reach or set `requestCostMicros` before deploying this behavior.
Then remove the fixed override only after the priced model catalog covers all
client-selected model IDs.

## Upstream Grants

The `cf:oauth:*` helpers use the authenticated admin API to update the grant's
credential owner and pool index. Set `CLAWROUTER_BASE_URL` and
`CLAWROUTER_ADMIN_TOKEN`; also set `CF_ACCESS_CLIENT_ID` and
`CF_ACCESS_CLIENT_SECRET` together when Access protects the admin route.
Despite their legacy names, these helpers support `api_key`, `oauth`, and
`subscription` grants. Register an OAuth grant for one access policy:

```sh
printf '%s' "$PROVIDER_ACCESS_TOKEN" | pnpm cf:oauth:put -- \
  --kid svc_docs \
  --token-ref openai \
  --kind oauth \
  --provider openai \
  --label "maintainer OAuth" \
  --access-token-stdin
```

Register a tenant-wide API-key grant:

```sh
pnpm cf:oauth:put -- \
  --tenant default \
  --token-ref anthropic \
  --kind api_key \
  --provider anthropic \
  --label "primary API key" \
  --credential-env ANTHROPIC_API_KEY
```

The grant key is `oauth/<policy-id>/<tokenRef>` or
`oauth/tenants/<tenant>/<tokenRef>`. Secrets live in `GRANT_CREDENTIALS`;
`POLICY_KV` contains routing metadata and credential-presence flags.
`api_key` grants require `credential` or a
non-empty `credentials` string map, `oauth` grants require `accessToken`, and
`subscription` grants accept either a credential or access token.
Use the provider id as `tokenRef` for the provider's default connection.
Provider manifests may declare a different explicit token reference when a
provider needs multiple named connection contracts.

To create a same-provider pool, save multiple admin grants with distinct token
references, the same `provider`, an integer `priority` from 0 through 1000000,
and an optional positive `weight` up to 1000000. Lower priorities form the first
active tier; routing never spills into a higher tier while a lower tier has an
eligible grant. CLI imports, admin writes, and browser OAuth maintain the
bounded pool index automatically.

Each scope/provider permits 32 active grants or pending active reservations.
A replacement reserves capacity before storing active credentials; a paused
replacement records a pending proposal without consuming an active slot. Neither
proposal can receive requests, and the previous provider remains attached until
the store commits.
Paused and reauthorization-required accounts remain attached while freeing an
active slot. Revocation removes the attachment after deleting its secrets.
These attachment facts do not yet change environment-credential fallback;
legacy backfill and fallback activation require the subsequent control-plane
migration.

The attachment storage upgrade is forward-only. Recovery must use the current
Worker or a forward fix so the owner can reconcile unfinished publication.
Do not roll back to a Worker that predates attachment statuses: its pool query
ignores those statuses and does not safely handle retained inactive accounts.
Do not delete the index fences or restore an older index over current owners.

`cf:oauth:put` replaces the entire grant at that key, including its credentials
and account metadata. Omitted refresh tokens, credential bundles, and refresh
configuration are cleared. Supply a fresh primary credential for each import.
For a metadata edit that preserves credentials, use the console or the admin
API's default PUT mode instead of the CLI replacement mode.

The console enables account writes after the first account list loads; you can
prepare a draft while it loads. That first list supplies untouched policy and
provider defaults; later refreshes do not retarget the draft. Empty or unavailable
selections remain visible. The console applies confirmed saves, revocations,
credential refreshes, and quota results before refreshing the rest of the dashboard. You can edit or
save again while that refresh runs; later drafts and selections stay intact.
Provider sign-in keeps account writes blocked while its redirect is pending.
A reporting failure does not undo a confirmed change. If a write cannot be
confirmed, refresh and inspect the account before retrying; the console does
not retry the write automatically.

`--local` now calls a running local Worker through the same authenticated API.
It defaults to `http://127.0.0.1:8787` when `CLAWROUTER_BASE_URL` is unset, and
rejects a configured non-loopback URL. Configure that Worker's admin token;
the flag does not write offline Wrangler KV. `--binding` and `--config` are
rejected before reading secrets. Replace those storage selectors with the
target's `CLAWROUTER_BASE_URL` and `CLAWROUTER_ADMIN_TOKEN`. Do not use old CLI
versions or raw KV writes to change a grant after it has a credential owner.

Each access policy has a `grantRouting` object. Existing policies default to
quota-aware `most_remaining` selection, failover enabled, stale state allowed
for five minutes, and no explicit grant restriction:

```json
{
  "strategy": "most_remaining",
  "stickiness": "none",
  "failover": true,
  "staleState": "allow",
  "staleAfterSeconds": 300,
  "switchAtUsedPercent": 90,
  "hysteresisPercent": 10,
  "eligibleGrants": {
    "openai": ["openai-primary", "openai-backup"]
  }
}
```

`strategy` may be `priority`, `round_robin`, `least_used`, `most_remaining`,
`threshold`, or `weighted_random`. `threshold` keeps the pool's current grant
until its most constrained open quota window reaches `switchAtUsedPercent`,
then selects the healthiest candidate below that cutoff only when it improves
remaining capacity by at least `hysteresisPercent`. If no measured candidate
qualifies, it moves to a grant with no reading in an open window: one that has
never reported quota, or whose window has reset since it was last used.
Threshold routing compares the last reading of every open window, however old,
because remaining quota only falls until reset; a grant last seen at or past the
cutoff is therefore never a replacement until its window resets.
`staleAfterSeconds` still bounds the readings `most_remaining` ranks and the
evidence `staleState: "deny"` requires. Threshold routing requires
`stickiness: "none"`; the pool cursor supplies affinity. `stickiness` may otherwise be
`none`, `identity`, or `session`;
identity and session values are hashed before selection and are not persisted as
raw identifiers. `eligibleGrants` is a per-provider token-reference allowlist;
an explicit empty list denies every grant for that provider and never falls back
to a provider-wide environment credential.
Set `staleState` to `deny` to fail closed when all eligible grants lack fresh
quota evidence. Set `failover` to `false` when a policy must never retry a
request with another credential. The console exposes these controls and each
grant's selection count and last-selected time.

Administrators can share existing subscription owners across policies with
`grantRouting.sharedGrants` on `PUT /v1/admin/policies/<policy-id>`:

```json
{ "sharedGrants": { "anthropic": ["oauth/contributor_policy/account"] } }
```

Merge this field into the policy's existing `grantRouting` object. It names
existing enabled subscription grants, with at most 32 shared owners per policy.
Routing keeps their full original keys; credentials, refresh ownership and quota
stay with each original owner. Source-policy access remains available. The
consumer's providers, models, token-reference allowlist, reserve and budgets
still apply, and usage is charged to the consumer policy with the original grant
key. This does not share another policy's bindings or follow its shared references.
Revoking or pausing the source grant disables it for every consumer within the
normal hot-cache maximum age. Replacing it with an API-key grant does not inherit
subscription sharing. Disabling the source policy alone does not revoke its grants.

Omitting `sharedGrants` preserves existing membership, including during console
edits. Send `{}` to remove all shared members. There is no credential migration,
copy or new refresh owner. A provider pool remains bounded to 98 candidates:
32 policy grants, 32 tenant grants, two default references and up to 32 shared
owners. Missing shared owners do not implicitly enable environment fallback.

Provider manifests declare the response headers used to collect request, token,
input-token, output-token, subscription-window, or credit quota. ClawRouter
stores only bounded numeric windows, reset times, and sanitized status metadata
in the access authority; response bodies and credential values are never
included. Active cooldowns are skipped, and expired windows stop influencing
selection automatically. A manifest can also declare a bounded quota probe for
providers that expose per-grant usage outside normal responses. An administrator
can run an immediate probe with **Refresh quota**. Subscription transports may
also declare adaptive per-grant polling: the credential Durable Object schedules
those probes independently of proxy traffic, polls more often near exhaustion,
and backs off after failures. Probes have a ten-second timeout and never run in
the request hot path.

For an upstream 401, 403, or 429, ClawRouter records a five-minute
authentication cooldown or the provider's bounded rate-limit reset and can try
one other grant when policy failover is enabled. The retry is limited to LLM
capabilities and GET/HEAD service routes, never applies to 5xx or network
failures, and consumes the original budget reservation and usage record.
`x-clawrouter-grant-failover: 1` marks a response served by the alternate without
disclosing either grant key.

Secrets are never accepted in argv. Supply `accessToken`, `credential`,
`credentials-json`, and an optional `refreshToken` only through the matching
`--*-stdin`, `--*-env`, or `--*-file` option. Only one secret can use stdin in
a single invocation. Other optional metadata flags are:

- `--token-type`, `--expires-at`, `--scopes`, and `--account-id`
- `--subscription-plan` and `--subscription-subject`
- `--refresh-token-url`, `--refresh-client-id` or `--refresh-client-id-config`,
  `--refresh-client-secret-config`, and `--refresh-extra-params-json`

When a provider manifest declares standard refresh configuration, ClawRouter
uses that manifest-approved configuration automatically. Explicit refresh flags
are only for matching custom provider manifests. Refresh extra parameters must
be non-secret string metadata. Store client secrets in Worker configuration and
pass only the configuration binding name with
`--refresh-client-secret-config`.

For SigV4 providers, store the canonical signing fields as a write-only
credential bundle. Region remains a non-secret runtime binding:

```sh
export AWS_BEDROCK_CREDENTIALS='{"accessKeyId":"...","secretAccessKey":"...","sessionToken":"..."}'
pnpm cf:oauth:put -- \
  --kid svc_models \
  --token-ref aws-bedrock \
  --kind api_key \
  --provider aws-bedrock \
  --label "maintainer Bedrock" \
  --credentials-json-env AWS_BEDROCK_CREDENTIALS
```

Bedrock grants require `accessKeyId`, `secretAccessKey`, and optional
`sessionToken`. They share the deployment's rendered `AWS_REGION`; grant-local
Region values are not supported. See [Amazon Bedrock](aws-bedrock.md).

For OpenAI, provision a Platform API key without exposing it in argv:

```sh
pnpm cf:oauth:put -- \
  --kid svc_docs \
  --token-ref openai \
  --kind api_key \
  --provider openai \
  --label "maintainer OpenAI API" \
  --credential-env OPENAI_API_KEY
```

OpenAI API-key grants use the OpenAI Platform transport and API billing.
Subscription browser Connect is unavailable in the bundled provider on all
deployments, including hosted and custom-domain Cloudflare Workers. Existing
stored subscription grants retain their transport and refresh contract, but
manual token import does not establish provider approval or compatibility.
See [OpenAI setup and subscription limits](openai-subscriptions.md) for direct
Codex login and the private facade's separate requirements.

The catalog includes `anthropic/claude-opus-5-5` with the October 11, 2026
standard prices and one-million-token input limit. Its upstream name matches
`opus` quota windows. A policy can restrict the pool to this model with
`models: ["anthropic/claude-opus-5-5"]`; omitted/null leaves existing access
unchanged. Set `poolStatus: "visible"` only when policy holders should see the
pool's account emails, quota readings and policy-wide seven-day usage at
`GET /v1/pool`. The default is hidden. See the [API contract](api-reference.md#policy-pool-status).

The bundled Anthropic manifest supports Claude subscription OAuth credentials,
including one-year inference-only tokens generated by `claude setup-token` and
refreshable access/refresh pairs. It uses Bearer authentication, merges
the Claude Code OAuth beta identifiers with caller-required beta features,
and refreshes eligible grants with Anthropic's JSON token contract.

**The upstream credential can change the system prompt.** For Messages and
Token Counting, the [subscription transport](../providers/anthropic.provider.yaml)
prepends a billing text block and a second block identifying the assistant as
Claude Code before your system instructions. It skips exact duplicates. The
billing block keeps its historical version even when the HTTP user agent changes:
changing the prefix can invalidate earlier thinking signatures. Anthropic API-key
grants use `x-api-key` without these additions.

If a short reply ends at `max_tokens` with no text, check how much of the output
went to [thinking](https://platform.claude.com/docs/en/build-with-claude/thinking).
An application role that conflicts with the added identity can use more of the
output budget. Test the same task with room for reasoning. For input usage, read
the response's `usage` counters rather than treating the
[token count estimate](https://platform.claude.com/docs/en/build-with-claude/token-counting)
as a charge. If the system prompt must stay unchanged, start a new conversation
under a policy that only allows Anthropic API-key grants. Those calls use API
billing, not subscription quota.

Refreshable grants poll
the OAuth usage endpoint for five-hour, general seven-day, legacy Sonnet/Opus,
and model-scoped weekly windows (including Fable), plus the profile endpoint for
sanitized account facts.
Inference-only setup tokens collect five-hour and seven-day utilization from
successful inference and keep-warm response headers instead.

Anthropic's OAuth client uses a loopback callback, so the Worker does not
advertise browser OAuth for Claude. Import tokens through the protected
contributor flow or the write-only upstream-grant form. A typical
1Password-backed submission is:

```sh
pnpm pool:contribute -- \
  --ticket-file ./maintainer-claude.ticket.json \
  --access-token-ref 'op://Private/ClawRouter Claude/access_token' \
  --refresh-token-ref 'op://Private/ClawRouter Claude/refresh_token' \
  --expires-at 2026-09-03T02:00:00Z
```

For an access-only setup token, omit the refresh token:

```sh
claude setup-token
# Store the printed value in 1Password, then submit its reference:
pnpm pool:contribute -- \
  --ticket-file ./maintainer-claude.ticket.json \
  --access-token-ref 'op://Private/ClawRouter Claude/setup_token' \
  --expires-at 2027-09-03T02:00:00Z
```

The setup-token command does not save its output. Never place the token in shell
history, process arguments, chat, or source control. Anthropic documents setup
tokens for inference-only CI and scripts. Shared subscription routing requires
separate authorization from Anthropic; do not treat an individual setup token as
a transferable team credential.

Quota collection is automatic for these grants. Claude keep-warm inference is
separate and enabled by default for new subscription grants. Disable it for an
exact grant in the console or add `--no-keep-warm` when issuing that grant's
ticket.
The manifest-owned job runs every 4 hours 55 minutes, skips grants in cooldown
or at 10% remaining capacity, sends one fixed one-token Claude request with no
user content, and discards the response. Neither contributors nor submitted
payloads can alter its endpoint, model, headers, prompt, or interval.

### Model-aware Claude subscription pools

Attach your authorized Claude Max subscriptions to one policy, all at the same
priority, and use `most_remaining` (the default) to spread requests across the
accounts with the most quota for that request's upstream model. Only unscoped
exhaustion cools the entire account. A full Fable weekly window excludes that
account for Fable while preserving its Sonnet and Opus capacity. Model matching
uses lowercase family tokens contained in the upstream model ID. Unified
five-hour and weekly response-header windows remain unscoped.

Configure the policy through Access or `PUT /v1/admin/policies/<policy-id>`:

```json
{
  "grantRouting": {
    "strategy": "most_remaining",
    "includedQuotaReservePercent": 5,
    "environmentFallback": true
  }
}
```

`includedQuotaReservePercent` is an integer from 0 through 50, default 0.
It is a soft floor. While any account in the pool is above it, subscription
requests skip an account when any applicable live window has that percentage
or less remaining. If every account that could serve is at or below the reserve,
the policy has no environment fallback (or the request is pinned to a grant),
the accounts that still have quota left in every applicable window serve instead.
They are spread across the policy's strategy, within the policy hysteresis scaled
to the reserve band. A fully used window (0%), a cooldown or a failed credential
still excludes an account. Retry-After then waits only for empty windows and
cooldowns, not for a window to climb back above the reserve. Draining to 0% can let in-flight requests cross
into Anthropic extra usage on accounts that have it enabled; the next quota
observation then excludes the account. Polling and provider observations are not
an atomic upstream spending cap. Missing/reset-passed quota
remains unknown. Choose `staleState: "deny"` if stale observations must block
admission; the existing stale-state default is `allow`.

`environmentFallback` defaults to false. With it enabled, exhaustion, reserve,
model-scoped quota exhaustion, or one-shot failover exclusion of the last grant can select
`ANTHROPIC_API_KEY` using normal API-key transport and budget accounting. If that
credential is absent the unavailable pool still returns its pool error: HTTP 429
with `Retry-After` while grants are only rate-limit cooling or awaiting a
published quota reset, otherwise (including failed 401/403 credentials) HTTP
503. This setting
does not enable disabled providers, bypass budgets, or change pinned continuation
ownership. An eligible grant always wins over the environment credential. If you
also attach paid API-key grants, put those in a higher numeric priority tier than
subscriptions; normal priority rules continue to apply.

Every proxied HTTP response identifies its final lane with
`x-clawrouter-grant-lane: subscription`, `api_key`, or `environment`. A successful
alternate attempt also retains `x-clawrouter-grant-failover: 1`. The one final
usage event attributes the request to the final grant/lane, not the rejected
attempt. Subscription traffic retains its API-equivalent manifest cost for
reporting and budget enforcement; it does not represent an Anthropic invoice.

The admin **Subscriptions** page selects a policy, summarizes Claude-only headroom and traffic, and shows account email, Max
plan, credential status, all included quota windows as **percent free**, reset
instants, model-family eligibility, last selection, and usage for the chosen
range. Extra usage spend/limit values are minor currency units in the provider
payload and are displayed as currency. Account and extra-usage facts are
allowlisted scalars; raw profiles and tokens are never returned. Manual quota
refresh shares the credential owner's polling path. HTTP 429 from either probe
retains its last reading and defers that endpoint until `Retry-After`; HTTP 401
requires reauthorization. The existing normal/urgent/exhausted intervals remain
240/60/600 seconds. Setup-token grants still obtain quota from inference headers
and cannot query usage/profile.

Per-grant reporting uses the policy's tenant/policy usage shard and 30-day
retention. Older events retain unknown grant/lane attribution, without guessed
backfill. See the [grant usage API](api-reference.md#upstream-grant-usage) for the
bounded daily model series.

### Operator account inventory

Run the inventory command from a reviewed, pinned checkout to make one
authenticated `GET /v1/admin/upstream-grants` against
`https://clawrouter.openclaw.ai`. It works without an account-readiness endpoint.
Before running, obtain a working administrator credential reference from its
owner. Use the operator secret manager to inject `CLAWROUTER_ADMIN_TOKEN` into
the command's environment. When Cloudflare Access requires service credentials,
inject both `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` through the same
operator route. Keep raw credentials out of GitHub Actions, command arguments,
and logs. The command does not provision credentials; without that prerequisite,
authenticated inventory remains unverified.

```sh
git rev-parse HEAD
CLAWROUTER_BASE_URL=https://clawrouter.openclaw.ai node scripts/grant-pool-operations.mjs
```

Record the pinned commit and invoking operator alongside the receipt. The
receipt labels execution as `operator`; it does not attest source or caller
identity. Exclude overlapping deployments and account mutations before running.
The command does not install packages, deploy a Worker, or run provider smoke.

Receipts contain only the fixed target, API-visible counts and digests, or fixed
diagnostics. Raw account identities, labels, URLs, credential data and server
errors stay out of logs. Redirects, failed authentication, malformed or oversized
responses fail without retrying the request.

The `clawrouter.api-visible-grants.v1` digest hashes JSON containing that `schema`
and `grants` sorted by key. Each projected grant contains only `key`, `provider`,
`kind`, `enabled`, `updatedAt`, `revokedAt`, `credentialStatus` in that order;
missing optional values become `null`, and legacy strings retain their exact
bytes without timestamp or enum normalization. The separate `keyNamesSha256` hashes
`{schema: "clawrouter.api-visible-grant-keys.v1", keys}` with the same sorted key
names. Labels and mutable quota observations do not affect these digests.
Compare an earlier private key-name inventory only after recomputing it with
this exact versioned algorithm; a digest from another format is not comparable.

This receipt covers the API-visible projection only. Null KV values and
index-only owners are outside it; an empty projection never proves empty storage,
stopped writers, or matched storage lineage. Review the full inventory privately.
The command changes no account state and provides no baseline acceptance or
routing activation action.

### Contributor intake

An administrator can authorize one credential contribution without sharing an
admin token or accepting a normal ClawRouter key. Create a short-lived ticket
for one exact pool slot and save its one-time secret to a new protected file:

```sh
export CLAWROUTER_ADMIN_TOKEN=...
# Also required when Cloudflare Access protects the admin route for automation:
export CF_ACCESS_CLIENT_ID=...
export CF_ACCESS_CLIENT_SECRET=...
pnpm pool:ticket -- \
  --url https://clawrouter.openclaw.ai \
  --out ./maintainer-openai.ticket.json \
  --scope policies \
  --scope-id svc_models \
  --token-ref openai-maintainer-a \
  --provider openai \
  --kind subscription \
  --contributor maintainer@example.com \
  --admin-token-env CLAWROUTER_ADMIN_TOKEN
```

The command creates the ticket file with mode `0600` and refuses to overwrite
an existing path. Transfer it to the named contributor over an approved secret
channel. The ticket defaults to 15 minutes and is bound to the scope, provider,
grant kind, priority, and weight chosen by the administrator.
The Access service token must be allowed by the application's Service Auth
policy; it supplements the admin bearer token. Configure both Access variables
or neither for an unprotected self-hosted endpoint. Ticket creation shares the
key commands' admin transport: it refuses redirects with an Access setup hint
and does not print raw response bodies in errors. Admin responses consumed as
JSON, including tickets and all error responses, are limited to 128 KiB;
rejected responses do not create a ticket file. Key and grant mutation commands
acknowledge successful JSON response headers and discard the unused body, so
large accepted grant metadata does not turn a committed mutation into a CLI
failure. A bodyless 204 also acknowledges success; redirects and non-JSON
responses remain errors. No automatic mutation retry is performed.
The provider manifest supplies the default. Claude tickets enable keep-warm when
neither flag is present. Use `--no-keep-warm` to disable it for one grant;
`--keep-warm` remains available as an explicit override for providers whose
manifest default is off.

The contributor keeps provider credentials in their own 1Password vault and
passes only secret references on the command line:

```sh
pnpm pool:contribute -- \
  --ticket-file ./maintainer-openai.ticket.json \
  --access-token-ref 'op://Private/ClawRouter OpenAI/access_token' \
  --refresh-token-ref 'op://Private/ClawRouter OpenAI/refresh_token' \
  --account-id ACCOUNT_ID \
  --expires-at 2026-09-02T22:00:00Z
```

`pool:contribute` invokes `op read` directly and holds its output only in
memory. For controlled testing it also accepts matching `--*-env` or
`--*-file` sources. Literal `--access-token`, `--refresh-token`, `--credential`,
and `--credentials-json` arguments are rejected because process arguments are
observable. Ticket files must remain mode `0600` on Unix-like systems.

The ticket secret is stored only as a SHA-256 digest. Claiming it is atomic and
bound to a canonical hash of the submitted payload. An interrupted identical
retry is safe; a different replay, expired ticket, normal proxy credential, or
attempt to inject a refresh URL is rejected. Provider refresh configuration
always comes from the trusted manifest. After acceptance, delete the local
ticket file through the contributor's normal secure-file workflow.

For unattended 1Password intake, do not place contributors in one shared
writable vault: 1Password item write permission also requires item read
permission. Use a separate intake vault and service-account scope for each
contributor, or keep the user-initiated push above. ClawRouter remains the
canonical owner after import; do not copy rotated refresh tokens back into
1Password.

### Browser OAuth

When a provider manifest declares `auth.authorization`, a verified Cloudflare
Access admin can start its browser flow from the upstream-grants console or:

```text
POST /v1/admin/upstream-grants/<policies|tenants>/<scope-id>/<token-ref>/authorize
{"provider":"example"}
```

ClawRouter creates a one-time, ten-minute PKCE state bound to the Access admin,
grant key, provider, and callback URI. The provider returns to
`https://<clawrouter-host>/v1/oauth/callback`; ClawRouter consumes the state
before exchanging the code and persists the canonical grant without exposing
tokens to the browser. Admin bearer tokens cannot start or finish this browser
flow.

The example requires a custom provider manifest with a provider-approved OAuth
client that allows that exact callback URI. Treat a provider as browser-OAuth-ready
only after approval and its redirect allowlist have been verified in the deployed
environment. The bundled OpenAI provider does not declare browser OAuth;
its authorize endpoint returns `oauth_not_supported`. See
[OpenAI setup and subscription limits](openai-subscriptions.md).

Revoke a grant without deleting audit history:

```sh
pnpm cf:oauth:revoke -- --kid svc_docs --token-ref openai
```

Revocation writes a disabled tombstone in the credential owner, cancels its
maintenance alarm, and updates its pool and KV metadata. It retains the grant's
non-secret metadata and creation timestamp, adds `revokedAt`, and removes
stored access tokens, refresh tokens, single credentials, credential bundles,
and other recognized secret fields. When revoking a raw legacy token, pass
`--kind`, `--provider`, and `--label` to attach identifying metadata to its
tombstone. These hints apply only when the grant has no credential owner;
they cannot change an existing owner's identity. Unknown grants return an error.
Upgrades import existing KV revocation or disablement into pre-existing owners
before provider requests or maintenance. Reconnecting requires a fresh credential.

## Proxy Routes

OpenAI-compatible calls use normal OpenAI paths and route by `model`:

```sh
curl "$CLAWROUTER_BASE_URL/v1/chat/completions" \
  -H "authorization: Bearer $CLAWROUTER_KEY" \
  -H "content-type: application/json" \
  --data '{"model":"openai/gpt-4.1-mini","messages":[{"role":"user","content":"ok"}]}'
```

Manifest REST/tool calls use:

```text
POST /v1/proxy/<provider>/<endpoint>
```

The JSON body can contain:

```json
{
  "method": "GET",
  "pathParams": { "path": "repos/openclaw/clawrouter" },
  "query": { "per_page": 10 },
  "body": { "query": "openclaw" }
}
```

`method` must be allowed by the endpoint’s provider manifest. `pathParams`
replace `${name}` segments from the manifest endpoint path. Params are single
safe path segments by default. Provider manifests may opt a param into
`relative_path` for REST paths such as `repos/openclaw/clawrouter`; absolute
paths, empty segments, `.`, `..`, query strings, and fragments are rejected.
`query` merges with manifest query defaults and injected query values.

The live Worker rejects manifest endpoints that still need unresolved deployment
templates that are not declared in `service.configKeys`.

## Automated production train

Blue and green are **versions of the existing `clawrouter-edge` script**, not
separate Workers. BudgetLedger, UsageLedger, PolicyBindingIndex, GrantCredential
and ContentArchiveCleanup keep their existing script-scoped authoritative state.
No parallel ledgers or duplicated credentials are provisioned.

### Trigger and source custody

- `deploy-cloudflare.yml` runs at **10:07 America/Edmonton, Monday–Friday**.
  GitHub's documented `schedule.timezone` field handles DST; the seven-minute
  offset avoids top-of-hour congestion. Scheduled Actions can still be delayed
  or dropped by GitHub. There is no merge or release-tag trigger.
- A manual urgent run uses `--ref main -f expected_sha=<full SHA>` and defaults
  to `mode=rollout`. The SHA must match the event before checkout; source is
  verified again after candidate checkout, before installation.
- Scheduled selection freezes the event's `main` snapshot, walks first-parent
  commits newer than deployed, and chooses the newest exact-SHA `CI` **push on
  main** whose latest run and every job succeeded. PR merge-ref checks, skipped
  jobs, and a green older attempt followed by a red attempt do not qualify.
  Missing/failed CI merely skips that scheduled candidate. Already deployed and
  no newer green candidate are successful no-ops with no alert.
- The deployed commit comes from the live Cloudflare version's SHA tag. The
  only legacy exception is exact version
  `d06cab69-8847-46da-b6b6-cc1585b42371`, mapped to
  `478974c17edab8da283f4637ae706a4d63885a2e` after checking successful historical
  run [39813164865](https://github.com/openclaw/clawrouter/actions/runs/39813164865).
  That run's Wrangler log prints the version ID. Unknown lineage stops rather
  than guessing. Every new upload is tagged and messaged with the candidate SHA.
- Workflow control code stays in a separate frozen checkout, so selecting a
  slightly older green source cannot replace the train controller. Both source
  checkouts disable persisted checkout credentials. Concurrency covers deploy
  **and recovery**, never cancelling an in-progress train.

### Rollout and gates

Preflight, Worker check, admin check/test/build, content-storage provisioning and
config rendering run before upload. Secret changes are excluded for the
inheritance/rollback reasons above. The train uploads with `wrangler versions
upload`; distribution changes use the same Cloudflare deployments API as
`wrangler versions deploy`, explicitly passing ordered `[green, blue]` entries.
The API adapter verifies the current deployment ID before changing it and reads
back the exact distribution afterwards. An ambiguous response is reconciled by
readback, never by blindly repeating the write.

1. Green 0%, blue 100%. Mandatory smoke supplies
   `Cloudflare-Workers-Version-Overrides: clawrouter-edge="<green UUID>"`.
   `/v1/health.versionId` and Worker response headers must identify green; a
   silently ignored override is not a successful smoke.
   Each console asset must also prove its requested version and exact bytes,
   through both green and blue (the initial legacy bootstrap keeps its documented
   exception). A successful response from another runtime is
   retried for at most 30 seconds per asset because overrides can still propagate
   after health passes. Missing/invalid version proof, HTTP failures and corrupt
   bytes fail immediately. Failure receipts include the public asset path, HTTP
   status and expected/observed version; no response content is logged.
2. Green 10% for at least two minutes, then green 50% for at least three minutes.
   Full override smoke runs immediately and waits at most 30 seconds between
   checks through each hold. It includes a paid golden-provider request and
   durable usage visibility:
   low production volume never eliminates synthetic coverage.
3. Green 100%, final override smoke, then a remote completion receipt. Blue stays
   in the version history and at 0% as the rollback target. Stable version order
   preserves Cloudflare's forward-only DO reassignment guarantee during increases.

The two/three-minute holds target five minutes of canary observation, not five
minutes for the entire CI job. Preflight, build, upload, initial/final smoke,
Cloudflare API calls, and slow checks add elapsed time. Smoke duration counts
inside each hold, but a check must finish successfully before promotion; it is
never skipped to meet the timing target. The 30-second interval supplies repeated
synthetic observations without requiring statistically significant organic traffic.
The default single provider keeps the synthetic cost bounded; expanding
`live_providers` increases it. Each
smoke process has a five-minute wall-clock bound, upload twelve minutes, rollout
step 75 minutes, and deploy job 100 minutes. These are failure limits, not proof
that provider requests finish faster.

When permitted, `workersInvocationsAdaptive` groups invocation counts and runtime
errors by `scriptVersion`. The most recent minute is excluded for ingestion lag.
A green window with at least three errors and more than 5% errors breaches; when
both versions have at least 20 observations it must also exceed blue by more than
2 percentage points. Counts below that minimum are explicitly **not a statistical
comparison**. This measures Worker runtime errors, not every application-returned
HTTP 5xx; synthetic HTTP checks remain mandatory.

A missing **Account Analytics Read** permission or unavailable per-version dataset
is reported as **analytics disabled / smoke-only gating** in the job summary.
It does not fail every deployment or pretend analytics ran. Other malformed or
persistent analytics failures stop the rollout. No new token is created. To enable
that optional gate, the existing token owner can grant Account Analytics Read for
the current Cloudflare account; retain existing Workers Scripts Edit and storage
permissions for deployment.

### Automatic failure recovery and notification

For safe changes, any smoke/error-rate breach restores **only blue at 100%**,
removing green from the deployment, and fails the run. A non-secret journal is
written before every exposure and encoded into Cloudflare deployment annotations.
A second job on a fresh runner reconstructs that journal and recovers if the
rollout process timed out or its runner disappeared. It refuses to overwrite an
unrelated newer deployment. A Cloudflare/GitHub outage can prevent recovery or
notification; the run then reports an explicit recovery failure rather than
claiming blue was restored. No system hosted solely by those services can promise
recovery while both control planes are unavailable.

Only failures, rollbacks, and freezes open/update **one** issue titled
`Production deployment train failures`. It is reopened and its latest receipt
updated, not duplicated each run. No assignee, mention, comment ping, or chat
notification is sent. Successful runs and no-ops only write the job summary.
Receipts include SHA, blue/green IDs, rollout result and analytics availability;
raw secrets and provider bodies are not artifacts.

### Lifecycle migrations and rollback-unsafe formats

`deploy-train-source.mjs` parses `wrangler.toml` at deployed and candidate commits
and compares `migrations` and declarative `exports` semantically. Comments,
whitespace and table-field order do not cause a migration; migration sequence
order remains significant. A lifecycle change takes the explicit **plain `wrangler deploy`**
path, then mandatory version-asserting smoke. It never automatically rolls back
past that operation, even after an ambiguous timeout. Failure freezes and alerts.
**Ship class lifecycle changes in tiny migration-only PRs**, independently of
behavioral changes; Cloudflare cannot split an atomic class creation/deletion.

Changes to non-versioned observability/logpush/tail settings, queue consumers,
cron triggers, routes, workers.dev or preview routing are rejected before upload.
`versions upload` plus distribution changes cannot apply these settings. Use a
separately authorized configuration deployment and establish a stable SHA-tagged
base; do not silently leave a requested logging/privacy setting unapplied.

One read-only reconciliation for version-only candidates permits the exact retained-diagnostics profile:
`[observability.logs]` with `enabled=true`, `head_sampling_rate=1`, and
`invocation_logs=false`. An operator must separately apply that profile first.
The train reads `/script-settings` before asset publication, before upload, and
before every 0/10/50/100 traffic step. Live logs must be enabled and persisted at
full sampling, invocation logs and traces must be disabled, and no additional
observability settings may differ from the profile's API defaults. Missing,
unreadable, or changed settings block the next operation; drift during a canary
uses the existing recovery policy. The rollout receipt records the profile and
last successful readback time. This path never writes script settings and does
not relax the guard for other non-versioned source changes.

For a forward-only data/format change, add this trailer to the commit that lands
on `main` (preserve it in the squash-merge message):

```text
ClawRouter-Rollback-Unsafe: explain the irreversible storage or wire-format change
```

The train scans **every commit in deployed..candidate**, not merely the tip. A
trailer is used rather than a mutable flag because it cannot be accidentally reset
by a later unrelated PR. The pre-existing attachment-status boundary
`032b0dfa9aa963d4cd18dce48a6d1e9e48c4e7c3` is explicitly recognized for older
installations. Its forward-only storage contract above remains binding.

Once an unsafe green is included in a deployment, failure freezes the observed
split and requires a forward fix. Exposure is recorded **before green 0%**, not
only at 10%: synthetic requests can write shared state, and non-HTTP handlers
must not be assumed to obey an HTTP canary percentage. No-impact rehearsal modes
refuse migration and rollback-unsafe ranges.

Expand/contract rules apply even without a marker:

- DO method arguments/results and persisted SQLite/serialized records must be
  readable by both versions during the split. Expand readers first, write new
  optional fields next, and contract only in a later rollout after the rollback
  window closes. Never delete/reinterpret authority data under an old reader.
- KV records and R2 metadata need compatible optional additions or explicit format
  versions. Do not overwrite a value with an incompatible shape while blue reads it.
- Usage-queue messages can outlive the producing deployment and be retried. Both
  consumers must understand messages from either producer and retained older
  messages; preserve idempotency, settlement identity, and old schema readers.
  New message kinds require reader support shipped before any producer emits them.
- A marker does not make an incompatible mixed-version rollout safe. If coexistence
  cannot be made safe, redesign into expand/contract phases before merging.

### Queue and console version skew

`USAGE_QUEUE` has one consumer **script** (`clawrouter-edge`), not one separately
provisioned consumer per color. Cloudflare's current public Queues documentation
specifies the single active consumer but does not establish a version-selection
contract for a split. Do not infer queue-consumer selection from the producer's
HTTP override or its percentage. The gate conservatively treats green's inclusion
as possible non-HTTP exposure; the provider smoke proves durable event visibility,
not which version consumed that event. Queue code must be compatible in both
directions. No new queue or consumer script is created for a train.

Cloudflare documents that content-hashed assets can 404 when HTML and asset
requests hit different versions. `run_worker_first` alone does not provide
affinity. Rather than adding a zone Transform Rule or another Worker, the train
publishes public hashed JS/CSS/font/image assets into the **existing** R2 bucket
under `console-assets/v1/assets/`. Both colors first use their own `ASSETS`; a
404 for an allowlisted hashed asset falls back to the shared immutable bytes.
This resolves cross-color asset loads without pinning authenticated requests to
one version. API/data contracts still require expand/contract compatibility.

Publication verifies SHA-256 bytes, refuses collisions/overwrites, and completes
before any green exposure. Every smoke checks candidate asset bytes through both
colors and a harmless R2-only probe through green (both colors after bootstrap).
The first train refuses admin/shared/lockfile changes when legacy blue lacks the
fallback. This bootstraps the shared delivery protocol with unchanged assets.
The existing `v1/` request-content lifecycle/cleanup cannot read or delete this
separate prefix; no retained prompts are exposed. Only allowlisted public build
artifacts are published—never HTML, source maps, arbitrary R2 paths, or secrets.
Shared assets remain immutable so open tabs and retained rollback versions keep
working; storage grows only with changed content hashes. Do not delete assets
still referenced by a deployable version or supported browser cache. Local/self-
host operation uses normal bundled assets and does not require Cloudflare storage.
The existing API token needs R2 object read/write; lack of access fails before Worker upload, not midway through a split.

Each train also opens a temporary metadata-only tail and aggregates queue batch
counts by observed `scriptVersion.id` and rollout step. Raw tail payloads, headers,
logs and message bodies are never logged or retained. The tail is deleted in
`finally`; permission/connection failures are explicitly reported as unobserved,
not a guessed consumer version. Samples prove what happened in that run, not an
undocumented platform routing guarantee. Inspect the job summary/receipt for
actual queue-version observations before drawing deployment-specific conclusions.

References checked 2026-10-22:
[GitHub timezone schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule),
[Cloudflare gradual deployments](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/),
[Durable Object guarantees](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/with-durable-objects/),
[secret inheritance](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/versions/methods/create/),
[secret rollback guard](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/methods/create/),
[version affinity and assets](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/version-affinity/),
[Queues consumer model](https://developers.cloudflare.com/queues/reference/how-queues-works/).

### Rehearsals

Use `mode=zero-smoke` to upload, deploy green 0%, assert the full green smoke and
restore blue 100%. Use `mode=zero-failure` to inject a failing green health-version
assertion at 0%; this deliberately fails the run, exercises rollback and updates
the same failure issue. Read `wrangler deployments list` in the run log to verify
that green was removed and blue is the sole 100% entry. Neither mode progresses
to 10%. They still make synthetic requests and are not a promise of zero writes
inside the shared service.

The FakeCo workflow had no runs and its GitHub environment lookup returned 404 on
2026-10-22; no FakeCo repository secret or variable names were present. This does
not prove that no stray Cloudflare resource exists, but it means FakeCo is not a
configured deployment rehearsal target. Do not provision it solely for this proof.
Use the authorized production 0% rehearsals, then one normal manual train.

#### Verified initial rehearsals (2026-10-22)

At candidate `517d2d432afab80a841098b340b82075d2c3d6c2`, main push CI
[39840237804](https://github.com/openclaw/clawrouter/actions/runs/39840237804)
passed. Production blue was `d06cab69-8847-46da-b6b6-cc1585b42371`.

- [Zero-smoke 39841010254](https://github.com/openclaw/clawrouter/actions/runs/39841010254)
  proved green `efe82347-afc3-4ebf-8d43-182b8e01cf83` at 0%, the full provider/usage
  smoke, and shared asset bytes/R2-only probe, then restored blue alone at 100%.
- [Deliberate failure 39841674043](https://github.com/openclaw/clawrouter/actions/runs/39841674043)
  first proved green `ec272ca8-5238-41e8-9fc8-8cc08eba276b`, deliberately failed its
  version assertion at 0%, and automatically restored blue alone at 100%. The
  independent recovery job confirmed restoration and created the single
  [tracking issue](https://github.com/openclaw/clawrouter/issues/317), with no mentions.

Those rehearsals exposed an observer contract bug, not a missing-token-permission
finding: Cloudflare tail IDs are **32-character hex Identifiers**, unlike Worker
version UUIDs. The observer now accepts that documented shape and reports fixed
failure stage/status without raw provider diagnostics. The separate manually
invoked **Observe Cloudflare Queue** workflow can collect five minutes of sanitized
queue-version counts during a train without uploading, deploying, changing
traffic, or making provider requests. It requires a reviewed full main SHA,
stops on a different deployment owner, and deletes its ephemeral tail. It has no
schedule and does not replace the train or its recovery owner.

During real train [39842254378](https://github.com/openclaw/clawrouter/actions/runs/39842254378),
[observer 39844089630](https://github.com/openclaw/clawrouter/actions/runs/39844089630)
recorded **both consumer versions at the 10% split**: blue
`d06cab69-8847-46da-b6b6-cc1585b42371` handled 14 batches/28 messages and green
`e6de8adf-5c99-494f-b5dd-a24a96a8d8f5` handled 4 batches/7 messages. This disproves
an assumption that all batches necessarily stay on blue or always use the latest
upload; it does not establish an exact percentage or a permanent platform guarantee.

That observer wrote its complete five-minute receipt and deleted its tail, but
its CLI retained a native WebSocket handle awaiting the peer's close handshake;
the job subsequently timed out. Deployment/observer entrypoints now exit only
after all awaited work, cleanup and receipt writes finish, with a bounded stdout/
stderr drain. A real WebSocket regression deliberately withholds the close reply
and checks both successful and failed CLI exit codes. The running production train
was unaffected because its frozen controller had not opened that optional stream.
