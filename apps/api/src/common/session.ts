import {createParamDecorator, ExecutionContext, ForbiddenException, UnauthorizedException} from '@nestjs/common';
import type {ActiveSession, AuthUser, Side} from '@ec-desk/shared';

export interface AuthenticatedSession extends ActiveSession {
  user: AuthUser;
  ip?: string;
}

export function buildSessionFromUser(user: AuthUser, ip?: string): AuthenticatedSession {
  const seatMap: Record<string, ActiveSession['deskSeat']> = {
    desk_trader: '交易台',
    desk_sales: '覆盖销售',
    desk_ops: '存续运营',
    desk_control: '合规风控',
    desk_finance: '收入财务',
    desk_product: '交易台',
    desk_admin: '交易台',
  };
  return {
    side: user.side,
    buyerOrgId: user.side === 'buyer' ? user.orgId : '',
    issuerOrgId: user.side === 'issuer' ? user.orgId : '',
    deskSeat: seatMap[user.roleCode] || '交易台',
    user,
    ip,
  };
}

export const SessionCtx = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedSession => {
  const req = ctx.switchToHttp().getRequest();
  if (!req.user) {
    throw new UnauthorizedException('请先登录');
  }
  return buildSessionFromUser(req.user as AuthUser, req.ip);
});

export function requireSide(session: ActiveSession, ...allowed: Side[]) {
  if (!allowed.includes(session.side)) {
    throw new ForbiddenException(`当前账号所属边（${session.side}）无权执行此操作`);
  }
}
