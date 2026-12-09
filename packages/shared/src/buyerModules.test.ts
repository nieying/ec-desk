import {describe, expect, it} from 'vitest';
import {
  defaultBuyerBusinessModules,
  detectDisablingBuyerApprovalCapability,
  formatBuyerApprovalDisableBlockMessage,
  normalizeBuyerBusinessModules,
  orgCanAccessBuyerRoute,
  orgHasBuyerFeature,
  orgHasBuyerModule,
  summarizeBuyerModules,
} from './buyerModules';

describe('buyerBusinessModules', () => {
  it('缺省 / null 规范化为全模块全子功能开通', () => {
    const full = defaultBuyerBusinessModules();
    expect(normalizeBuyerBusinessModules(null)).toEqual(full);
    expect(normalizeBuyerBusinessModules(undefined)).toEqual(full);
    expect(orgHasBuyerModule({roleType: 'buyer'}, 'rfq')).toBe(true);
    expect(orgHasBuyerFeature({roleType: 'buyer'}, 'rfq', 'share')).toBe(true);
  });

  it('关闭模块后子功能一律不可用', () => {
    const raw = defaultBuyerBusinessModules();
    raw.order.enabled = false;
    const org = {roleType: 'buyer' as const, buyerBusinessModules: raw};
    expect(orgHasBuyerModule(org, 'order')).toBe(false);
    expect(orgHasBuyerFeature(org, 'order', 'approve')).toBe(false);
    expect(orgHasBuyerModule(org, 'rfq')).toBe(true);
  });

  it('模块开着但子功能关掉时仅挡该子功能', () => {
    const raw = defaultBuyerBusinessModules();
    raw.rfq.features.share = false;
    const org = {roleType: 'buyer' as const, buyerBusinessModules: raw};
    expect(orgHasBuyerModule(org, 'rfq')).toBe(true);
    expect(orgHasBuyerFeature(org, 'rfq', 'share')).toBe(false);
    expect(orgHasBuyerFeature(org, 'rfq', 'export')).toBe(true);
  });

  it('询价页路由在 rfq 或 daily 任一开通时可进', () => {
    const onlyDaily = defaultBuyerBusinessModules();
    onlyDaily.rfq.enabled = false;
    const org = {roleType: 'buyer' as const, buyerBusinessModules: onlyDaily};
    expect(orgCanAccessBuyerRoute(org, '/buyer/rfq')).toBe(true);

    onlyDaily.daily.enabled = false;
    expect(orgCanAccessBuyerRoute(org, '/buyer/rfq')).toBe(false);
    expect(orgCanAccessBuyerRoute(org, '/buyer/clients')).toBe(true);
  });

  it('机构未解析时业务路由拒绝直链，治理页仍可进', () => {
    expect(orgCanAccessBuyerRoute(null, '/buyer/orders')).toBe(false);
    expect(orgCanAccessBuyerRoute(undefined, '/buyer/rfq')).toBe(false);
    expect(orgCanAccessBuyerRoute(null, '/buyer/clients')).toBe(true);
  });

  it('非买方机构不套模块限制', () => {
    expect(orgHasBuyerModule({roleType: 'desk'}, 'rfq')).toBe(true);
    expect(orgHasBuyerFeature({roleType: 'issuer'}, 'order', 'approve')).toBe(true);
  });

  it('卡片缩略文案列出已开模块', () => {
    const raw = defaultBuyerBusinessModules();
    raw.marketplace.enabled = false;
    raw.lifecycle.enabled = false;
    expect(summarizeBuyerModules({roleType: 'buyer', buyerBusinessModules: raw})).toBe(
      '询价 · 每日报价 · 交易订单',
    );
  });

  it('检测关闭审批开关 / 订单模块 / 审批子功能', () => {
    const full = defaultBuyerBusinessModules();
    expect(
      detectDisablingBuyerApprovalCapability({
        existingOrderApprovalEnabled: true,
        nextOrderApprovalEnabled: false,
      }).reasons,
    ).toEqual(['order_approval_switch']);

    const noApprove = defaultBuyerBusinessModules();
    noApprove.order.features.approve = false;
    expect(
      detectDisablingBuyerApprovalCapability({
        existingModules: full,
        nextModules: noApprove,
      }).reasons,
    ).toEqual(['order_approve_feature']);

    const noOrder = defaultBuyerBusinessModules();
    noOrder.order.enabled = false;
    expect(
      detectDisablingBuyerApprovalCapability({
        existingModules: full,
        nextModules: noOrder,
      }).reasons,
    ).toEqual(['order_module']);

    expect(
      detectDisablingBuyerApprovalCapability({
        existingOrderApprovalEnabled: false,
        nextOrderApprovalEnabled: false,
        existingModules: full,
        nextModules: full,
      }).disabling,
    ).toBe(false);

    expect(formatBuyerApprovalDisableBlockMessage(2, ['order_approval_switch'])).toMatch(/2 笔/);
  });
});
