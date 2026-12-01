import {BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {
  type ActiveSession,
  computeClientPrice,
  computeGrossMargin,
  projectRfqForSession,
  round2,
} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {mapDaily, mapRfq, nowLabel} from '../../common/mappers';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';

@Injectable()
export class RfqService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async submitBuyerRfq(
    session: AuthenticatedSession,
    input: {
      endClientId: string;
      discloseEndClient: boolean;
      productId: string;
      productCode: string;
      productName: string;
      solveKey: string;
      solveTitle: string;
      solveSuffix: string;
      notional: number;
      currency: string;
      terms: Record<string, string>;
    },
  ) {
    requireSide(session, 'buyer');
    const buyer = await this.prisma.organization.findUnique({where: {id: session.buyerOrgId}});
    if (!buyer) throw new NotFoundException('买方机构不存在');
    const allowed = Array.isArray(buyer.allowedProducts) ? (buyer.allowedProducts as string[]) : [];
    if (allowed.length && !allowed.includes(input.productCode)) {
      throw new ForbiddenException(`机构未开通产品 ${input.productCode} 的询价准入权限`);
    }
    const client = await this.prisma.endClient.findUnique({where: {id: input.endClientId}});
    if (!client || client.buyerOrgId !== buyer.id) {
      throw new BadRequestException('终端客户不属于当前买方机构');
    }
    if (session.user.dataScope === 'self' && client.advisorUserId && client.advisorUserId !== session.user.id) {
      throw new ForbiddenException('投顾无权代同事名下的终端客户发起询价');
    }
    const count = await this.prisma.rfqRequest.count();
    const row = await this.prisma.rfqRequest.create({
      data: {
        id: `rfq-${Date.now()}`,
        code: `RFQ-${261201 + count}`,
        buyerOrgId: buyer.id,
        buyerOrgName: buyer.name,
        advisorName: client.advisorName || '投资顾问',
        endClientId: client.id,
        endClientName: client.name,
        discloseEndClient: input.discloseEndClient,
        productId: input.productId,
        productCode: input.productCode,
        productName: input.productName,
        solveKey: input.solveKey,
        solveTitle: input.solveTitle,
        solveSuffix: input.solveSuffix,
        notional: input.notional,
        currency: input.currency,
        terms: input.terms as unknown as object,
        status: 'submitted',
        createdAt: nowLabel(),
      },
      include: {issuerQuotes: true},
    });
    await this.audit.log(session, 'RFQ_SUBMIT', 'rfq', row.id, `${row.code} (${row.productCode})`);
    return projectRfqForSession(mapRfq(row), session);
  }

  async dispatchRfq(session: ActiveSession, rfqId: string, issuerOrgIds: string[], discloseEndClient: boolean) {
    requireSide(session, 'desk');
    const existing = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!existing) throw new NotFoundException('询价单不存在');

    const issuers = await this.prisma.organization.findMany({
      where: {id: {in: issuerOrgIds}, roleType: 'issuer'},
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.rfqRequest.update({
        where: {id: rfqId},
        data: {
          claimedByDesk: 'Jason Li (交易台)',
          discloseEndClient,
          status: 'inquiring',
        },
      });
      for (const iss of issuers) {
        if (existing.issuerQuotes.some((q) => q.issuerOrgId === iss.id)) continue;
        await tx.issuerQuote.create({
          data: {
            id: `iq-${Date.now()}-${iss.id.slice(-3)}-${Math.random().toString(36).slice(2, 5)}`,
            rfqId,
            issuerOrgId: iss.id,
            issuerName: iss.name,
            status: 'pending',
            updatedAt: nowLabel(),
          },
        });
      }
    });
    await this.audit.log(session, 'RFQ_DISPATCH', 'rfq', rfqId, `拆发 ${issuers.length} 家发行商`);
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return mapRfq(updated!);
  }

  async replyIssuerQuote(
    session: ActiveSession,
    rfqId: string,
    issuerOrgId: string,
    payload: {action: 'quote'; nakedValue: number; validUntil: string} | {action: 'reject'; reason: string},
  ) {
    requireSide(session, 'issuer', 'desk');
    const targetIssuerId = session.side === 'issuer' ? session.issuerOrgId : issuerOrgId;
    const iq = await this.prisma.issuerQuote.findFirst({
      where: {rfqId, issuerOrgId: targetIssuerId},
    });
    if (!iq) throw new NotFoundException('该发行商未收到此询价');

    await this.prisma.issuerQuote.update({
      where: {id: iq.id},
      data:
        payload.action === 'reject'
          ? {
              status: 'rejected',
              rejectReason: payload.reason || '无法报价',
              updatedAt: nowLabel(),
            }
          : {
              status: 'quoted',
              nakedValue: round2(payload.nakedValue),
              validUntil: payload.validUntil,
              rejectReason: null,
              updatedAt: nowLabel(),
            },
    });
    await this.audit.log(session, 'ISSUER_REPLY', 'issuer_quote', iq.id, payload.action);
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return projectRfqForSession(mapRfq(updated!), session);
  }

  async releaseQuoteToBuyer(session: ActiveSession, rfqId: string, quoteId: string, ufPercent: number) {
    requireSide(session, 'desk');
    const rfq = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!rfq) throw new NotFoundException('询价单不存在');
    const iq = rfq.issuerQuotes.find((q) => q.id === quoteId);
    if (!iq || iq.nakedValue == null) throw new BadRequestException('发行商尚未报出有效内部价');

    const terms = rfq.terms as Record<string, string>;
    const tenor = Number(terms.tenor || 6);
    const clientPrice = computeClientPrice(rfq.solveKey, iq.nakedValue, ufPercent, tenor);
    const grossMargin = computeGrossMargin(rfq.solveKey, iq.nakedValue, clientPrice, ufPercent);

    await this.prisma.$transaction([
      this.prisma.issuerQuote.updateMany({
        where: {rfqId, status: 'released'},
        data: {status: 'quoted'},
      }),
      this.prisma.issuerQuote.update({
        where: {id: iq.id},
        data: {
          uf: round2(ufPercent),
          grossMargin,
          clientPrice,
          status: 'released',
          updatedAt: nowLabel(),
        },
      }),
      this.prisma.rfqRequest.update({
        where: {id: rfqId},
        data: {releasedQuoteId: iq.id, status: 'released'},
      }),
    ]);

    await this.audit.log(session, 'RFQ_RELEASE', 'rfq', rfqId, `UF=${ufPercent}% -> 对客价=${clientPrice}`);
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return mapRfq(updated!);
  }

  async reaskExpiredRfq(session: ActiveSession, rfqId: string) {
    requireSide(session, 'buyer', 'desk');
    const rfq = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}});
    if (!rfq) throw new NotFoundException('询价单不存在');
    if (session.side === 'buyer' && rfq.buyerOrgId !== session.buyerOrgId) {
      throw new ForbiddenException('无权操作其他机构询价');
    }
    await this.prisma.$transaction([
      this.prisma.rfqRequest.update({
        where: {id: rfqId},
        data: {status: 'inquiring', releasedQuoteId: null},
      }),
      this.prisma.issuerQuote.updateMany({
        where: {rfqId, status: {in: ['released', 'quoted']}},
        data: {status: 'pending'},
      }),
    ]);
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return projectRfqForSession(mapRfq(updated!), session);
  }

  async toggleDailyQuotePublish(session: ActiveSession, id: string) {
    requireSide(session, 'desk');
    const row = await this.prisma.dailyQuote.findUnique({where: {id}});
    if (!row) throw new NotFoundException('每日报价不存在');
    const updated = await this.prisma.dailyQuote.update({
      where: {id},
      data: {published: !row.published},
    });
    return mapDaily(updated);
  }

  async updateDailyQuoteUf(session: ActiveSession, id: string, uf: number) {
    requireSide(session, 'desk');
    const row = await this.prisma.dailyQuote.findUnique({where: {id}});
    if (!row) throw new NotFoundException('每日报价不存在');
    const clientPrice = computeClientPrice(row.solveKey, row.nakedValue, uf, 6);
    const updated = await this.prisma.dailyQuote.update({
      where: {id},
      data: {uf: round2(uf), clientPrice},
    });
    return mapDaily(updated);
  }
}
