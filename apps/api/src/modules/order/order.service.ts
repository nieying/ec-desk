import {BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {
  type ActiveSession,
  applyIssuerLastLook,
  applyOrderApproval,
  projectOrderForSession,
  projectPositionForSession,
  respondToReprice,
  round2,
} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {mapOrder, mapPosition, nowLabel} from '../../common/mappers';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';

@Injectable()
export class OrderService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async placeOrderFromRfq(session: AuthenticatedSession, rfqId: string, notional?: number) {
    requireSide(session, 'buyer');
    const rfqRow = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!rfqRow || !rfqRow.releasedQuoteId) throw new BadRequestException('无已释放报价可下单');
    if (rfqRow.buyerOrgId !== session.buyerOrgId) throw new ForbiddenException('无权操作其他机构询价');

    const iq = rfqRow.issuerQuotes.find((q) => q.id === rfqRow.releasedQuoteId)!;
    const client = await this.prisma.endClient.findUnique({where: {id: rfqRow.endClientId}});
    if (session.user.dataScope === 'self' && client?.advisorUserId && client.advisorUserId !== session.user.id) {
      throw new ForbiddenException('投顾无权操作同事名下客户的询价下单');
    }
    const custodian =
      (client ? await this.prisma.organization.findUnique({where: {id: client.custodianOrgId}}) : null) ??
      (await this.prisma.organization.findFirst({where: {roleType: 'custodian'}}));
    const buyerOrg = await this.prisma.organization.findUnique({where: {id: rfqRow.buyerOrgId}});

    const finalNotional = notional ?? rfqRow.notional;
    const needsApproval = finalNotional >= 1_000_000 || rfqRow.productCode === 'STEP_SCN';
    const creditOver =
      buyerOrg?.creditLimitUsd != null &&
      (buyerOrg.usedCreditUsd ?? 0) + finalNotional > buyerOrg.creditLimitUsd;

    const count = await this.prisma.tradeOrder.count();
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.rfqRequest.update({where: {id: rfqRow.id}, data: {status: 'ordered'}});
      return tx.tradeOrder.create({
        data: {
          id: `ord-${Date.now()}`,
          code: `ORD-${261201 + count}`,
          source: 'rfq',
          rfqId: rfqRow.id,
          buyerOrgId: rfqRow.buyerOrgId,
          buyerOrgName: rfqRow.buyerOrgName,
          endClientId: rfqRow.endClientId,
          endClientName: rfqRow.endClientName,
          custodianOrgId: custodian?.id ?? '',
          custodianName: custodian?.name ?? '默认托管行',
          issuerOrgId: iq.issuerOrgId,
          issuerName: iq.issuerName,
          productCode: rfqRow.productCode,
          productName: rfqRow.productName,
          currency: rfqRow.currency,
          notional: finalNotional,
          solveKey: rfqRow.solveKey,
          clientPrice: iq.clientPrice ?? 0,
          nakedPrice: iq.nakedValue ?? 0,
          uf: iq.uf ?? 0,
          grossMargin: iq.grossMargin ?? 0,
          ibOrgId: client?.ibOrgId ?? null,
          ibRebateBps: client?.ibRebateBps ?? 0,
          terms: rfqRow.terms as object,
          approvalRequired: needsApproval,
          riskBlockedReason: creditOver ? '超出买方机构授信额度' : null,
          status: needsApproval ? 'pending_approval' : 'pending_last_look',
          createdAt: nowLabel(),
        },
      });
    });

    await this.audit.log(session, 'ORDER_CREATE', 'order', created.id, `${created.code} from ${rfqRow.code}`);
    return projectOrderForSession(mapOrder(created), session);
  }

  async placeOrderFromDaily(session: ActiveSession, dailyQuoteId: string, endClientId: string, notional: number) {
    requireSide(session, 'buyer');
    const dq = await this.prisma.dailyQuote.findUnique({where: {id: dailyQuoteId}});
    if (!dq || !dq.published) throw new BadRequestException('每日报价不可用');
    const buyer = await this.prisma.organization.findUnique({where: {id: session.buyerOrgId}});
    const client = await this.prisma.endClient.findUnique({where: {id: endClientId}});
    if (!buyer || !client || client.buyerOrgId !== buyer.id) throw new BadRequestException('终端客户无效');
    const custodian =
      (await this.prisma.organization.findUnique({where: {id: client.custodianOrgId}})) ??
      (await this.prisma.organization.findFirst({where: {roleType: 'custodian'}}));

    const needsApproval = notional >= 1_000_000;
    const count = await this.prisma.tradeOrder.count();
    const created = await this.prisma.tradeOrder.create({
      data: {
        id: `ord-${Date.now()}`,
        code: `ORD-${261201 + count}`,
        source: 'rfq',
        buyerOrgId: buyer.id,
        buyerOrgName: buyer.name,
        endClientId: client.id,
        endClientName: client.name,
        custodianOrgId: custodian?.id ?? '',
        custodianName: custodian?.name ?? '默认托管行',
        issuerOrgId: dq.issuerOrgId,
        issuerName: dq.issuerName,
        productCode: dq.productCode,
        productName: dq.productName,
        currency: dq.currency,
        notional,
        solveKey: dq.solveKey,
        clientPrice: dq.clientPrice,
        nakedPrice: dq.nakedValue,
        uf: dq.uf,
        grossMargin: dq.uf,
        ibOrgId: client.ibOrgId ?? null,
        ibRebateBps: client.ibRebateBps ?? 0,
        terms: {...(dq.terms as object), underlying: dq.underlying, tenor: dq.tenor},
        approvalRequired: needsApproval,
        status: needsApproval ? 'pending_approval' : 'pending_last_look',
        createdAt: nowLabel(),
      },
    });
    return projectOrderForSession(mapOrder(created), session);
  }

  async createOfflineOrder(
    session: ActiveSession,
    input: {
      source: 'external' | 'secondary';
      buyerOrgId: string;
      endClientId: string;
      issuerOrgId: string;
      productCode: string;
      productName: string;
      underlying: string;
      tenor?: string;
      currency: string;
      notional: number;
      clientPrice: number;
      nakedPrice: number;
      uf: number;
      isin?: string;
    },
  ) {
    requireSide(session, 'desk');
    const [buyer, client, issuer] = await Promise.all([
      this.prisma.organization.findUnique({where: {id: input.buyerOrgId}}),
      this.prisma.endClient.findUnique({where: {id: input.endClientId}}),
      this.prisma.organization.findUnique({where: {id: input.issuerOrgId}}),
    ]);
    if (!buyer || !client || !issuer) throw new BadRequestException('机构或客户信息无效');
    const custodian =
      (await this.prisma.organization.findUnique({where: {id: client.custodianOrgId}})) ??
      (await this.prisma.organization.findFirst({where: {roleType: 'custodian'}}));

    const count = await this.prisma.tradeOrder.count();
    const created = await this.prisma.tradeOrder.create({
      data: {
        id: `ord-${Date.now()}`,
        code: `ORD-${261201 + count}`,
        source: input.source,
        buyerOrgId: buyer.id,
        buyerOrgName: buyer.name,
        endClientId: client.id,
        endClientName: client.name,
        custodianOrgId: custodian?.id ?? '',
        custodianName: custodian?.name ?? '默认托管行',
        issuerOrgId: issuer.id,
        issuerName: issuer.name,
        productCode: input.productCode,
        productName: input.productName,
        currency: input.currency,
        notional: input.notional,
        solveKey: 'notePrice',
        clientPrice: round2(input.nakedPrice + input.uf),
        nakedPrice: round2(input.nakedPrice),
        uf: round2(input.uf),
        grossMargin: round2(input.uf),
        ibOrgId: client.ibOrgId ?? null,
        ibRebateBps: client.ibRebateBps ?? 0,
        terms: {underlying: input.underlying || 'NVDA.US', tenor: input.tenor || '6'},
        isin: input.isin ?? null,
        approvalRequired: false,
        status: 'confirmed',
        createdAt: nowLabel(),
      },
    });
    return mapOrder(created);
  }

  async approveOrder(session: ActiveSession, orderId: string, approved: boolean) {
    requireSide(session, 'buyer', 'desk');
    const row = await this.prisma.tradeOrder.findUnique({where: {id: orderId}});
    if (!row) throw new NotFoundException('订单不存在');
    if (session.side === 'buyer' && row.buyerOrgId !== session.buyerOrgId) {
      throw new ForbiddenException('无权审批其他买方订单');
    }
    const next = applyOrderApproval(mapOrder(row), approved);
    const updated = await this.prisma.tradeOrder.update({
      where: {id: orderId},
      data: {status: next.status},
    });
    return projectOrderForSession(mapOrder(updated), session);
  }

  async issuerLastLook(
    session: ActiveSession,
    orderId: string,
    action: 'confirm' | 'reprice' | 'decline',
    newClientPrice?: number,
  ) {
    requireSide(session, 'issuer', 'desk');
    const row = await this.prisma.tradeOrder.findUnique({where: {id: orderId}});
    if (!row) throw new NotFoundException('订单不存在');
    if (session.side === 'issuer' && row.issuerOrgId !== session.issuerOrgId) {
      throw new ForbiddenException('无权处理其他发行商订单');
    }
    let next;
    try {
      next = applyIssuerLastLook(mapOrder(row), action, newClientPrice);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Last Look 失败');
    }
    const updated = await this.prisma.tradeOrder.update({
      where: {id: orderId},
      data: {
        status: next.status,
        clientPrice: next.clientPrice,
        previousClientPrice: next.previousClientPrice ?? null,
      },
    });
    return projectOrderForSession(mapOrder(updated), session);
  }

  async respondReprice(session: ActiveSession, orderId: string, accept: boolean) {
    requireSide(session, 'buyer');
    const row = await this.prisma.tradeOrder.findUnique({where: {id: orderId}});
    if (!row) throw new NotFoundException('订单不存在');
    if (row.buyerOrgId !== session.buyerOrgId) throw new ForbiddenException('无权操作其他机构订单');
    const next = respondToReprice(mapOrder(row), accept);
    const updated = await this.prisma.tradeOrder.update({
      where: {id: orderId},
      data: {status: next.status},
    });
    return projectOrderForSession(mapOrder(updated), session);
  }

  async assignIssuanceIds(session: ActiveSession, orderId: string, isin: string, valoren: string) {
    requireSide(session, 'issuer', 'desk');
    const row = await this.prisma.tradeOrder.findUnique({where: {id: orderId}});
    if (!row) throw new NotFoundException('订单不存在');
    if (session.side === 'issuer' && row.issuerOrgId !== session.issuerOrgId) {
      throw new ForbiddenException('无权修改其他发行商编码');
    }
    const updated = await this.prisma.tradeOrder.update({
      where: {id: orderId},
      data: {isin: isin.trim() || null, valoren: valoren.trim() || null},
    });
    return projectOrderForSession(mapOrder(updated), session);
  }

  async settleOrderToLifecycle(session: ActiveSession, orderId: string, isinInput?: string, valorenInput?: string) {
    requireSide(session, 'desk', 'issuer');
    const row = await this.prisma.tradeOrder.findUnique({where: {id: orderId}});
    if (!row) throw new NotFoundException('订单不存在');
    if (session.side === 'issuer' && row.issuerOrgId !== session.issuerOrgId) {
      throw new ForbiddenException('无权操作其他发行商订单起息');
    }
    const order = mapOrder(row);
    const isin = isinInput?.trim() || order.isin || `XS29${String(Math.floor(100000 + Math.random() * 899999))}`;
    const valoren = valorenInput?.trim() || order.valoren || String(Math.floor(13000000 + Math.random() * 999999));
    const strikePct = Number(String(order.terms.strike || '80').replace('%', '')) || 80;
    const koPct = Number(String(order.terms.ko || '100').replace('%', '')) || 100;
    const kiPct = Number(String(order.terms.ki || '70').replace('%', '')) || 70;
    const couponRatePa = Number(
      String(
        order.terms.couponPA ||
          order.terms.conditionalCouponPA ||
          (order.solveKey.includes('coupon') ? order.clientPrice : '12'),
      ).replace('%', ''),
    );
    const count = await this.prisma.lifecyclePosition.count();

    const pos = await this.prisma.$transaction(async (tx) => {
      await tx.tradeOrder.update({
        where: {id: orderId},
        data: {status: 'settled', isin, valoren},
      });
      return tx.lifecyclePosition.create({
        data: {
          id: `pos-${Date.now()}`,
          code: `POS-2026-${401 + count}`,
          orderId: order.id,
          isin,
          valoren,
          productCode: order.productCode,
          productName: order.productName,
          underlying: order.terms.underlying || 'NVDA',
          currency: order.currency,
          notional: order.notional,
          initialPrice: 100,
          strikePct,
          koPct,
          koStepdownPct: Number(order.terms.koStepdown || 0),
          kiType: (order.terms.kiType as 'NONE' | 'AKI' | 'EKI') || 'AKI',
          kiPct,
          couponBarrierPct: Number(order.terms.couponBarrier || 85),
          couponType: order.terms.couponType === '2' ? 'Non-Memory' : 'Memory',
          couponRatePa: Number.isFinite(couponRatePa) ? couponRatePa : 12,
          leveragePct: Number(order.terms.leverage || 200),
          guaranteedPeriods: Number(order.terms.guaranteedPeriods || 0),
          totalPeriods: Number(String(order.terms.tenor || '6').replace(/\D/g, '')) || 6,
          currentPeriod: 0,
          kiTriggered: false,
          missedPeriods: 0,
          accruedCouponAmount: 0,
          paidCouponAmount: 0,
          accumulatedShares: 0,
          status: 'active',
          buyerOrgId: order.buyerOrgId,
          buyerOrgName: order.buyerOrgName,
          endClientId: order.endClientId,
          endClientName: order.endClientName,
          custodianName: order.custodianName,
          calcAgentOrgId: order.issuerOrgId,
          calcAgentName: order.issuerName,
          nextObservationDate: '2027-01-01',
          terms: order.terms as object,
        },
        include: {events: true},
      });
    });

    await this.audit.log(session, 'ORDER_SETTLE', 'order', orderId, `ISIN=${isin} -> ${pos.code}`);
    return projectPositionForSession(mapPosition(pos), session);
  }
}
