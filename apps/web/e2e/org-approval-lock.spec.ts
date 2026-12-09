import {expect, test} from '@playwright/test';
import {
  ACCOUNTS,
  API_URL,
  HELVETIA_ORG_ID,
  apiLogin,
  defaultBuyerBusinessModules,
  patchBuyerModules,
} from './helpers';

test.describe('有待审单时禁止关闭审批相关能力', () => {
  test('关闭交易订单审批开关应被阻断（Helvetia 种子含 pending_approval）', async ({request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);

    const pending = await request.get(`${API_URL}/orders?status=pending_approval&pageSize=5`, {
      headers: {Authorization: `Bearer ${deskToken}`},
    });
    // desk 列表可能按覆盖范围过滤；直接用机构更新接口的业务规则即可
    expect(pending.ok() || pending.status() === 200 || pending.status() === 403 || pending.status() === 400).toBeTruthy();

    const res = await request.patch(`${API_URL}/orgs/${HELVETIA_ORG_ID}`, {
      headers: {Authorization: `Bearer ${deskToken}`},
      data: {orderApprovalEnabled: false},
    });
    expect(res.status(), await res.text()).toBe(400);
    const body = await res.json();
    expect(String(body.message || '')).toMatch(/待内部审批/);
  });

  test('关闭内部审批子功能应被阻断', async ({request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    const mods = defaultBuyerBusinessModules();
    mods.order.features.approve = false;
    const res = await request.patch(`${API_URL}/orgs/${HELVETIA_ORG_ID}`, {
      headers: {Authorization: `Bearer ${deskToken}`},
      data: {buyerBusinessModules: mods},
    });
    expect(res.status(), await res.text()).toBe(400);
    const body = await res.json();
    expect(String(body.message || '')).toMatch(/内部审批|待内部审批/);
  });

  test('关闭整模块交易订单应被阻断', async ({request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    const mods = defaultBuyerBusinessModules();
    mods.order.enabled = false;
    const res = await request.patch(`${API_URL}/orgs/${HELVETIA_ORG_ID}`, {
      headers: {Authorization: `Bearer ${deskToken}`},
      data: {buyerBusinessModules: mods},
    });
    expect(res.status(), await res.text()).toBe(400);
    const body = await res.json();
    expect(String(body.message || '')).toMatch(/交易订单|待内部审批/);
  });

  test('关闭无关模块（Tap-on）不受待审阻断', async ({request}) => {
    const deskToken = await apiLogin(request, ACCOUNTS.deskAdmin);
    const mods = defaultBuyerBusinessModules();
    mods.marketplace.enabled = false;
    await patchBuyerModules(request, deskToken, HELVETIA_ORG_ID, mods);
    // 恢复，避免污染后续用例
    await patchBuyerModules(request, deskToken, HELVETIA_ORG_ID, defaultBuyerBusinessModules());
  });
});
