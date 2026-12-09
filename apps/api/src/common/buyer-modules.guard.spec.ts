import {ForbiddenException} from '@nestjs/common';
import {describe, expect, it} from 'vitest';
import {defaultBuyerBusinessModules} from '@ec-desk/shared';
import {assertBuyerModule} from './buyer-modules.guard';
import type {AuthenticatedSession} from './session';

function buyerSession(): AuthenticatedSession {
  return {
    side: 'buyer',
    buyerOrgId: 'org-eam-1',
    issuerOrgId: '',
    deskSeat: '',
    user: {
      id: 'u1',
      email: 'a@b.com',
      displayName: 'Alice',
      orgId: 'org-eam-1',
      side: 'buyer',
      roleCode: 'buyer_advisor',
      roleName: '投顾',
      permissions: [],
      canViewInternalPrice: false,
      dataScope: 'org',
      coveredOrgIds: [],
      mustChangePassword: false,
      totpEnabled: false,
      status: 'active',
      createdAt: '',
    },
  };
}

describe('assertBuyerModule', () => {
  it('desk 会话不受买方模块限制', () => {
    const desk = {...buyerSession(), side: 'desk' as const};
    expect(() => assertBuyerModule(desk, {roleType: 'buyer', buyerBusinessModules: defaultBuyerBusinessModules()}, 'order')).not.toThrow();
  });

  it('买方关闭 order 模块时下单断言失败', () => {
    const mods = defaultBuyerBusinessModules();
    mods.order.enabled = false;
    expect(() =>
      assertBuyerModule(buyerSession(), {roleType: 'buyer', buyerBusinessModules: mods}, 'order'),
    ).toThrow(ForbiddenException);
  });

  it('买方关闭 rfq.share 子功能时断言失败', () => {
    const mods = defaultBuyerBusinessModules();
    mods.rfq.features.share = false;
    expect(() =>
      assertBuyerModule(buyerSession(), {roleType: 'buyer', buyerBusinessModules: mods}, 'rfq', 'share'),
    ).toThrow(/rfq\.share/);
  });

  it('买方关闭 order.export 子功能时断言失败', () => {
    const mods = defaultBuyerBusinessModules();
    mods.order.features.export = false;
    expect(() =>
      assertBuyerModule(buyerSession(), {roleType: 'buyer', buyerBusinessModules: mods}, 'order', 'export'),
    ).toThrow(/order\.export/);
  });

  it('在途审批只校验 order 模块时，approve 子功能关闭仍可通过模块断言', () => {
    const mods = defaultBuyerBusinessModules();
    mods.order.features.approve = false;
    expect(() =>
      assertBuyerModule(buyerSession(), {roleType: 'buyer', buyerBusinessModules: mods}, 'order'),
    ).not.toThrow();
  });
});
