import {expect, type APIRequestContext, type Page} from '@playwright/test';

export const API_URL = process.env.E2E_API_URL || 'http://127.0.0.1:3001/api';
export const SEED_PASSWORD = process.env.E2E_SEED_PASSWORD || 'EasyConnect#2026';

export const ACCOUNTS = {
  deskAdmin: 'admin@easyconnect.io',
  buyerAdmin: 'admin@helvetia-eam.ch',
} as const;

export const HELVETIA_ORG_ID = 'org-eam-1';

type ModuleConfig = {enabled: boolean; features: Record<string, boolean>};
export type BuyerBusinessModules = Record<string, ModuleConfig>;

/** 与 shared BUYER_BUSINESS_MODULE_CATALOG 默认全开对齐（e2e 避免依赖 shared ESM） */
export function defaultBuyerBusinessModules(): BuyerBusinessModules {
  return {
    rfq: {enabled: true, features: {create: true, export: true, share: true, place_order: true}},
    daily: {enabled: true, features: {view: true, place_order: true}},
    marketplace: {enabled: true, features: {create: true, join: true}},
    order: {enabled: true, features: {approve: true, amend: true, export: true, split: true}},
    lifecycle: {enabled: true, features: {unwind: true, export: true}},
  };
}

export async function apiLogin(request: APIRequestContext, email: string, password = SEED_PASSWORD) {
  const res = await request.post(`${API_URL}/auth/login`, {
    data: {email, password},
  });
  expect(res.ok(), `login ${email} failed: ${res.status()}`).toBeTruthy();
  const body = await res.json();
  expect(body.status).toBe('authenticated');
  return body.accessToken as string;
}

export async function patchBuyerModules(
  request: APIRequestContext,
  deskToken: string,
  orgId: string,
  modules: BuyerBusinessModules,
) {
  const res = await request.patch(`${API_URL}/orgs/${orgId}`, {
    headers: {Authorization: `Bearer ${deskToken}`},
    data: {buyerBusinessModules: modules},
  });
  expect(res.ok(), `patch org modules failed: ${res.status()} ${await res.text()}`).toBeTruthy();
}

/** 关闭询价分享 + 订单导出，其余保持默认全开 */
export function modulesShareAndOrderExportOff(): BuyerBusinessModules {
  const mods = defaultBuyerBusinessModules();
  mods.rfq.features.share = false;
  mods.order.features.export = false;
  return mods;
}

/** 关闭交易订单整模块（用于侧栏门控） */
export function modulesOrderOff(): BuyerBusinessModules {
  const mods = defaultBuyerBusinessModules();
  mods.order.enabled = false;
  return mods;
}

async function fillElInput(page: Page, testId: string, value: string) {
  const root = page.getByTestId(testId);
  const input = root.locator('input').first();
  if (await input.count()) {
    await input.fill(value);
  } else {
    await root.fill(value);
  }
}

export async function uiLogin(page: Page, email: string, password = SEED_PASSWORD) {
  await page.goto('/login');
  await fillElInput(page, 'login-email', email);
  await fillElInput(page, 'login-password', password);
  await page.getByTestId('login-submit').click();
  await expect(page).not.toHaveURL(/\/login/, {timeout: 20_000});
}

export async function uiLogout(page: Page) {
  const logout = page.getByTestId('btn-logout');
  if (await logout.count()) {
    await logout.click();
  } else {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto('/login');
  }
  await expect(page).toHaveURL(/\/login/, {timeout: 15_000});
}
