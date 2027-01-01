# Deployment compatibility

Production deployment has one entrypoint: **Deploy ClawRouter** in GitHub Actions
(`deploy-cloudflare.yml`). Select `main`, then **Run workflow**. There are no
release inputs, preparation scripts, qualification PRs or mid-run approvals. The
weekday schedule uses the same action. `pnpm cf:deploy` dispatches that action
through your GitHub login; it never invokes Wrangler locally.

The action freezes the event's main SHA, displays it, and waits at most 15 minutes
for that exact source's main push CI. It never substitutes an older green commit.
Main advancing during a release does not change the selected source. A failed or
unfinished CI run stops before exposure. CI is a deployment requirement, not a
merge-enforcement rule; main may advance while its CI is failed or incomplete.
If the source and native artifact already run, the action is a no-op. A completed control bridge with the desired payload
still pending is detected automatically on the next run, even at the same SHA.

Worker validation runs once per CI revision. Four parallel jobs divide the same
`worker/test/*.test.mjs` inventory, each using the bounded failure reporter.
`worker-precheck` checks the provider snapshot and types before any shard or
packaging job starts. `worker-package` runs end-to-end tests, the smoke plan and
dry run. The release selector requires all four named shards, `worker-precheck`
and `worker-package` to succeed in the same main push attempt for the exact event
SHA. Missing, skipped or failed jobs stop selection. Local `pnpm worker:check`
still checks the entire suite. Deployment retains its Cloudflare preflight,
source verification, isolated qualification, smoke, rollout and recovery checks.

## Automatic release paths

| Change | Behavior |
| --- | --- |
| Same native artifact and determining control | Existing 0/10/50/100 rollout, repeated smoke, two- and three-minute holds, analytics when available; compatible blue recovery |
| Native payload | Build/freeze exact candidate and compatible current-control/old-payload recovery; isolate qualification; close admission, drain, replace, attest eight slots, reopen, smoke |
| Native control/state/callback code, same payload | Same isolated upgrade/recovery qualification and ordered replacement; no payload-mode selection |
| Legacy control lacking artifact adoption protocol | Automatically qualify/adopt current control with old payload first; then qualify/replace payload in the same action |
| One attested blocked slot, no outstanding grant on that slot | Drain healthy owners, adopt compatible control with exact old payload, recover capacity through one distinct native identity; require eight attested slots before normal candidate cutover |
| One exact administrator email appended, same native payload | Rehearse with synthetic addresses, verify the full candidate list and restore the original list on recovery |
| Versioned tenant/start limits | Validate supported bounds, qualify and replace in order; preserve all owners and credentials |
| Unsupported lifecycle/configuration/destructive transition | Fail compatibility CI; feature PR must implement an automatic compatible transition, never an operator procedure |

The deployment operator can append one lowercase address to the existing
`CLAWROUTER_ACCESS_ADMIN_EMAILS` Actions secret, preserving the prior text and comma
separator. This grants gateway-wide administrator access. The controller accepts
no removal, reorder, domain grant, duplicate or simultaneous native limit or
payload change. An administrator addition uses the ordered control release even
if the code has not changed. Its journal binds a digest of the two exact lists,
not the addresses. The isolated rehearsal uses synthetic addresses; recovery
packages the prior list. A failed release does not edit the repository secret.

The production variable-to-secret input change has an explicit one-time setup
exception: an authorized operator copies the exact existing administrator text
before merge. The workflow token cannot read repository variables or write
secrets, and this change does not grant it broader privileges. Before any
provisioning or upload, selection requires byte-identical input on first adoption;
missing or mismatched setup stops with no production mutation and no values in
the error. Scheduled attempts remain enabled and stop safely until corrected.
After adoption, the same add-only and recovery rules above apply. See
[encrypted input setup](deploy-cloudflare.md#administrator-input-adoption)
for the exception and exact-value transport contract.

No data-plane algorithm or foreground backend call is added by this coordinator.
Existing product/performance evidence remains applicable to unchanged product and
runtime bytes. A controller change does not by itself require another broad
performance campaign.

Blocked-slot recovery preserves the old native journal and its replay history.
Observed absence does not acknowledge an uncertain destruction or permit another
start on that native identity. The logical slot instead persists delegation to a
distinct Durable Object/container identity, advances its generation and retains
a bounded replay tombstone in the pool. Late old callbacks remain fenced; pending
grants prevent this replacement. An actual late destruction acknowledgment plus
observed absence can still allow ordinary same-identity recovery.

A deployed control that already has this recovery can fence the blocked
incarnation itself while the coordinator's repair drain is still closing, and may
start the replacement before admission closes. The coordinator treats exactly one
tombstone for the blocked generation, with the pool otherwise ordinarily drained,
as that same repaired custody and continues with control adoption. It does not
wait for a blocked phase that the deployed control has already resolved, and it
still refuses a missing, duplicate or different-generation tombstone.

There is at most one exceptional identity replacement per logical slot. Further
unresolved destruction preserves custody and stops recovery. Existing namespaces,
credentials and accounting owners remain unchanged. A recovered slot adds one
Durable Object forwarding hop to its native requests and callbacks; its retained
tombstone also adds bounded validation/storage work to pool operations. Ordinary
small requests do not enter this native path. Retained old identities may retain
storage cost, but recovery never starts a second container on an uncertain old
identity. This is bounded recovery, not unlimited container churn.

## What the isolated check proves

The action creates unique KV, queues, R2, Worker and container resources in the
existing account/current plan. Every persistent owner and origin is isolated from
production. It generates short-lived isolated credentials in memory, uses the
bounded synthetic-only provider fixture, and removes the credentials, saved Codex
home and resources afterward. No real provider key enters qualification.

A newly created namespace can be listed before the values API accepts writes to
it. The ownership claim is an idempotent write of fixed bytes into that run's own
namespace. Only a definite HTTP 404 refusal, which proves nothing was stored,
permits issuing the same claim again, at most every five seconds for five minutes.
A lost or otherwise uncertain claim result is still observed and never reissued,
and no other setup write is repeated.

Blue is built from the **deployed control source**, with its exact reproduced
native payload. Green uses candidate control/payload. Recovery uses candidate
compatible control with the exact old native payload. The source, determining
controller digest, artifact manifests, runtime pair and production starting version
bind the automatic evidence. The recovery build uses the streaming package pins
from the archived native source. When those pins differ from the current ones,
the main frozen install supplies the exact retained packages through
`native-recovery-*` aliases. The recovery build links them only inside the
temporary archive and verifies the resulting payload against the deployed
digest. Synthetic fixture setup uses the current qualification source on both
sides. Its production imports resolve to each side's own source. The baseline's other journal routes stay archived. This keeps
setup diagnostics current without replacing the old credential or accounting
implementation. There is no source-controlled
qualification registry.

The archived blue also has a baseline-only blocked-state fixture. After the saved
conversation seed completes, it retires one unowned native slot through the old
handlers, observes destruction acknowledgment and absence, and then explicitly
injects the old blocked journal format. It preserves the old replay history and
requires the regular coordinator to adopt compatible old-payload control and
restore all eight slots before candidate cutover. This is persisted old-state
upgrade evidence; it does not claim a real Cloudflare lost acknowledgment. Local
old-source proof separately exercises a native effect with its acknowledgment
lost. The fixture is absent from production and the candidate. Its retirement
is single-shot; lost setup acknowledgments are observed rather than replayed.

Each isolated check plans nine synthetic requests, at most eight provider
attempts, 40 native starts and 64 fixture requests. Those are ceilings, not retries.
It seeds a real saved Codex conversation, starts a held turn, deploys while it is
active, resumes the same saved thread and demands a distinct context-dependent
answer. The interrupted turn may succeed, fail or notify retries; its observed
outcome, retry count and recovery time are recorded. It is never blindly resent.

Candidate success, rejection, exact 64 MiB, 64 MiB+1 overflow and delivery-unknown
probes exercise envelope limits and deterministic accounting independently of the
continuity verdict. A deliberate isolated smoke failure exercises compatible
recovery, followed by another context-dependent turn in the same saved session.
Unexpected results cannot authorize production. Partial case evidence survives.
Each qualification subprocess is bounded to 40 minutes; the workflow's existing
phase deadlines and independent recovery bound production work. No soak test.

Setup failures retain a public-safe diagnostic with fixed stage/category names,
elapsed time, HTTP status and allowlisted transport/filesystem error codes. Unknown
errors are `unclassified`. Fixture failures additionally identify the failed
setup operation (claim, policy, credential, connection, primary/alternate grant,
ready state or alarm) and a fixed category, including `worker_not_found`.
These fields describe where setup stopped, not proof of propagation delay or
permission to replay a partial mutation. Both recording and public-artifact collection exclude
raw errors, URLs, headers, paths, credentials and request/response content. These
diagnostics do not retry fixture initialization or uncertain deployment writes.

Immediately after selecting isolated blue, an unstamped HTTP 404 from its admin
readiness GET may remain pending for at most 60 seconds within the existing phase
deadline. Each read checks deployment ownership; only a successful selected-version
response with the expected runtime and fully warm pool permits client seeding.
Malformed/foreign version headers and other HTTP failures retain their existing
terminal rules. Production observation does not enable this startup allowance.
Control HTTP failures retain fixed version/header classifications, a validated
Cloudflare Ray ID when present, and allowlisted server/content-type categories;
raw headers and response bodies are excluded. This does not establish who produced
an unstamped response or automatically replay any mutation.

When the initial production pool readiness guard fails, the action retains a
sanitized summary of the snapshot it already read in the train-state artifact
and Actions log. It includes admission, pool/slot phases, owner counts, identity
comparison flags and fixed slot-journal reason codes. Unknown or omitted reasons
are `unreported`; older deployed pool code cannot supply the new field until it
is safely adopted. This adds no health request, retry, readiness allowance or
recovery authority, and does not repair a stopped or blocked slot.

The isolated baseline serializes the blocked-slot setup intent with pool alarms.
Otherwise a self-recovering baseline can replace the unowned slot before the
coordinator observes the required blocked generation. While that same generation
is accepting traffic, the fixture reschedules maintenance once a second until
admission closes, the fixture expires, or two minutes elapse, whichever comes
first. The hold survives actor restart. It does not block request settlement,
repeat a retirement, change the production controller or relax readiness checks.

The saved-client follow-up owns its readiness decision: the exact selected
version, expected runtime and all eight attested slots must be ready before
resuming the saved thread. A coordinator's earlier ready snapshot is not a
promise that the client's next snapshot is ready. Forward and recovery follow-ups
use the same bounded observation as the overlapping saved-turn transition, with
fresh fixture ownership and replay checks on every observation. Blocked slots
and foreign versions still fail; a persistent unready pool exhausts the existing
ten-minute deadline without starting a turn. Only the subsequent distinct
context-dependent answer proves continuity. No inference is replayed.

During the isolated saved-turn transition or follow-up, an unstamped HTTP 500 on the
read-only fixture snapshot or admin readiness GET can trigger up to three
additional observations within the original deadline. Each starts with a fresh
fixture ownership and replay check. Only the selected warm version can pass.
Foreign or malformed version headers remain terminal. No turn, release, admission
change or deployment write is retried by this observation loop. If an HTTP 500
ends this check, the client receipt identifies the fixture snapshot or native
control read and records whether the version header was present, never its value.

After an isolated deployment POST returns HTTP 5xx, the coordinator observes
only the previous deployment for up to 60 seconds of backoff. It accepts only
the requested journal and version allocation. A foreign deployment stops the
wait immediately. No POST is replayed. Production timing is unchanged.

The isolated cleanup receipt saves container and Worker deletion intents before
sending them. A fresh runner observes those intents without repeating the writes.
Until both resources are confirmed absent, cleanup retains dependent queues,
the bucket and the ownership marker. An unresolved delete needs reconciliation,
not a new release.

Blocked-state upgrade, deployment, continuity, payload, accounting, recovery and cleanup have separate
outcomes. Cleanup is required before qualification authorizes production. An
additional fresh-runner cleanup job covers cancellation/runner loss. It consumes
the same attempt's automatically uploaded last mutation intents so stale KV reads
cannot erase queue custody or replay a pending delete. If that handoff is missing,
cleanup retains owned queue resources for investigation instead of guessing. A later
cleanup failure cannot rewrite an already completed production deployment as an
undeployed release: inspect the deployment result; do not deploy again to clean up.

## Developer responsibility

Read this file when changing payload/controller protocols, persistent schemas,
pending callbacks/messages, credentials, continuation ownership, accounting or
Cloudflare deployment configuration. Root `AGENTS.md` points fresh coding-agent
sessions here; the PR template and compatibility CI reinforce the requirement.

In the feature PR:

1. Preserve persistent identities and access to existing credentials. Define how
   current code reads previously stored values and handles in-flight old-format
   callbacks/messages, continuation ownership, reservations and settlement.
2. Prefer additive, backward-compatible reads/writes and lazy migrations. Include
   compatible recovery; reverting a Worker version does not undo stored data.
3. Add focused behavior proof starting with old stored state and outstanding work.
   Verify one execution/accounting outcome, correct ownership and a distinct saved
   session follow-up. Tests/fixtures must reflect the actual transition, not a
   newly initialized candidate on both sides.
4. For a change outside the supported paths, implement its automatic transition
   and recovery in the coordinator in the same PR, with local actual-entrypoint
   proof and isolated rehearsal. CI intentionally rejects unimplemented lifecycle,
   actor, owner or non-versioned settings changes. Editing an approval list or
   writing a manual release runbook does not supply a transition.

`check-deployment-compatibility.mjs` runs against CI's immutable base and head.
Normal Worker upgrade tests cover old formats and ownership; coordinator tests
cover delayed reads, lost acknowledgments, foreign ownership and fresh-runner
recovery. The canonical action supplies exact-release Cloudflare evidence before
activation. A failed setup/tooling case is not evidence of a product regression.

## Standing setup and emergency operations

Existing production Cloudflare/admin/Access/smoke credentials remain GitHub secrets.
The Cloudflare deployment credential additionally needs create/read/delete access
to qualification Workers, DO/container applications, KV, queues and R2 in the same
account. The action reads the account workers.dev subdomain. Account, domain,
Access administration and genuinely new provider credentials are standing setup;
those are not per-release deployment steps. No plan upgrade is required.

Manual and scheduled runs automatically check compatibility, perform any required
isolated qualification, roll out and recover within the same action. No manual
release authorization, external qualification artifact, preparatory operator
procedure or routine configuration toggle is required.

All production releases and recovery share one non-cancelling workflow concurrency
group. Single-shot writes are journaled before exposure, reconciled through bounded
reads, and fenced by deployment ownership/expected versions. Lost acknowledgments
never trigger blind POST/PUT or inference replay. A fresh job recovers from the
remote journal without candidate installation or private runner files. An unknown
or foreign owner stops writes and preserves custody.

The action is the supported entrypoint, not a new Cloudflare IAM boundary: an
account administrator with a broad API token can still make out-of-band changes.
Local development, tests and PR publication do not authorize any hosted change or
production activation.

## Responses continuation counter rollback

The former Worker reads `http_continuation_count.count` before publication and
rejects even a repeat claim above one million. On first opening a scope, the
new Worker splits that singleton into `carried + count` without scanning or
rewriting bindings. `count` is the low digit (radix 500,000), not occupancy.
An SQLite trigger carries or borrows on the same transaction as either version's
insert or expiry delta. The previous Worker can therefore publish batches of
one or two identities after automatic rollback, including across another carry.
The total remains exact. No credential, ownership, pricing or expiry changes.
A scope never opened by the new Worker retains its previous behavior until it
upgrades. The radix is not an admission threshold.
