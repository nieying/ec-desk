import {describe, expect, it} from 'vitest';
import {
  appendMod,
  assertIssuerExecutionAccess,
  buildModRecord,
  channelTag,
  isSelfDirectedUser,
} from './order.helpers';
import type {AuthenticatedSession} from '../../common/session';

function session(
  partial: Partial<AuthenticatedSession['user']> & {side?: AuthenticatedSession['side']},
): AuthenticatedSession {
  const side = partial.side || 'buyer';
  return {
    side,
    buyerOrgId: side === 'buyer' ? 'org-buyer' : '',
    issuerOrgId: side === 'issuer' ? 'org-issuer' : '',
    deskSeat: '交易台',
    user: {
      id: 'u1',
      email: 'a@b.com',
      displayName: 'Alice',
      roleCode: 'buyer_advisor',
      roleName: '投顾',
      orgId: 'org-buyer',
      side,
      permissions: [],
      dataScope: 'org',
      linkedEndClientId: partial.linkedEndClientId ?? null,
      canViewInternalPrice: false,
      coveredOrgIds: [],
      mustChangePassword: false,
      totpEnabled: false,
      ...partial,
    } as AuthenticatedSession['user'],
  };
}

describe('order.helpers', () => {
  it('isSelfDirectedUser 仅买方且绑定终端客户时为真', () => {
    expect(isSelfDirectedUser(session({side: 'buyer', linkedEndClientId: 'ec-1'}))).toBe(true);
    expect(isSelfDirectedUser(session({side: 'buyer', linkedEndClientId: ''}))).toBe(false);
    expect(isSelfDirectedUser(session({side: 'desk', linkedEndClientId: 'ec-1'}))).toBe(false);
  });

  it('buildModRecord / appendMod 维护修改历史栈，并把状态码写成中文', () => {
    const s = session({side: 'desk', displayName: 'Trader', roleName: '交易台'});
    const rec = buildModRecord(s, 'amend', '改规模', [
      {field: 'notional', label: '规模', oldValue: '1', newValue: '2'},
    ]);
    expect(rec.actorName).toBe('Trader');
    expect(rec.action).toBe('amend');
    expect(rec.changes).toHaveLength(1);

    const approveRec = buildModRecord(s, 'approve', '审批通过', [
      {field: 'status', label: '订单状态', oldValue: 'pending_approval', newValue: 'pending_last_look'},
    ]);
    expect(approveRec.changes[0].oldValue).toBe('待内部审批');
    expect(approveRec.changes[0].newValue).toBe('委托执行 / Last Look');

    const stacked = appendMod([rec], buildModRecord(s, 'cancel', '撤单'));
    expect(stacked).toHaveLength(2);
    expect(stacked[0].action).toBe('cancel');
  });

  it('channelTag 映射中文通道标签', () => {
    expect(channelTag('issuer_api')).toBe('投行直连 API 自动回执');
    expect(channelTag('desk_proxy')).toBe('分销台代录回执');
    expect(channelTag('buyer_own_proxy')).toBe('自有合约 · 买方代录回执');
    expect(channelTag('issuer_portal')).toBe('发行商门户');
  });

  it('assertIssuerExecutionAccess：desk 可代录平台合约，买方不可', () => {
    const desk = session({side: 'desk'});
    expect(assertIssuerExecutionAccess(desk, {contractMode: 'platform'})).toBe('desk_proxy');

    const buyer = session({side: 'buyer'});
    expect(() => assertIssuerExecutionAccess(buyer, {contractMode: 'platform'})).toThrow(/买方不可代录/);
  });
});
