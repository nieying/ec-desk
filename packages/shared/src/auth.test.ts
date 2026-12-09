import {describe, expect, it} from 'vitest';
import {
  defaultHomeRouteForUser,
  getPermissionsForSide,
  hasAnyPermission,
  hasPermission,
  PERMISSION_CATALOG,
  SYSTEM_ROLES,
  validateRoleConfig,
} from './auth';

describe('5 角色 SaaS 三边 RBAC 权限矩阵', () => {
  const byCode = (code: string) => SYSTEM_ROLES.find((r) => r.code === code)!;

  it('系统包含 6 个标准业务角色（买方机构管理员 / 买方投顾 / 终端客户自助 / 交易台 / 平台管理员 / 发行商）', () => {
    expect(SYSTEM_ROLES.map((r) => r.code)).toEqual([
      'buyer_admin',
      'buyer_advisor',
      'buyer_end_client',
      'desk_trader',
      'desk_admin',
      'issuer_quoter',
    ]);
  });

  it('终端客户自助角色仅拥有本人询价/下单/改单/平仓/存续权限，严禁审批、拆单、管理客户合约或查看内部价', () => {
    const ec = byCode('buyer_end_client');
    expect(ec.side).toBe('buyer');
    expect(ec.canViewInternalPrice).toBe(false);
    expect(ec.defaultDataScope).toBe('self');
    expect(ec.permissions).toContain('rfq:create');
    expect(ec.permissions).toContain('order:create');
    expect(ec.permissions).toContain('order:amend');
    expect(ec.permissions).toContain('order:unwind');
    expect(ec.permissions).toContain('lifecycle:read');
    expect(ec.permissions).not.toContain('order:approve');
    expect(ec.permissions).not.toContain('order:split');
    expect(ec.permissions).not.toContain('client:manage');
    expect(ec.permissions).not.toContain('contract:manage');
    expect(ec.permissions).not.toContain('user:manage');
    expect(ec.permissions).not.toContain('finance:read');
  });

  it('买方机构管理员可管理本机构用户、配置本机构合约与审批订单，但严禁查看内部价或管理全局机构', () => {
    const orgAdmin = byCode('buyer_admin');
    expect(orgAdmin.side).toBe('buyer');
    expect(orgAdmin.canViewInternalPrice).toBe(false);
    expect(orgAdmin.defaultDataScope).toBe('org');
    expect(orgAdmin.permissions).toContain('user:manage');
    expect(orgAdmin.permissions).toContain('contract:manage');
    expect(orgAdmin.permissions).toContain('order:approve');
    expect(orgAdmin.permissions).toContain('rfq:create');
    expect(orgAdmin.permissions).toContain('marketplace:join');
    expect(orgAdmin.permissions).not.toContain('org:manage');
    expect(orgAdmin.permissions).not.toContain('rfq:release');
    expect(orgAdmin.permissions).not.toContain('finance:read');
    expect(orgAdmin.permissions).not.toContain('system:reset');
  });

  it('买方投顾可读取本机构合约并执行询价/下单/Tap-on/存续，严禁管理用户/合约或查看内部价', () => {
    const buyer = byCode('buyer_advisor');
    expect(buyer.side).toBe('buyer');
    expect(buyer.canViewInternalPrice).toBe(false);
    expect(buyer.defaultDataScope).toBe('self');
    expect(buyer.permissions).toContain('rfq:create');
    expect(buyer.permissions).toContain('order:create');
    expect(buyer.permissions).toContain('marketplace:join');
    expect(buyer.permissions).toContain('contract:read');
    expect(buyer.permissions).not.toContain('contract:manage');
    expect(buyer.permissions).not.toContain('order:approve');
    expect(buyer.permissions).not.toContain('org:manage');
    expect(buyer.permissions).not.toContain('rfq:release');
    expect(buyer.permissions).not.toContain('finance:read');
    expect(buyer.permissions).not.toContain('user:manage');
  });

  it('分销台交易台负责撮合加价与存续跟进，管理员兜底审批、财务与全局运维', () => {
    const trader = byCode('desk_trader');
    const admin = byCode('desk_admin');

    expect(trader.canViewInternalPrice).toBe(true);
    expect(trader.permissions).toContain('rfq:dispatch');
    expect(trader.permissions).toContain('rfq:release');
    expect(trader.permissions).toContain('order:settle');
    expect(trader.permissions).toContain('lifecycle:observe');
    expect(trader.permissions).not.toContain('finance:read');
    expect(trader.permissions).not.toContain('user:manage');
    expect(trader.permissions).not.toContain('org:manage');
    expect(trader.permissions).not.toContain('system:reset');

    expect(admin.canViewInternalPrice).toBe(true);
    expect(admin.permissions).toContain('order:approve');
    expect(admin.permissions).toContain('finance:read');
    expect(admin.permissions).toContain('org:manage');
    expect(admin.permissions).toContain('user:manage');
    expect(admin.permissions).toContain('audit:read');
  });

  it('发行商单角色覆盖报价、Last Look、定盘与 Final TS、ISIN 分配起息与计算代理存续确认', () => {
    const issuer = byCode('issuer_quoter');
    expect(issuer.side).toBe('issuer');
    expect(issuer.defaultDataScope).toBe('org');
    expect(issuer.permissions).toEqual([
      'rfq:read',
      'rfq:reply',
      'order:read',
      'order:amend',
      'order:last_look',
      'order:confirm_ts',
      'order:settle',
      'lifecycle:read',
      'lifecycle:observe',
    ]);
    expect(issuer.permissions).not.toContain('rfq:release');
    expect(issuer.permissions).not.toContain('finance:read');
    expect(issuer.permissions).not.toContain('user:manage');
    expect(issuer.permissions).not.toContain('order:split');
  });

  it('权限判断与三边默认首页路由正确', () => {
    const trader = byCode('desk_trader');
    expect(hasPermission(trader, 'rfq:release')).toBe(true);
    expect(hasPermission(trader, 'finance:read')).toBe(false);
    expect(hasAnyPermission(trader, ['finance:read', 'rfq:release'])).toBe(true);

    expect(defaultHomeRouteForUser({side: 'buyer', permissions: byCode('buyer_advisor').permissions})).toBe('/buyer/rfq');
    expect(defaultHomeRouteForUser({side: 'desk', permissions: trader.permissions})).toBe('/desk/rfq');
    expect(defaultHomeRouteForUser({side: 'desk', permissions: byCode('desk_admin').permissions})).toBe('/desk/rfq');
    expect(defaultHomeRouteForUser({side: 'issuer', permissions: byCode('issuer_quoter').permissions})).toBe('/issuer/rfq');
  });

  it('仅持有财务和内部价双重权限时才将收入台账作为分销台首页', () => {
    expect(defaultHomeRouteForUser({side: 'desk', permissions: ['finance:read'], canViewInternalPrice: true})).toBe('/desk/revenue');
    expect(defaultHomeRouteForUser({side: 'desk', permissions: ['finance:read'], canViewInternalPrice: false})).toBe('/security');
    expect(defaultHomeRouteForUser({side: 'desk', permissions: ['org:read'], canViewInternalPrice: true})).toBe('/desk/orgs');
  });

  it('所有内置角色权限均在 PERMISSION_CATALOG 中注册且通过 validateRoleConfig 校验', () => {
    const catalogKeys = new Set(PERMISSION_CATALOG.map((p) => p.key));
    expect(catalogKeys.size).toBe(PERMISSION_CATALOG.length);
    for (const role of SYSTEM_ROLES) {
      for (const perm of role.permissions) {
        expect(catalogKeys.has(perm)).toBe(true);
      }
      const normalized = validateRoleConfig(role);
      expect(normalized.permissions).toEqual(role.permissions);
    }
    expect(getPermissionsForSide('buyer').some((p) => p.key === 'rfq:release')).toBe(false);
    expect(getPermissionsForSide('issuer').some((p) => p.key === 'finance:read')).toBe(false);
  });

  it('validateRoleConfig 严格拦截买方内部价、跨边越权、非法数据范围与平台管理员自锁', () => {
    // 正常去重与标准化
    const ok = validateRoleConfig({
      side: 'desk',
      name: '  财务只读岗  ',
      description: '  仅看台账与订单  ',
      permissions: ['order:read', 'finance:read', 'order:read'],
      canViewInternalPrice: true,
      defaultDataScope: 'all',
    });
    expect(ok.name).toBe('财务只读岗');
    expect(ok.permissions).toEqual(['order:read', 'finance:read']);

    // 买方严禁开启内部价
    expect(() =>
      validateRoleConfig({
        side: 'buyer',
        name: '买方测试',
        permissions: ['rfq:read'],
        canViewInternalPrice: true,
        defaultDataScope: 'self',
      }),
    ).toThrow(/买方岗位严禁开启内部价/);

    // 跨边越权：买方不能拿到 rfq:release 或 finance:read
    expect(() =>
      validateRoleConfig({
        side: 'buyer',
        name: '越权买方',
        permissions: ['rfq:read', 'rfq:release'],
        canViewInternalPrice: false,
        defaultDataScope: 'org',
      }),
    ).toThrow(/不可授予权限点/);

    // 发行商不能配置 self 或 all 数据范围
    expect(() =>
      validateRoleConfig({
        side: 'issuer',
        name: '越界发行商',
        permissions: ['rfq:read'],
        canViewInternalPrice: true,
        defaultDataScope: 'all',
      }),
    ).toThrow(/不支持默认数据范围/);

    // 空权限拦截
    expect(() =>
      validateRoleConfig({
        side: 'desk',
        name: '空岗位',
        permissions: [],
        canViewInternalPrice: false,
        defaultDataScope: 'all',
      }),
    ).toThrow(/至少需要勾选 1 项/);

    // 平台管理员防自锁：不可移除 user:manage
    expect(() =>
      validateRoleConfig({
        code: 'desk_admin',
        side: 'desk',
        name: '平台管理员',
        permissions: ['rfq:read', 'user:read'],
        canViewInternalPrice: true,
        defaultDataScope: 'all',
      }),
    ).toThrow(/必须保留核心治理权限/);
  });
});
