import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { ProviderAccess, ProviderRow } from '../src/ui-types';
import { demoCatalog } from '../src/demo-catalog';
import { personalFixtureCatalog } from './catalog-fixture';
import { completeDisplayOutcome } from './fixtures/complete-usage';
import { fixtureNow, fixtureReport, fixtureResponses } from './fixtures/personal-usage';

// Session-scoped synthetic inventory. Failed or stale checks do not remove a callable route.
const inventory = [
  ['anthropic', 'Anthropic', 'failed'], ['aws-bedrock', 'AWS Bedrock', 'disabled'],
  ['azure-openai', 'Azure OpenAI', 'missing_config'], ['google-gemini', 'Google Gemini', 'unverified'],
  ['openai', 'OpenAI', 'verified'], ['tavily', 'Tavily', 'denied'],
] as const;
const published = demoCatalog().routes;
const routes = {
  openaiCompatible: published.openaiCompatible.filter(route => route.provider === 'openai')
    .map(route => ({ ...route, models: route.models.filter(model => model.endpoints.includes('/v1/chat/completions')).slice(0, 1) })),
  manifestProxy: published.manifestProxy.filter(route =>
    (route.provider === 'anthropic' && route.endpoint === 'messages')
    || (route.provider === 'google-gemini' && route.endpoint === 'generate_content'))
    .map(route => ({ ...route, models: route.models?.slice(0, 1) })),
};
const privateDiagnostic = 'synthetic diagnostic not for this row';
async function member(page: Page) {
  const providers: ProviderRow[] = inventory.map(([id, display_name]) => ({ id, display_name, service_kind: 'llm', class: 'api_key', capabilities: [] }));
  const grants: ProviderAccess[] = inventory.map(([id, displayName, status]) => {
    const disabled = status === 'disabled', missing = status === 'missing_config', allowed = status !== 'denied';
    const verified = status === 'verified', stale = status === 'unverified';
    return { provider: id, displayName, serviceKind: 'llm', allowed, policies: allowed ? ['research_models'] : [], readiness: {
      id, displayName, class: 'api_key', serviceKind: 'llm', requiredConfig: [], optionalConfig: [], missingConfig: missing ? ['SYNTHETIC_CONFIG_KEY'] : [],
      connectionEnabled: !disabled, configPresent: !missing, oauthGrantRequired: false, oauthGrantCount: 0, upstreamGrantCount: 0,
      openaiCompatible: true, manifestRoutes: 1, modelCount: 0, executable: !disabled && !missing, verified,
      lastCheckedAt: new Date(fixtureNow - (stale ? 3 * 86_400_000 : 45_000)).toISOString(), status: allowed ? status : 'unverified', reasons: [privateDiagnostic],
    } };
  });
  await page.clock.setFixedTime(new Date(fixtureNow));
  await page.route('**/v1/**', async route => {
    const url = new URL(route.request().url());
    expect(route.request().method()).toBe('GET');
    expect(url.pathname.startsWith('/v1/admin/')).toBe(false);
    let body = fixtureResponses[url.pathname];
    if (url.pathname === '/v1/session') {
      const session = body as { email: string };
      const configured = grants.filter(grant => grant.readiness.executable);
      body = { ...session, entitlements: { providers: grants, policies: [], catalog: personalFixtureCatalog(session.email, configured, routes) } };
    }
    else if (url.pathname === '/v1/routes') {
      const registered = new Set(providers.map(provider => provider.id));
      body = {
        openaiCompatible: routes.openaiCompatible.filter(route => registered.has(route.provider)),
        manifestProxy: routes.manifestProxy.filter(route => registered.has(route.provider)),
      };
    }
    else if (url.pathname === '/v1/providers') body = { providers };
    else if (url.pathname.endsWith('/usage/report')) body = completeDisplayOutcome(fixtureReport(url.searchParams), url);
    await route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
  });
  return { providers, grants };
}
const panel = (page: Page) => page.locator('.servicePanel');

const catalogAction = (page: Page) => panel(page).getByRole('button', {name: 'View catalog'});

test('Back restores the services launcher only for its own history entry', async ({page}) => {
  await member(page);
  await page.goto('/dashboard/home');
  await expect(panel(page).getByRole('article').first()).toBeVisible();
  const overview = page.getByRole('navigation').getByRole('button', {name: 'Catalog'}), services = catalogAction(page);
  await services.press('Enter');
  await expect(page.locator('.catalogPane')).toBeVisible();
  await page.getByRole('navigation', {name: 'console'}).getByRole('button', {name: 'Dashboard'}).press('Enter');
  await overview.press('Enter');
  await expect(page.locator('.catalogPane')).toBeVisible();
  await page.goBack(); await expect(page.getByRole('button', {name: 'Dashboard', exact: true})).toBeFocused();
  await page.goForward(); await expect(page.locator('.catalogPane')).toBeVisible();
  await page.goBack(); await expect(page.getByRole('button', {name: 'Dashboard', exact: true})).toBeFocused();
  await page.goBack(); await expect(page.locator('.catalogPane')).toBeVisible();
  // Leaving the rail returns focus ownership to the original page launcher.
  await page.getByRole('textbox', {name: 'search catalog'}).focus();
  await page.goBack(); await expect(services).toBeFocused();
});

test('direct entry, unrelated departure and pointer navigation do not claim launcher focus', async ({page}) => {
  await member(page);
  await page.goto('/dashboard/home');
  await expect(panel(page).getByRole('article').first()).toBeVisible();
  const launch = catalogAction(page);
  await expect(page.locator('body')).toBeFocused();
  await launch.press('Enter'); await expect(page.locator('.catalogPane')).toBeVisible();
  await page.goBack(); await expect(launch).toBeFocused();
  await page.getByRole('button', {name: 'Playground'}).press('Enter');
  await expect(page.getByRole('heading', {name: 'Playground', level: 1})).toBeVisible();
  await page.goBack(); await expect(launch).toBeVisible(); await expect(page.getByRole('button', {name: 'Dashboard', exact: true})).toBeFocused();
  await launch.click(); await expect(page.locator('.catalogPane')).toBeVisible();
  await page.goBack(); await expect(launch).toBeVisible(); await expect(page.locator('body')).toBeFocused();
});

test('a vanished Show more launcher never focuses a substitute', async ({page}) => {
  const {grants, providers} = await member(page);
  for (let i = 0; i < 4; i++) {
    const id = 'extra-' + i;
    providers.push({...providers[0], id, display_name: id});
    grants.push({...grants[0], provider: id, displayName: id, readiness: {...grants[0].readiness, id, displayName: id}});
  }
  await page.goto('/dashboard/home');
  const more = panel(page).getByRole('button', {name: /Show .* more services/});
  await more.press('Enter'); await expect(page.locator('.catalogPane')).toBeVisible();
  await page.goBack(); await expect(more).toBeFocused();
  await page.goForward(); await expect(page.locator('.catalogPane')).toBeVisible();
  for (const grant of grants.slice(-4)) grant.allowed = false;
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/v1/session/usage'),
    page.evaluate(() => window.dispatchEvent(new Event('focus'))),
  ]);
  await page.goBack(); await expect(panel(page).getByRole('article')).toHaveCount(5);
  await expect(more).toHaveCount(0); await expect(page.locator('body')).toBeFocused();
});

for (const theme of ['light', 'dark']) test('granted services separate callability from provider verification in ' + theme, async ({page}) => {
  await member(page);
  await page.addInitScript(theme => localStorage.setItem('clawrouter-theme', theme), theme);
  await page.goto('/dashboard/home');
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  const services = panel(page), rows = services.getByRole('article');
  await expect(services.getByText('3 of 5 usable', {exact: true})).toBeVisible();
  await expect(rows.locator('strong')).toHaveText(['Anthropic', 'AWS Bedrock', 'Azure OpenAI', 'Google Gemini', 'OpenAI']);
  await expect(rows.locator('.status')).toHaveText(['usable', 'unavailable', 'unavailable', 'usable', 'usable']);
  for (const [name, note] of [
    ['Anthropic', 'Last provider check failed.'], ['AWS Bedrock', 'The provider connection is disabled.'],
    ['Azure OpenAI', 'Provider setup is incomplete.'], ['Google Gemini', 'No recent verification.'], ['OpenAI', 'Last provider check passed.'],
  ]) {
    const row = services.getByRole('article', {name, exact: true});
    await expect(row.getByText(note, {exact: true})).toBeVisible();
    await expect(row).toContainText('research_models');
  }
  await expect(services).not.toContainText(/Tavily|SYNTHETIC_CONFIG_KEY|synthetic diagnostic/);
  expect((await new AxeBuilder({page}).include('.servicePanel').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([]);
  await expect(rows.getByRole('button')).toHaveCount(0);
  const catalog = services.getByRole('button', {name: 'View catalog'});
  await catalog.focus(); await expect(catalog).toBeFocused(); await page.keyboard.press('Enter');
  await expect(page.locator('.catalogPane')).toBeVisible();
});

test('unknown statuses stay neutral and long names and grants wrap at 320px', async ({page}) => {
  const { grants, providers } = await member(page);
  providers[1].display_name = 'A_synthetic_service_name_long_enough_to_wrap_without_truncation';
  grants[0].readiness.status = 'unknown-diagnostic-code';
  grants[0].readiness.verified = undefined;
  grants[0].readiness.lastCheckedAt = null;
  grants[1].readiness.status = 'other-blocker-code';
  grants[1].policies = ['synthetic_very_long_policy_identifier_which_must_be_fully_readable'];
  await page.setViewportSize({width: 320, height: 800});
  await page.goto('/dashboard/home');
  const services = panel(page);
  await expect(services).toContainText('Verification not reported.');
  await expect(services).toContainText('No callable route for this grant.');
  await expect(services).not.toContainText(/unknown-diagnostic-code|other-blocker-code/);
  const row = services.getByRole('article', {name: providers[1].display_name, exact: true});
  for (const text of [row.locator('strong'), row.getByText(/synthetic_very_long_policy_identifier/)]) {
    await expect(text).toBeVisible();
    expect(await text.evaluate(el => el.scrollWidth <= el.clientWidth && getComputedStyle(el).whiteSpace !== 'nowrap')).toBe(true);
  }
  expect(await services.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
});

test('known denials are not missing access, and missing access never becomes a grant', async ({page}) => {
  const { grants } = await member(page);
  for (const grant of grants) { grant.allowed = false; grant.policies = []; }
  await page.goto('/dashboard/home');
  const services = panel(page);
  await expect(services.getByText('No services assigned')).toBeVisible();
  await expect(services.getByRole('article')).toHaveCount(0);
  grants.pop(); // The other denials cannot speak for a missing provider.
  await page.reload();
  await expect(services.getByText('Service access unavailable')).toBeVisible();
  await expect(services).not.toContainText('No services assigned');
  await expect(services.getByRole('article')).toHaveCount(0);
});

for (const read of ['/v1/providers', '/v1/entitlements']) {
  test(`member Home waits for ${read} before giving empty-catalog guidance`, async ({page}) => {
    const { grants, providers } = await member(page);
    grants.length = providers.length = 0;
    if (read === '/v1/entitlements') {
      // Older sessions fetch personal access separately instead of embedding it.
      await page.route(url => url.pathname === '/v1/session', route => {
        expect(route.request().method()).toBe('GET');
        return route.fulfill({ json: { ...fixtureResponses['/v1/session'] as object, entitlements: undefined } });
      });
    }
    let fail = true;
    const held = Promise.withResolvers<void>();
    await page.route('**' + read, async route => {
      expect(route.request().method()).toBe('GET');
      await held.promise;
      await route.fulfill(fail ? { status: 503, json: { error: { message: 'Read unavailable' } } } : { json: { providers: [] } });
    });
    const services = panel(page);
    try {
      await page.goto('/dashboard/home');
      await expect(services).toContainText('Access unknown');
      await expect(services).not.toContainText(/0 of 0 usable|No services assigned|No services in the catalog|bind a service policy/);
    } finally { held.resolve(); }
    const retry = page.getByRole('button', {name: 'Retry refresh'});
    await expect(retry).toBeEnabled();
    await expect(services).toContainText('Service access unavailable');
    await expect(services).not.toContainText(/0 of 0 usable|No services assigned|No services in the catalog|bind a service policy/);

    fail = false;
    await retry.press('Enter');
    await expect(services).toContainText('No services in the catalog');
    await expect(services).not.toContainText('bind a service policy');
    await expect(page.locator('.myKeysPanel')).toContainText('No personal keys');
    const catalog = catalogAction(page);
    await catalog.press('Enter');
    await expect(page.locator('.catalogPane')).toBeVisible();
    await page.goBack();
    await expect(catalog).toBeFocused();
  });
}
