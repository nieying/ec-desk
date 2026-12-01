import {Inject, Injectable, NotFoundException} from '@nestjs/common';
import type {EndClient} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {mapClient, mapOrg} from '../../common/mappers';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';

@Injectable()
export class OrgService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async toggleOrgProduct(session: AuthenticatedSession, orgId: string, productCode: string) {
    requireSide(session, 'desk');
    const org = await this.prisma.organization.findUnique({where: {id: orgId}});
    if (!org) throw new NotFoundException('机构不存在');
    const current = Array.isArray(org.allowedProducts) ? (org.allowedProducts as string[]) : [];
    const next = current.includes(productCode)
      ? current.filter((c) => c !== productCode)
      : [...current, productCode];
    const updated = await this.prisma.organization.update({
      where: {id: orgId},
      data: {allowedProducts: next as unknown as object},
    });
    await this.audit.log(session, 'ORG_TOGGLE_PRODUCT', 'org', orgId, `${productCode} -> ${next.includes(productCode)}`);
    return mapOrg(updated);
  }

  async addEndClient(session: AuthenticatedSession, input: Omit<EndClient, 'id'>) {
    requireSide(session, 'buyer', 'desk');
    const buyerOrgId = session.side === 'buyer' ? session.buyerOrgId : input.buyerOrgId;
    const advisorUserId =
      session.side === 'buyer' && session.user.dataScope === 'self'
        ? session.user.id
        : input.advisorUserId ?? (session.side === 'buyer' ? session.user.id : null);
    const created = await this.prisma.endClient.create({
      data: {
        id: `ec-${Date.now()}`,
        buyerOrgId,
        name: input.name,
        clientType: input.clientType,
        riskLevel: input.riskLevel,
        isPI: input.isPI,
        custodianOrgId: input.custodianOrgId,
        custodianAccount: input.custodianAccount,
        advisorUserId,
        advisorName: input.advisorName || session.user.displayName,
        ibOrgId: input.ibOrgId ?? null,
        ibRebateBps: input.ibRebateBps ?? null,
      },
    });
    await this.audit.log(session, 'CLIENT_CREATE', 'end_client', created.id, `${created.name}`);
    return mapClient(created);
  }
}
