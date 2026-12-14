import { expect, test } from '@playwright/test';
import { cursorUsageFixture } from '../test/helpers/personal-usage-cursor.mjs';
import { fixtureResponses } from './fixtures/personal-usage';

const id = 'nightly-build';

test('member report keeps its key while inventory is late, fails, renames and removes it', async ({ page }) => {
  const ledger = await cursorUsageFixture({ rows: 0 });
  const firstRead = Promise.withResolvers<void>();
  let keys: { credentialId: string; name: string; enabled: boolean }[] | null = null;
  const reportReads: string[] = [];
  try {
    for (const [call, key] of [['nightly-1', id], ['nightly-2', id], ['release-1', 'release-build']]) {
      await ledger.ingest(call, { credential_id: key });
    }
    await page.clock.setFixedTime(new Date(ledger.now));
    await page.route('**/v1/**', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname.startsWith('/v1/session/usage/')) {
        if (request.method() === 'GET') reportReads.push(url.pathname + url.search);
        return route.fulfill({ json: await ledger.read(url.href, ledger.now, request.method()) });
      }
      expect(request.method()).toBe('GET');
      if (url.pathname === '/v1/session/credentials') {
        await firstRead.promise;
        return route.fulfill(keys ? { json: { credentials: keys } } : { status: 503, json: { error: { message: 'Key list unavailable' } } });
      }
      if (url.pathname.endsWith('/avatar')) return route.fulfill({ status: 204 });
      const body = fixtureResponses[url.pathname];
      return route.fulfill({ status: body ? 200 : 404, json: body ?? {} });
    });
    await page.goto('/dashboard/my-usage');
    const summary = page.getByRole('region', { name: 'Your personal usage' });
    const calls = summary.getByText('Model calls', { exact: true }).locator('+ dd');
    await expect(calls).toHaveText('3');
    const picker = page.getByRole('combobox', { name: 'Current own-key selector' });
    await expect(picker).toHaveValue('');
    await page.getByRole('button', { name: 'Compare keys', exact: true }).press('Enter');
    await page.getByRole('region', { name: 'Usage breakdown' }).getByRole('button', { name: id, exact: true }).press('Enter');
    await page.getByRole('tab', { name: 'Activity', exact: true }).press('Enter');
    const option = picker.locator('option:checked');
    const rows = page.getByRole('region', { name: 'Recent calls table' }).locator('tbody tr');
    async function checkReport() {
      await expect(picker).toHaveValue('key:' + id);
      await expect(summary).toContainText('Selected key = ' + id);
      await expect(calls).toHaveText('2');
      await expect(rows).toHaveCount(2);
      await expect(rows.getByText('Key: ' + id, { exact: true })).toHaveCount(2);
    }
    await checkReport();
    const reads = [...reportReads];
    await expect(picker).toHaveAccessibleDescription(/Loading key list/);
    await expect(option).toHaveText('Selected key: ' + id);
    firstRead.resolve();
    const retry = page.getByRole('button', { name: 'Retry refresh' });
    await expect(retry).toBeVisible();
    await expect(picker).toHaveAccessibleDescription(/Key list unavailable/);
    await expect(option).toHaveText('Selected key: ' + id);
    await checkReport();
    keys = [{ credentialId: id, name: 'Nightly jobs', enabled: true }];
    await retry.press('Enter');
    await expect(option).toHaveText('Current name: Nightly jobs — ' + id);
    let now = ledger.now;
    async function refreshInventory() {
      await page.clock.setFixedTime(new Date(now += 16_000));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    }
    keys[0].name = 'Build runner';
    await refreshInventory();
    await expect(picker).toHaveAccessibleDescription('Current key · ' + id + ' · Current name: Build runner');
    await checkReport();
    keys = null;
    await refreshInventory();
    await expect(retry).toBeVisible();
    await expect(option).toHaveText('Last known name: Build runner — ' + id);
    await expect(picker).toHaveAccessibleDescription(/Last known name: Build runner/);
    await checkReport();
    keys = [];
    await retry.press('Enter');
    await expect(picker).toHaveAccessibleDescription('Retained key · ' + id + ' · Not in current key list');
    await expect(option).toHaveText('Retained key: ' + id);
    await checkReport();
    keys = null;
    await refreshInventory();
    await expect(option).toHaveText('Selected key: ' + id);
    await expect(picker).toHaveAccessibleDescription('Selected key · ' + id + ' · Key list could not be refreshed.');
    await checkReport();
    expect(reportReads).toEqual(reads); // Refreshing names must not replace the report or Activity page.
  } finally {
    firstRead.resolve();
    await page.unrouteAll({ behavior: 'wait' });
    ledger.close();
  }
});
