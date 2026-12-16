# Browser proof and snapshots

Build before running the suite: `pnpm --dir admin build`, then
`pnpm --dir admin exec playwright test`. The configuration serves `admin/dist`
through Vite preview and records desktop/mobile Chromium snapshots with a
platform suffix. Accessibility checks run alongside the visual assertions.

The `admin` CI job uses Ubuntu x86_64 and the Playwright version pinned in
`admin/package.json`. Generate Linux baselines on Linux x86_64, for example
with `mcr.microsoft.com/playwright:v1.65.2-noble` and Docker's
`--platform linux/amd64 --ipc=host`. Copy the source into a scratch directory,
excluding `.git`, `node_modules`, `admin/dist`, and previous test results, and
mount that directory as `/repo`. Inside the container, run:

```sh
npm install -g pnpm@11.28.4
pnpm install --frozen-lockfile
pnpm --dir admin build
pnpm --dir admin exec playwright test dashboard.spec.ts --grep '(dashboard|Fusion preflight) is WCAG AA clean and visually stable$' --update-snapshots
pnpm --dir admin exec playwright test
```

Inspect the changed images before copying only the intended `*-linux.png`
files back from `admin/browser/__screenshots__`. Keep the exact visual
threshold and WCAG assertions. Never rename macOS output to a Linux filename.
For Darwin baselines, use the same build and update commands on macOS and
copy only the corresponding `*-darwin.png` files. The separate macOS CI job
checks both Fusion snapshots.

## Home usage

`dashboard.spec.ts` checks the seven- and thirty-day totals, daily rows and key
controls on desktop and mobile. Home and retired usage bookmarks request daily
totals and budgets, not full reports. The admin scope test holds a gateway read
while switching to Mine, then checks recovery, capacity and loss of access.

These browser tests use synthetic responses. `worker/test/usage-complete-http.test.mjs`
covers authorization, policy limits and ledger reads. The Node client fixtures
exercise detailed reporting and exports, not console controls or layout.
