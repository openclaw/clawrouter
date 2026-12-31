# Self-hosting ClawRouter with Docker

This profile runs the stock ClawRouter Worker on Cloudflare's open-source
workerd runtime. It uses Wrangler's local implementations of Durable Objects,
KV, queues, and R2. Durable Objects, KV, and R2 use filesystem persistence;
the local queue broker is memory-only. No Cloudflare account or Cloudflare
network connection is involved.

## Quickstart

Requirements: Docker with Compose, Node.js 24, and OpenSSL.

Generate an admin bearer token, retain the raw value in your secret manager,
and write only its SHA-256 digest to the container environment:

```sh
read -r CLAWROUTER_ADMIN_TOKEN < <(openssl rand -hex 32)
export CLAWROUTER_ADMIN_TOKEN
export CLAWROUTER_ADMIN_TOKEN_SHA256="$(printf '%s' "$CLAWROUTER_ADMIN_TOKEN" | openssl dgst -sha256 | awk '{print $2}')"
install -m 600 /dev/null deploy/self-host/.env
printf 'CLAWROUTER_ADMIN_TOKEN_SHA256=%s\n' "$CLAWROUTER_ADMIN_TOKEN_SHA256" > deploy/self-host/.env
docker compose -f deploy/self-host/docker-compose.yml up --build -d
```

Compose publishes port 8787 on host loopback only. Keep bearer tokens on a
trusted host. For remote access, put an authenticated HTTPS reverse proxy in
front of `127.0.0.1:8787`; do not publish the plaintext port directly. The
reverse proxy must overwrite `X-Forwarded-Proto` and `X-Forwarded-Host` rather
than accepting client-supplied values.

Provider bindings declared by the compiled provider snapshot are passed to the
Worker when they are present in `deploy/self-host/.env`. For example:

```dotenv
OPENAI_API_KEY=...
ANTHROPIC_API_KEY=...
```

For a custom manifest or another intentional Worker variable, add its name to
the comma-separated `CLAWROUTER_SELF_HOST_VARS` value. Never add the raw
`CLAWROUTER_ADMIN_TOKEN`; the Worker receives only its digest.

The image includes the system CA bundle required by workerd's TLS verifier.
For an operator-hosted HTTPS provider with a private CA, mount a maintained PEM
bundle read-only into the container and set `NODE_EXTRA_CA_CERTS` to its container
path. This setting belongs to the container environment; it does not need to be
added to `CLAWROUTER_SELF_HOST_VARS`. Recreate the container after rotating the
bundle. Additional CA trust does not override workerd's rejection of compromised
certificate keys.

## Codex compatibility

Set `CLAWROUTER_GITHUB_REPO=example-org/router-fork` in `deploy/self-host/.env` and recreate the container to show that public repository’s CI evidence under **Catalog → Codex compatibility**. Use an owner and repository name, not a URL or token. Without a valid source the page shows setup guidance and makes no GitHub requests.

The edge build uses the Actions `GITHUB_REPOSITORY` value unless a Worker binding for `CLAWROUTER_GITHUB_REPO` overrides it. The reader expects the repository’s `ci.yml` push runs on `main` and the native Codex job and step names. Each pass requires its own confirmation step in the same job (“Confirm Codex routing outcome”, “Confirm Codex files outcome” or “Confirm Codex steering outcome”). Keep the matching failure steps too (for example, “Confirm Codex routing failure”). Both conditions use the original step outcome, so a fork using `continue-on-error` still shows a failed check. Older runs without confirmation show “Not verified”. Release information comes separately from the official Codex project. Private CI is not supported.

The report is cached for ten minutes, or five for an active run or missing release when the refresh used at most four requests. A shared IP, cache misses or large runs can still exhaust GitHub’s anonymous quota. Each refresh reads up to ten pages of 100 jobs across the run and any attempt lookups, within eight seconds. If the list exceeds that budget, the job count changes, or pages overlap, the page reports that results are unavailable rather than showing a partial list.

## Console sign-in

Local console sign-in is opt-in. Add `CLAWROUTER_LOCAL_AUTH=enabled` to
`deploy/self-host/.env`, recreate the container, then open
`http://localhost:8787/dashboard` and paste the raw admin token into the
sign-in form; the browser receives a 12-hour session cookie. Without the
flag the console stays API-only. Scripts can obtain the same cookie
directly:

```sh
curl --fail -c cookies.txt http://localhost:8787/v1/session/login \
  -H 'content-type: application/json' \
  --data "{\"token\": \"$CLAWROUTER_ADMIN_TOKEN\"}"
curl --fail -b cookies.txt http://localhost:8787/v1/session
```

For an HTTPS reverse proxy, also set the exact browser-facing origin (including
any non-default port) and recreate the container:

```dotenv
CLAWROUTER_LOCAL_AUTH=enabled
CLAWROUTER_PUBLIC_ORIGIN=https://console.example.com
```

The Worker accepts that origin only when the proxy-provided protocol and host
reconstruct the same configured value. Unset means strict direct-origin checks,
and arbitrary forwarded headers are never trusted. For example, a Caddy site
can overwrite both headers explicitly:

```caddyfile
console.example.com {
  reverse_proxy 127.0.0.1:8787 {
    header_up X-Forwarded-Proto {scheme}
    header_up X-Forwarded-Host {host}
  }
}
```

Keep port 8787 loopback-only so clients cannot bypass that trusted proxy. A
successful proxied sign-in receives a `Secure`, `HttpOnly`, `SameSite=Lax`
session cookie. Invalid `CLAWROUTER_PUBLIC_ORIGIN` values stop the container at
startup rather than weakening the origin check.

The session authenticates the dashboard, the playground, and the
`/v1/session/*` endpoints (including self-service maintainer keys) as an
administrator identified by `CLAWROUTER_LOCAL_ADMIN_EMAIL` (default
`admin@local`). `POST /v1/session/logout` revokes the session. Sign-in
attempts are rate limited. Local sign-in is refused whenever Cloudflare
Access variables are configured, so it cannot be enabled on a managed
deployment.

## Create a proxy key

Key creation and revocation use the running Worker's admin bearer-token API,
including with `--local`. That flag defaults to `http://127.0.0.1:8787` when
`CLAWROUTER_BASE_URL` is unset and rejects non-loopback targets. Start the Worker
and configure its `CLAWROUTER_ADMIN_TOKEN` first. The helpers never write offline
KV; replace old `--binding` or `--config` arguments with the API URL and token.

```sh
export CLAWROUTER_BASE_URL=http://localhost:8787
read -r CLAWROUTER_PROXY_SECRET < <(openssl rand -hex 24)
export CLAWROUTER_PROXY_SECRET
printf '%s' "$CLAWROUTER_PROXY_SECRET" | node scripts/key-put.mjs \
  --kid self_host \
  --secret-stdin \
  --providers firecrawl \
  --request-cost-micros 1
export CLAWROUTER_KEY="clawrouter-live-self_host-$CLAWROUTER_PROXY_SECRET"
```

`firecrawl` is usable without a provider key at its upstream free rate limit.
Choose another provider after adding its required configuration to the env
file, then recreate the container so it receives the new environment:

```sh
docker compose -f deploy/self-host/docker-compose.yml up -d --force-recreate
```

## Smoke test

```sh
curl --fail http://localhost:8787/v1/health
curl --fail http://localhost:8787/v1/catalog \
  -H "authorization: Bearer $CLAWROUTER_KEY"

CLAWROUTER_BASE_URL=http://localhost:8787 \
CLAWROUTER_ADMIN_TOKEN="$CLAWROUTER_ADMIN_TOKEN" \
node scripts/smoke-self-host.mjs
```

The smoke script creates a temporary policy and credential through the admin
API, verifies its scoped catalog, and revokes it.
Health readiness waits up to 30 seconds, with a two-second deadline covering
each request and its response body and 500 milliseconds between failed attempts.
If readiness fails, the script exits with the last failure reason.

## Persistence, backup, and upgrades

Durable Object, KV, and R2 state lives under `/data`, backed by the named
Compose volume `clawrouter-data`. Stop the container before taking a
filesystem-consistent backup of that volume. Losing it loses policies, proxy
credentials, grants, budgets, settled usage records, and retained content.
Pending, delayed, or retrying local queue messages are memory-only and are lost
on a crash or restart; drain request traffic before planned maintenance.

Retained content cleanup starts when the Worker is ready and repeats once per
minute without request traffic. Its dedicated cursor and status row persists in
the same volume. Watch `content archive cleanup` messages for the last completed
pass and backlog; `content cleanup retry` means startup or a sweep failed and will
be retried. Cleanup stops with the Worker. Physical deletion can lag expiry on
large archives or during downtime, and local R2 has a backing-blob crash window;
see [request content retention](content-retention.md) for the exact limits.

Upgrading past 0.1.0 does not change the console posture: local sign-in is
opt-in, so the dashboard keeps failing closed until the operator sets
`CLAWROUTER_LOCAL_AUTH=enabled`. With the flag set, the dashboard shell and
`/v1/session/login` become reachable; the login still requires the admin
token, and every API behind the shell stays session-gated.

To upgrade a source checkout, back up `/data`, pull the new source, review the
release notes, then pull fresh base layers, rebuild, and restart:

```sh
docker compose -f deploy/self-host/docker-compose.yml build --pull
docker compose -f deploy/self-host/docker-compose.yml up -d
```

## Version 1 limitations

OpenAI subscription browser Connect is unavailable in the bundled provider,
including on custom-domain Cloudflare deployments. Use a Platform API key for
ClawRouter or sign in to Codex directly for subscription access; the private
facade is not a turnkey workaround. See [OpenAI setup and subscription limits](openai-subscriptions.md).

Cloudflare Access is absent. GitHub maintainer auto-provisioning is
unavailable, browser OAuth connect flows are untested in this profile, and
local console sign-in currently supports a single admin-token identity
rather than per-user passwords.
Manage the service through the console session or the admin bearer-token API
and repository scripts; clients use normal proxy keys. This profile is one
local workerd process and does not provide Cloudflare's distributed
availability, durable queue delivery, or managed backups.
