import {Inject, Injectable} from '@nestjs/common';
import type {ActiveSession, AuthUser} from '@ec-desk/shared';
import {PrismaService} from '../infra/prisma.service';
import {nowLabel} from './mappers';

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async log(
    session: ActiveSession & {user?: AuthUser; ip?: string},
    action: string,
    targetType: string,
    targetId: string,
    detail: string,
  ) {
    const user = session.user;
    await this.prisma.auditLog.create({
      data: {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorUserId: user?.id ?? null,
        actorEmail: user?.email ?? null,
        actorRole: user?.roleCode ?? null,
        actorSide: session.side,
        actorOrgId: user?.orgId || (session.side === 'buyer' ? session.buyerOrgId : session.issuerOrgId || 'org-desk'),
        action,
        targetType,
        targetId,
        detail,
        ip: session.ip ?? null,
        createdAt: nowLabel(),
      },
    });
  }

  async logAuthEvent(
    actor: Partial<Pick<AuthUser, 'id' | 'email' | 'roleCode' | 'side' | 'orgId'>>,
    action: string,
    targetId: string,
    detail: string,
    ip?: string,
  ) {
    await this.prisma.auditLog.create({
      data: {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorUserId: actor.id ?? null,
        actorEmail: actor.email ?? null,
        actorRole: actor.roleCode ?? null,
        actorSide: actor.side ?? 'unknown',
        actorOrgId: actor.orgId ?? 'unknown',
        action,
        targetType: 'auth',
        targetId,
        detail,
        ip: ip ?? null,
        createdAt: nowLabel(),
      },
    });
  }
}
