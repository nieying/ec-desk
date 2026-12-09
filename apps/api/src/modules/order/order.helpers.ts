import {ForbiddenException} from '@nestjs/common';
import {
  canActAsIssuerExecution,
  formatOrderModDisplayValue,
  type OrderFieldChange,
  type OrderModificationRecord,
  type TradeOrder,
} from '@ec-desk/shared';
import {nowLabel} from '../../common/mappers';
import type {AuthenticatedSession} from '../../common/session';

export function isSelfDirectedUser(session: AuthenticatedSession): boolean {
  return Boolean(session.side === 'buyer' && session.user.linkedEndClientId);
}

export function buildModRecord(
  session: AuthenticatedSession,
  action: OrderModificationRecord['action'],
  reason: string,
  changes: OrderFieldChange[] = [],
): OrderModificationRecord {
  return {
    id: `mod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    at: nowLabel(),
    actorName: session.user.displayName || session.user.email,
    actorRole: session.user.roleName || session.user.roleCode,
    actorSide: session.side,
    action,
    reason: reason.trim() || action,
    changes: changes.map((c) => ({
      ...c,
      oldValue: formatOrderModDisplayValue(c.field, c.oldValue),
      newValue: formatOrderModDisplayValue(c.field, c.newValue),
    })),
  };
}

export function appendMod(
  existing: unknown,
  record: OrderModificationRecord,
): OrderModificationRecord[] {
  const list = Array.isArray(existing) ? (existing as OrderModificationRecord[]) : [];
  return [record, ...list];
}

export function channelTag(
  channel: 'issuer_portal' | 'desk_proxy' | 'buyer_own_proxy' | 'issuer_api',
): string {
  return {
    issuer_portal: '发行商门户',
    desk_proxy: '分销台代录回执',
    buyer_own_proxy: '自有合约 · 买方代录回执',
    issuer_api: '投行直连 API 自动回执',
  }[channel];
}

/** 统一校验发行商侧执行/代录权限；返回可执行通道 */
export function assertIssuerExecutionAccess(
  session: AuthenticatedSession,
  order: Pick<TradeOrder, 'contractMode'>,
): 'issuer_portal' | 'desk_proxy' | 'buyer_own_proxy' | 'issuer_api' {
  const access = canActAsIssuerExecution(order, session.side, {
    isSelfDirectedEndClient: isSelfDirectedUser(session),
  });
  if (!access.allowed) {
    throw new ForbiddenException(access.reason || '当前角色无权代录发行商回执');
  }
  return access.channel!;
}
