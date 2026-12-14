# ClawRouter console design

The console uses the Patchboard system: copper accents on porcelain in light
mode and graphite in dark mode. The implementation is authoritative:
[design tokens](admin/src/styles/tokens.css), [shared components](admin/src/components.tsx),
and [screen styles](admin/src/style.css). The [redesign record](docs/redesign/README.md)
contains before/after captures; [PRODUCT.md](PRODUCT.md) describes the audience
and workflows.

## Visual system

- Archivo Variable carries interface text. Spline Sans Mono carries numbers,
  code, and compact labels. Both are bundled through Fontsource; no runtime
  font service is required.
- Light surfaces use `--canvas: #f2f0ea`, `--panel: #fbfaf7`, and
  `--accent: #bc3c08`. Dark surfaces use `#0c0e11`, `#121418`, and `#ff7847`.
  Use the semantic CSS variables so theme and contrast remain consistent.
- Panels use thin borders and compact spacing. Controls use the shared 4px
  radius; tags use 2px. Copper rails identify selected or active content.
- Status colors have distinct meanings: green for healthy, ochre for attention,
  red for failure. Pair color with text or an icon; provider branding does not
  replace readiness or access state.
- Lucide supplies interface icons. Bundled provider marks identify services,
  with a service-kind icon when no mark is available.

## Screen structure

The shell keeps navigation and session posture visible. Dashboard presents
scoped traffic, budgets, readiness, and personal credentials. Catalog groups
models under their provider service and pairs the service table with an
inspector. Access owns policies, credentials, upstream grants, connections,
assignment rules, and Fusion configuration. Users manages identity and direct
policy bindings. Users → Caps lets administrators edit policy defaults and member
overrides (amount, unlimited, inherit), with current-window spend and audit metadata. Usage combines aggregate charts with request-level audit.

Playground is conversation-first, with a transcript, composer, model/service
selection, and a request/response inspector. It exercises the same policy and
accounting path as client traffic. Its exact payload view belongs in the
inspector rather than the main conversation.

Normal Catalog and Playground choices come from the signed-in session's operation
offers. A fresh Playground may preselect a single matching eligible offer for its preferred target without sending a request. Choose a provider, operation, then a model or custom JSON request to change it. Catalog's
**Try in playground** carries that exact choice. A refresh that removes or blocks
it keeps the selection and draft visible, with sending disabled; the console never
substitutes another model or policy. An unavailable catalog is distinct from a
verified empty catalog. Administrators use **Configure providers** to inspect the
full integration inventory and manage connections.

Availability is an observation, not a reservation. Request-dependent offers are
checked again against the final request by the gateway. The inspector shows the
route, policy generation, and catalog observation time. Known model/endpoint
parameter conflicts preserve input and block sending; unknown support remains
advisory. Blank temperature is omitted, and explicit values are never silently
removed. Custom JSON requests do not inherit a first model's parameter facts.

Use existing table, status, inspector, and error components before adding new
patterns. Keep provider access, configured readiness, recent verification, and
budget state distinct. An administrator's role alone grants no provider access.
Do not reveal an issued credential after the one-time copy surface is cleared.

Dashboard **My keys** creates keys for held policies. Access **Credentials**
creates a new credential or selects an existing key to rotate or revoke. Renewal
changes the secret and expiry of an enabled key, including an expired one. A key whose policy is no longer held
can still be revoked. Copy a new secret before dismissing it or leaving the panel;
the console cannot retrieve it later. If a request outcome is uncertain, refresh
the key list before choosing another action. Creation drafts survive refreshes.

Access **Policies** keeps edits made after returning to a policy while its earlier
save is pending. When that save finishes, untouched fields adopt the saved values,
including disabled status and budget. Each action owns the fields it assigns,
including unchanged preset values and edits back to an older value. An untouched
replacement draft follows the saved policy. The next Save submits the reconciled
draft without depending on a successful metadata refresh. Reporting updates
untouched fields but never acknowledges edits, even when its values match the
draft. A successful Save retires only the edits included in that write; Disable
retires only its enabled-state edit. Later edits and edits after a lost response
survive refreshes until their own successful write or an explicit draft reset.

Protected console data belongs to one verified browser session. Confirmed sign-in
loss clears editors, one-time secrets, Playground history and retained request
content. Sign in locally or reload through managed Access, then verify the session
before showing protected data again. Reauthentication starts a fresh draft lifetime;
ordinary reporting failures retain the current identity and show refresh errors.
Already-sent key operations keep admission until they settle and are never replayed
by sign-in recovery.

Retained-request inspection follows the latest selected call. Selecting another
call clears the previous content; Close dismisses loading, errors and content.
Late replies cannot replace a newer selection or reopen a closed inspector.

## Accessibility and validation

Preserve visible keyboard focus, labeled controls, reduced motion, and WCAG AA
contrast in both themes. Mobile layouts must retain the information and actions
available on desktop. Empty, loading, error, and disabled states need explicit
explanations.

Filters that change one result list use labeled groups of native buttons with
`aria-pressed` for the active choice. Reserve tab semantics for controls that
switch between associated panels.

Access resource tabs use manual activation: Left/Right wrap focus, Home/End move
to the first/last tab, and Enter/Space opens the focused resource. Tab leaves the
list for the active panel; returning to the list starts at the selected tab.
Focus movement alone preserves one-time credentials. Activating another resource
dismisses them through the existing credential lifecycle while retaining editor
drafts. Every tab names its panel; inactive panels remain empty and hidden.
Narrow layouts reveal the focused tab by scrolling only the tablist horizontally.

Inspector list rows are buttons only when they have an available action. Policy
links open a loaded policy for administrators after any dirty-draft discard is
accepted; informational access summaries and unavailable references stay static.
Catalog **Add to selected policy** opens the Policies tab and updates the current
or New draft without discarding edits or saving it. Repeated additions keep each
service selected once.

`pnpm --dir admin test:browser` builds the console and runs desktop/mobile
screenshot, accessibility, keyboard-focus, and self-service credential checks.
The committed screenshot baselines are for CI's Linux Chromium environment;
review intended visual changes before updating them. Demo mode uses synthetic
identities, usage, generated provider metadata, and explicit scoped operation
offers for safe captures.
Select it explicitly with `?demo=1`, or use `?demo=user` on loopback for a user
session. A network or sign-in failure never switches the console into demo mode.
