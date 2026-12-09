import {expect, test} from '@playwright/test';
import {ACCOUNTS, API_URL, apiLogin, uiLogin} from './helpers';

const writeApiUrl = process.env.E2E_WRITE_API_URL || API_URL;

for (const width of [1440, 375]) {
  test(`收入台账通过实时通知刷新（${width}px）`, async ({page, request}, testInfo) => {
    const token = await apiLogin(request, ACCOUNTS.deskAdmin);
    const headers = {Authorization: `Bearer ${token}`};
    await page.setViewportSize({width, height: 900});
    await uiLogin(page, ACCOUNTS.deskAdmin);

    const stream = page.waitForResponse(response => response.url().includes('/api/events/stream?ticket=') && response.ok());
    await page.goto('/desk/revenue');
    await expect(page.getByRole('heading', {name: /收入.*台账/})).toBeVisible();
    await stream;
    const created = await request.post(`${writeApiUrl}/orders/offline`, {headers, data: {
      source: 'external', buyerOrgId: 'org-eam-1', endClientId: 'ec-1', issuerOrgId: 'org-jpm',
      productCode: 'FCN', productName: 'FCN', underlying: 'NVDA.US', tenor: '2', currency: 'HKD',
      notional: 100_000, clientPrice: 12, nakedPrice: 11, uf: 1,
    }});
    expect(created.ok(), await created.text()).toBe(true);
    const {code} = await created.json();
    await expect(page.getByText(code, {exact: true}).filter({visible: true})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'HKD', exact: true})).toBeVisible();
    await page.screenshot({path: testInfo.outputPath(`revenue-${width}.png`)});
  });

  test(`询价可在服务器按编号检索（${width}px）`, async ({page, request}, testInfo) => {
    const token = await apiLogin(request, ACCOUNTS.deskAdmin);
    const headers = {Authorization: `Bearer ${token}`};
    await page.setViewportSize({width, height: 900});
    await uiLogin(page, ACCOUNTS.deskAdmin);
    const list = await request.get(`${API_URL}/rfqs?pageSize=1`, {headers});
    expect(list.ok()).toBe(true);
    const rfq = (await list.json()).items[0];
    expect(rfq.code).toBeTruthy();
    await page.goto('/desk/rfq');
    await expect(page.getByRole('heading', {name: /分销台询价/})).toBeVisible();
    const keyword = page.getByPlaceholder(/搜单号/);
    const filtered = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/rfqs' && new URL(response.url()).searchParams.get('keyword') === rfq.code);
    await keyword.fill(rfq.code);
    expect((await (await filtered).json()).total).toBe(1);
    await expect(page.locator('.row-card').filter({hasText: rfq.code})).toBeVisible();
    await keyword.fill('');
    await expect(page.locator('.row-card').nth(1)).toBeVisible();
    await page.screenshot({path: testInfo.outputPath(`desk-rfq-${width}.png`)});
  });
}
