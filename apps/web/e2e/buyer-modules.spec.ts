import {expect, test} from '@playwright/test';
import {
  ACCOUNTS,
  API_URL,
  HELVETIA_ORG_ID,
  apiLogin,
  defaultBuyerBusinessModules,
  modulesOrderOff,
  modulesShareAndOrderExportOff,
  patchBuyerModules,
  uiLogin,
  uiLogout,
} from './helpers';

test.describe.configure({mode: 'serial'});

test.describe('买方机构业务模块门控', () => {
  test.afterEach(async ({page}) => {
    if (!page.url().includes('/login')) {
      await uiLogout(page).catch(() => undefined);
    }
  });

  test.afterAll(async ({request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    await patchBuyerModules(request, deskToken, HELVETIA_ORG_ID, defaultBuyerBusinessModules());
  });

  test('关闭询价分享与订单导出后，买方管理员看不到对应按钮', async ({page, request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    await patchBuyerModules(request, deskToken, HELVETIA_ORG_ID, modulesShareAndOrderExportOff());

    await uiLogin(page, ACCOUNTS.buyerAdmin);

    await page.goto('/buyer/rfq');
    await expect(page.getByRole('heading', {name: /询价/})).toBeVisible();

    await expect(page.getByTestId('btn-share-quote-img')).toHaveCount(0);
    await expect(page.getByTestId('btn-ladder-share-quote')).toHaveCount(0);
    await expect(page.getByTestId('btn-daily-share-quote')).toHaveCount(0);
    await expect(page.getByTestId('btn-open-rfq-export')).toBeVisible();

    await page.goto('/buyer/orders');
    await expect(page.getByRole('heading', {name: /订单/})).toBeVisible();
    await expect(page.getByTestId('btn-buyer-orders-export')).toHaveCount(0);
  });

  test('有待审单时关闭交易订单模块应被 API 阻断', async ({request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    const res = await request.patch(`${API_URL}/orgs/${HELVETIA_ORG_ID}`, {
      headers: {Authorization: `Bearer ${deskToken}`},
      data: {buyerBusinessModules: modulesOrderOff()},
    });
    expect(res.status(), await res.text()).toBe(400);
    const body = await res.json();
    expect(String(body.message || '')).toMatch(/待内部审批|交易订单/);
  });

  test('全开时订单导出按钮重新出现', async ({page, request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    await patchBuyerModules(request, deskToken, HELVETIA_ORG_ID, defaultBuyerBusinessModules());

    await uiLogin(page, ACCOUNTS.buyerAdmin);
    await page.goto('/buyer/orders');
    await expect(page.getByTestId('btn-buyer-orders-export')).toBeVisible();

    await page.goto('/buyer/rfq');
    await expect(page.getByTestId('btn-open-rfq-export')).toBeVisible();
  });

  test('关闭 Tap-on 模块后拼单入口消失', async ({page, request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    const mods = defaultBuyerBusinessModules();
    mods.marketplace.enabled = false;
    await patchBuyerModules(request, deskToken, HELVETIA_ORG_ID, mods);

    await uiLogin(page, ACCOUNTS.buyerAdmin);
    await expect(page.getByRole('link', {name: /Tap-on|拼单/})).toHaveCount(0);
    await page.goto('/buyer/marketplace');
    await expect(page).not.toHaveURL(/\/buyer\/marketplace/);
  });
});
