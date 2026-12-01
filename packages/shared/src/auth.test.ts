import {describe, expect, it} from 'vitest';
import {defaultHomeRouteForUser, hasAnyPermission, hasPermission, SYSTEM_ROLES} from './auth';

describe('三边岗位 RBAC 权限矩阵', () => {
  const byCode = (code: string) => SYSTEM_ROLES.find((r) => r.code === code)!;

  it('所有买方岗位严禁查看内部价，且买方管理员不能开通产品白名单', () => {
    const buyerRoles = SYSTEM_ROLES.filter((r) => r.side === 'buyer');
    expect(buyerRoles.length).toBe(5);
    for (const role of buyerRoles) {
      expect(role.canViewInternalPrice).toBe(false);
      expect(role.permissions).not.toContain('org:manage');
      expect(role.permissions).not.toContain('rfq:release');
      expect(role.permissions).not.toContain('finance:read');
    }
    expect(byCode('buyer_advisor').defaultDataScope).toBe('self');
    expect(byCode('buyer_cio').defaultDataScope).toBe('org');
    expect(byCode('buyer_compliance').permissions).toContain('order:approve');
    expect(byCode('buyer_compliance').permissions).not.toContain('rfq:create');
  });

  it('分销台内部价仅交易台、财务与管理员可见，运营与合规不可改价', () => {
    expect(byCode('desk_trader').canViewInternalPrice).toBe(true);
    expect(byCode('desk_finance').canViewInternalPrice).toBe(true);
    expect(byCode('desk_admin').canViewInternalPrice).toBe(true);

    expect(byCode('desk_ops').canViewInternalPrice).toBe(false);
    expect(byCode('desk_ops').permissions).not.toContain('rfq:release');
    expect(byCode('desk_control').canViewInternalPrice).toBe(false);
    expect(byCode('desk_control').permissions).not.toContain('rfq:release');

    expect(byCode('desk_finance').permissions).toContain('finance:read');
    expect(byCode('desk_finance').permissions).not.toContain('rfq:dispatch');
    expect(byCode('desk_finance').permissions).not.toContain('rfq:release');
    expect(byCode('desk_sales').defaultDataScope).toBe('covered_orgs');
  });

  it('发行商按岗位严格拆分：报价员 / 发行运营 / 计算代理人 / 管理员', () => {
    expect(byCode('issuer_quoter').permissions).toContain('rfq:reply');
    expect(byCode('issuer_quoter').permissions).toContain('order:last_look');
    expect(byCode('issuer_quoter').permissions).not.toContain('lifecycle:observe');

    expect(byCode('issuer_ops').permissions).toContain('order:settle');
    expect(byCode('issuer_ops').permissions).not.toContain('rfq:reply');

    expect(byCode('issuer_calc_agent').permissions).toEqual(['lifecycle:read', 'lifecycle:observe']);
  });

  it('权限判断与默认首页路由正确', () => {
    const finance = byCode('desk_finance');
    expect(hasPermission(finance, 'finance:read')).toBe(true);
    expect(hasPermission(finance, 'rfq:release')).toBe(false);
    expect(hasAnyPermission(finance, ['rfq:release', 'finance:read'])).toBe(true);
    expect(defaultHomeRouteForUser({side: 'desk', permissions: finance.permissions})).toBe('/desk/orders');

    const calc = byCode('issuer_calc_agent');
    expect(defaultHomeRouteForUser({side: 'issuer', permissions: calc.permissions})).toBe('/issuer/lifecycle');
  });
});
