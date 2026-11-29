import { expect, test, type Page } from '@playwright/test';

// Local fixture: no provider traffic; only an explicit connection PATCH may change the cap.
async function openCatalog(page: Page, capMicros = 10_000_000) {
  const providers = ['harbor', 'reef'].map(id => ({ id, display_name: id, service_kind: 'model_provider', capabilities: [] }));
  const model = { email: 'first@example.test', capMicros, used: 1 };
  const writes: Array<{ path: string; method: string; payload: unknown }> = [];
  const connection = (providerId: string) => ({ providerId, enabled: true, monthlyBudgetMicros: providerId === 'harbor' ? model.capMicros : 70_000_000, spentMicros: model.used * 1e6 });
  await page.route('**/v1/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') {
      const payload = req.postDataJSON();
      writes.push({ path, method: req.method(), payload });
      if (req.method() === 'PATCH' && path === '/v1/admin/connections/harbor') {
        model.capMicros = payload.monthlyBudgetMicros;
        await route.fulfill({ json: connection('harbor') });
      } else await route.fulfill({ status: 405 });
      return;
    }
    const responses: Record<string, unknown> = {
      '/v1/providers': { providers }, '/v1/routes': { openaiCompatible: [], manifestProxy: [] },
      '/v1/session': { authenticated: true, auth: 'cloudflare_access', role: 'admin', email: model.email, entitlements: { providers: [] } },
      '/v1/session/credentials': { credentials: [] }, '/v1/session/usage': { policies: [] },
      '/v1/admin/bootstrap': { policies: [], credentials: [], users: [], bindings: [], grants: [], rules: [], providers: [], connections: providers.map(({id}) => connection(id)), fusion: { enabled: false, adviserModels: [], aggregatorModel: '' }, overview: null, tenants: [] },
    };
    if (path === '/v1/session/avatar') await route.fulfill({ status: 204 });
    else await route.fulfill({ status: path in responses ? 200 : 404, json: responses[path] ?? {} });
  });
  await page.goto('/dashboard/catalog');
  await page.getByRole('button', { name: 'Configure providers', exact: true }).click();
  const budget = page.getByRole('textbox', { name: 'monthly provider budget ($)' });
  await expect(budget).toBeVisible();
  async function refresh(cap: number, identityChanged = false) {
    model.capMicros = cap * 1e6;
    model.used++;
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/v1/admin/bootstrap');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await response;
    if (identityChanged) await page.getByRole('button', { name: 'Configure providers', exact: true }).click();
    await expect(page.locator('.providerBudgetEditor')).toContainText('$' + model.used.toFixed(2) + ' used');
  }
  return { budget, model, refresh, writes };
}

test('provider caps preserve exact microdollars and reject inexact amounts before PATCH', async ({ page }) => {
  const { budget, writes } = await openCatalog(page, Number.MAX_SAFE_INTEGER);
  const save = page.getByRole('button', { name: 'Save budget' });
  await expect(budget).toHaveValue('9007199254.740991');
  await save.click();
  await expect.poll(() => writes).toEqual([{ path: '/v1/admin/connections/harbor', method: 'PATCH', payload: { monthlyBudgetMicros: Number.MAX_SAFE_INTEGER } }]);
  await expect(save).toBeEnabled();
  await expect(budget).toHaveValue('9007199254.740991');

  for (const invalid of ['0.0000009', '9007199254.740992', '1,2', '-1']) {
    await budget.fill(invalid);
    await save.click();
    await expect(page.locator('.providerBudgetError')).toContainText('Monthly budget:');
    await expect(budget).toHaveValue(invalid);
    expect(writes).toHaveLength(1);
  }

  for (const [text, micros] of [['$1,234.567891', 1_234_567_891], ['0.000001', 1], ['0', 0], ['', null]] as const) {
    const count = writes.length;
    await budget.fill(text);
    await save.click();
    await expect.poll(() => writes.length).toBe(count + 1);
    expect(writes[count]).toEqual({ path: '/v1/admin/connections/harbor', method: 'PATCH', payload: { monthlyBudgetMicros: micros } });
    await expect(save).toBeEnabled();
  }
});

test('a local provider cap error returns keyboard focus and correction guidance to the amount', async ({ page }) => {
  const { budget, writes } = await openCatalog(page);
  const save = page.getByRole('button', { name: 'Save budget' });
  const message = 'Monthly budget: use increments of $0.000001 (up to six decimal places).';
  await budget.fill('0.0000009');
  await budget.press('Tab');
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(budget).toBeFocused();
  await expect(budget).toBeInViewport({ ratio: 1 });
  await expect(budget).toHaveValue('0.0000009');
  await expect(budget).toHaveAttribute('aria-invalid', 'true');
  await expect(budget).toHaveAccessibleDescription(message + ' Draft amount · Last reported cap: $10');
  await expect(page.getByRole('alert').filter({ hasText: message })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12');
  await expect(budget).toHaveValue('12');
  await expect(budget).not.toHaveAttribute('aria-invalid', 'true');
  await expect(budget).toHaveAccessibleDescription('Draft amount · Last reported cap: $10');
  await expect(page.getByText(message)).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('untouched caps follow refresh; a dirty provider budget survives refresh until explicitly saved', async ({ page }) => {
  const { budget, refresh, writes } = await openCatalog(page);
  await refresh(18);
  await expect(budget).toHaveValue('18');
  await budget.fill('42.50');
  await refresh(25);
  await expect(budget).toHaveValue('42.50');
  await expect(budget).toHaveAccessibleDescription('Draft amount · Last reported cap: $25');
  // Even a coincidentally matching refresh is not a save acknowledgment.
  await refresh(42.5);
  await refresh(26);
  await expect(budget).toHaveValue('42.50');
  expect(writes).toEqual([]);
  const save = page.getByRole('button', { name: 'Save budget' });
  await save.click();
  await expect.poll(() => writes).toEqual([{ path: '/v1/admin/connections/harbor', method: 'PATCH', payload: { monthlyBudgetMicros: 42_500_000 } }]);
  await expect(save).toBeEnabled();
  await refresh(48);
  await expect(budget).toHaveValue('48');
  await expect(budget).toHaveAccessibleDescription('');
  expect(writes).toHaveLength(1);
});

test('provider and verified identity changes never carry the previous budget draft', async ({ page }) => {
  const { budget, model, refresh, writes } = await openCatalog(page);
  await budget.fill('42');
  await page.locator('.tableRow').filter({ hasText: 'reef' }).click();
  await expect(budget).toHaveValue('70');
  await page.locator('.tableRow').filter({ hasText: 'harbor' }).click();
  await expect(budget).toHaveValue('10');
  await budget.fill('81');
  model.email = 'next@example.test';
  await refresh(10, true);
  await expect(page.locator('.tenantSwitch strong')).toHaveText(model.email);
  await expect(budget).toHaveValue('10');
  expect(writes).toEqual([]);
});
