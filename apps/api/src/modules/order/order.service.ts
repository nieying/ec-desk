import {BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {
  addDaysIso,
  addMonthsIso,
  adjustToNextTradingDay,
  applyIssuerLastLook,
  applyOrderApproval,
  applyOrderCancellation,
  type BestExecutionQuoteSnapshot,
  buildOrderFieldDiffs,
  canActAsIssuerExecution,
  computeDefaultOrderDates,
  type CustodianStatus,
  evaluateOrderSuitability,
  extractPositionMarkets,
  getAvailableOrderTypesForUnderlyings,
  getCustodianStatusLabel,
  getEditableOrderFields,
  getOrderDocumentTypeLabel,
  resolveBuyerOrderNeedsApproval,
  normalizeSettlementType,
  type OrderDocument,
  type OrderDocumentType,
  type OrderExecutionType,
  type OrderFieldChange,
  type OrderModificationRecord,
  type OrderPlacedByMode,
  type OrderScheduleOverride,
  orgShortLabel,
  parseUnderlyings,
  projectOrderForSession,
  projectPositionForSession,
  respondToReprice,
  round2,
  type SettlementType,
  type SplitAllocationItem,
  type TradeOrder,
  validateOrderBooking,
  validateSplitAllocations,
} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {assertBuyerModule} from '../../common/buyer-modules.guard';
import {mapOrder, mapOrg, mapPosition, nowLabel} from '../../common/mappers';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';
import {MarketService} from '../market/market.service';
import {
  appendMod,
  assertIssuerExecutionAccess,
  buildModRecord,
  channelTag,
  isSelfDirectedUser,
} from './order.helpers';
import {assertOfficialTerms, assertSettlementReady, observationTerms, useDemoSettlement} from './settlement-evidence';

export interface PlaceOrderBookingOptions {
  quoteId?: string;
  endClientId?: string;
  currency?: string;
  orderType?: OrderExecutionType;
  limitUnderlying?: string;
  limitPrice?: number;
  settlementType?: SettlementType;
  notional?: number;
  sharesPerDay?: number;
  totalShares?: number;
  referenceSpotPrice?: number;
  denomination?: number;
}

const MAX_DOC_BASE64_LENGTH = 4_500_000; // ~3.2MB 原始文件上限

@Injectable()
export class OrderService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MarketService) private readonly market: MarketService,
  ) {}

  private isSelfDirectedUser(session: AuthenticatedSession): boolean {
    return isSelfDirectedUser(session);
  }

  private buildModRecord(
    session: AuthenticatedSession,
    action: OrderModificationRecord['action'],
    reason: string,
    changes: OrderFieldChange[] = [],
  ): OrderModificationRecord {
    return buildModRecord(session, action, reason, changes);
  }

  private appendMod(
    existing: unknown,
    record: OrderModificationRecord,
  ): OrderModificationRecord[] {
    return appendMod(existing, record);
  }

  private async updateOrder(
    db: Pick<Prisma.TransactionClient, 'tradeOrder'>,
    previous: {id: string; revision: number},
    data: Prisma.TradeOrderUncheckedUpdateInput,
  ) {
    try {
      return await db.tradeOrder.update({
        where: {id: previous.id, revision: previous.revision},
        data: {...data, revision: {increment: 1}},
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('订单已被其他操作更新，请刷新后重试');
      }
      throw error;
    }
  }

  private async auditedOrderUpdate(
    session: AuthenticatedSession,
    previous: {
      id: string; revision: number; buyerOrgId: string; endClientId: string; createdByUserId: string | null;
      direction: string; status: string; isSplitParent: boolean;
    },
    data: Prisma.TradeOrderUncheckedUpdateInput,
    action: string,
    detail: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await this.updateOrder(tx, previous, data);
      await this.audit.record(tx, session, action, 'order', previous.id, detail, {previousOrder: previous});
      return updated;
    });
  }

  private createAuditedOrder(
    session: AuthenticatedSession,
    action: string,
    prefix: string,
    data: Omit<Prisma.TradeOrderUncheckedCreateInput, 'id' | 'code' | 'seq'>,
    detail: string,
  ) {
    return this.prisma.$transaction(async tx => {
      const [{seq}] = await tx.$queryRaw<{seq: number}[]>`
        SELECT nextval(pg_get_serial_sequence('"TradeOrder"', 'seq'))::integer AS seq`;
      const order = await tx.tradeOrder.create({data: {...data, id: `ord-${randomUUID()}`, code: `${prefix}-${seq}`, seq}});
      await this.audit.record(tx, session, action, 'order', order.id, `${order.code} ${detail}`);
      return order;
    });
  }

  /** 加载订单并按边、机构、投顾/终端客户做严格行级权限校验 */
  private async loadOrderWithAccess(
    session: AuthenticatedSession,
    orderId: string,
    allowedSides?: Array<'buyer' | 'desk' | 'issuer'>,
  ) {
    if (allowedSides) {
      requireSide(session, ...allowedSides);
    }
    const row = await this.prisma.tradeOrder.findUnique({where: {id: orderId}});
    if (!row) throw new NotFoundException('订单不存在');
    if (session.side === 'buyer') {
      if (row.buyerOrgId !== session.buyerOrgId) {
        throw new ForbiddenException('无权访问其他买方机构的订单');
      }
      const linkedEcId = (session.user.linkedEndClientId || '').trim();
      if (linkedEcId) {
        if (row.endClientId !== linkedEcId) {
          throw new ForbiddenException('终端客户自主账号仅可操作本人账户的订单');
        }
      } else if (session.user.dataScope === 'self') {
        if (row.endClientId) {
          const client = await this.prisma.endClient.findUnique({where: {id: row.endClientId}});
          if (client?.advisorUserId && client.advisorUserId !== session.user.id && row.createdByUserId !== session.user.id) {
            throw new ForbiddenException('投顾无权操作同事名下客户的订单');
          }
        } else if (row.createdByUserId && row.createdByUserId !== session.user.id) {
          throw new ForbiddenException('投顾无权操作同事创建的未分配订单');
        }
      }
    } else if (session.side === 'issuer') {
      if (row.issuerOrgId !== session.issuerOrgId) {
        throw new ForbiddenException('无权操作其他发行商的订单');
      }
    } else if (session.side === 'desk' && session.user.dataScope === 'covered_orgs') {
      const covered = session.user.coveredOrgIds || [];
      if (!covered.includes(row.buyerOrgId)) {
        throw new ForbiddenException('无权操作未覆盖买方机构的订单');
      }
    }
    return row;
  }

  async placeOrderFromRfq(
    session: AuthenticatedSession,
    rfqId: string,
    options?: PlaceOrderBookingOptions,
  ) {
    requireSide(session, 'buyer');
    const rfqRow = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!rfqRow) throw new NotFoundException('询价单不存在');
    if (rfqRow.buyerOrgId !== session.buyerOrgId) throw new ForbiddenException('无权操作其他机构询价');
    if (rfqRow.status !== 'released') throw new BadRequestException('当前询价状态不可下单');

    const releasedQuotes = rfqRow.issuerQuotes.filter((q) => q.status === 'released' && q.clientPrice != null);
    if (!releasedQuotes.length) throw new BadRequestException('无已释放报价可下单');

    const targetQuoteId = options?.quoteId || rfqRow.releasedQuoteId || releasedQuotes[0].id;
    const iq = releasedQuotes.find((q) => q.id === targetQuoteId);
    if (!iq) throw new BadRequestException('所选发行商报价未释放或不可下单');

    // 校验该报价所属「机构 × 发行商」合约是否开通了下单权限
    const boundContractIdForCheck = iq.contractId ?? rfqRow.contractId;
    if (boundContractIdForCheck) {
      const boundCtr = await this.prisma.orgContract.findUnique({where: {id: boundContractIdForCheck}});
      if (boundCtr) {
        if (boundCtr.status !== 'active') {
          throw new ForbiddenException(`对应发行商合约（${boundCtr.name}）已停用，无法下单`);
        }
        if (boundCtr.allowOrder === false) {
          throw new ForbiddenException(
            `当前发行商合约（${boundCtr.name}）仅开通询价权限，未开通下单权限，请联系机构管理员开通后再下单`,
          );
        }
      }
    }

    const linkedEcId = (session.user.linkedEndClientId || '').trim();
    const placedByMode: OrderPlacedByMode = linkedEcId ? 'self_directed' : 'agency';
    if (linkedEcId && options?.endClientId && options.endClientId.trim() !== linkedEcId) {
      throw new ForbiddenException('终端客户自主账号仅可为本人账户下单');
    }
    const rawTargetClientId = linkedEcId
      ? linkedEcId
      : options?.endClientId !== undefined
        ? (options.endClientId || '').trim()
        : (rfqRow.endClientId || '').trim();

    let resolvedClientId = '';
    let resolvedClientName = '未指定客户（待分配）';
    let resolvedIbOrgId: string | null = null;
    let resolvedIbRebateBps = 0;
    let clientObj: Awaited<ReturnType<PrismaService['endClient']['findUnique']>> = null;
    let custodian: Awaited<ReturnType<PrismaService['organization']['findFirst']>> = null;

    if (rawTargetClientId) {
      const client = await this.prisma.endClient.findUnique({where: {id: rawTargetClientId}});
      if (!client || client.buyerOrgId !== session.buyerOrgId) {
        throw new BadRequestException('所选终端客户不属于当前买方机构');
      }
      if (!linkedEcId && session.user.dataScope === 'self' && client.advisorUserId && client.advisorUserId !== session.user.id) {
        throw new ForbiddenException('投顾无权替同事名下客户下单');
      }
      clientObj = client;
      resolvedClientId = client.id;
      resolvedClientName = client.name;
      resolvedIbOrgId = client.ibOrgId ?? null;
      resolvedIbRebateBps = client.ibRebateBps ?? 0;
      custodian =
        (await this.prisma.organization.findUnique({where: {id: client.custodianOrgId}})) ??
        (await this.prisma.organization.findFirst({where: {roleType: 'custodian'}}));
    } else {
      const boundContractId = iq.contractId ?? rfqRow.contractId;
      if (boundContractId) {
        const ctr = await this.prisma.orgContract.findUnique({where: {id: boundContractId}});
        const defaultCustIds = Array.isArray(ctr?.custodianOrgIds)
          ? (ctr?.custodianOrgIds as string[])
          : [];
        if (defaultCustIds.length) {
          custodian = await this.prisma.organization.findUnique({where: {id: defaultCustIds[0]}});
        }
      }
      if (!custodian) {
        custodian = await this.prisma.organization.findFirst({where: {roleType: 'custodian'}});
      }
    }
    const buyerOrg = await this.prisma.organization.findUnique({where: {id: rfqRow.buyerOrgId}});
    assertBuyerModule(session, buyerOrg ? mapOrg(buyerOrg) : null, 'rfq', 'place_order');
    assertBuyerModule(session, buyerOrg ? mapOrg(buyerOrg) : null, 'order');

    const rfqTerms = (rfqRow.terms || {}) as Record<string, string>;
    const effectiveTerms: Record<string, string> = {
      ...rfqTerms,
      ...(rfqRow.solveKey === 'strike' && iq.clientPrice != null ? {strike: String(iq.clientPrice)} : {}),
    };
    const underlying = effectiveTerms.underlying || 'NVDA.US';
    const orderCurrency = (options?.currency || rfqRow.currency || 'USD').toUpperCase();
    const defaultOrderType = getAvailableOrderTypesForUnderlyings(underlying).defaultOrderType;
    const orderType: OrderExecutionType = options?.orderType ?? defaultOrderType;
    const inferredSettlement = options?.settlementType ?? normalizeSettlementType(effectiveTerms.settlementType);

    const booking = validateOrderBooking({
      productCode: rfqRow.productCode,
      underlying,
      currency: orderCurrency,
      orderType,
      limitUnderlying: options?.limitUnderlying,
      limitPrice: options?.limitPrice,
      settlementType: inferredSettlement,
      notional: options?.notional ?? rfqRow.notional,
      sharesPerDay:
        options?.sharesPerDay ??
        (effectiveTerms.sharesPerDay ? Number(effectiveTerms.sharesPerDay) : rfqRow.notional),
      totalShares: options?.totalShares ?? rfqRow.notional,
      referenceSpotPrice: options?.referenceSpotPrice,
      denomination: options?.denomination,
      terms: effectiveTerms,
    });
    if (!booking.valid) {
      throw new BadRequestException(booking.error || '下单要素校验失败');
    }

    const finalNotional = booking.finalNotional;
    const suitability = evaluateOrderSuitability(clientObj, rfqRow.productCode);
    const needsApproval = resolveBuyerOrderNeedsApproval({
      orderApprovalEnabled: buyerOrg?.orderApprovalEnabled,
      approvalThresholdUsd: buyerOrg?.approvalThresholdUsd,
      finalNotional,
      productCode: rfqRow.productCode,
      placedByMode,
      suitabilityStatus: suitability.status,
    });
    const issuerOrg = await this.prisma.organization.findUnique({where: {id: iq.issuerOrgId}});
    const issuerExposureOver =
      issuerOrg?.creditLimitUsd != null &&
      (issuerOrg.usedCreditUsd ?? 0) + finalNotional > issuerOrg.creditLimitUsd;

    const mergedTerms: Record<string, string> = {
      ...rfqTerms,
      currency: orderCurrency,
      ...(rfqRow.solveKey && iq.clientPrice != null && !rfqTerms[rfqRow.solveKey]
        ? {[rfqRow.solveKey]: String(iq.clientPrice)}
        : {}),
      ...(booking.settlementType ? {settlementType: booking.settlementType === 'Cash' ? '0' : '1'} : {}),
      ...(booking.sharesPerDay != null ? {sharesPerDay: String(booking.sharesPerDay)} : {}),
      ...(booking.totalShares != null ? {totalShares: String(booking.totalShares)} : {}),
      ...(options?.denomination != null ? {denomination: String(options.denomination)} : {}),
    };

    // 自动快照 Best Execution 多家发行商比价记录
    const bestExecSnapshot: BestExecutionQuoteSnapshot[] = releasedQuotes.map((q) => ({
      issuerOrgId: q.issuerOrgId,
      issuerName: q.issuerName,
      contractMode: (q.contractMode ?? undefined) as BestExecutionQuoteSnapshot['contractMode'],
      contractName: q.contractName ?? undefined,
      clientPrice: q.clientPrice ?? 0,
      selected: q.id === iq.id,
      validUntil: q.validUntil ?? undefined,
    }));

    const initMod = this.buildModRecord(
      session,
      'create',
      placedByMode === 'self_directed'
        ? `终端客户自主下单（${resolvedClientName}）接受 ${iq.issuerName} 报价 @ ${iq.clientPrice}`
        : `机构代客下单（${resolvedClientName}）接受 ${iq.issuerName} 报价 @ ${iq.clientPrice}`,
      [
        {field: 'notional', label: '名义本金', oldValue: '—', newValue: `${finalNotional.toLocaleString()} ${orderCurrency}`},
        {field: 'orderType', label: '下单方式', oldValue: '—', newValue: orderType},
        {field: 'suitability', label: '适当性检查', oldValue: '—', newValue: suitability.note},
      ],
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.rfqRequest.updateMany({
        where: {id: rfqRow.id, status: 'released'},
        data: {status: 'ordered', releasedQuoteId: iq.id},
      });
      if (claimed.count !== 1) throw new ConflictException('该询价已被处理，请刷新');
      const currentQuote = await tx.issuerQuote.findUnique({where: {id: iq.id}});
      if (!currentQuote || currentQuote.status !== 'released' ||
          currentQuote.clientPrice !== iq.clientPrice || currentQuote.nakedValue !== iq.nakedValue ||
          currentQuote.uf !== iq.uf || currentQuote.validUntil !== iq.validUntil) {
        throw new ConflictException('该报价已变更，请刷新后再下单');
      }
      const [{seq}] = await tx.$queryRaw<Array<{seq: number}>>`
        SELECT nextval(pg_get_serial_sequence('"TradeOrder"', 'seq'))::integer AS seq`;
      const created = await tx.tradeOrder.create({
        data: {
          id: `ord-${randomUUID()}`,
          code: `ORD-RFQ-${seq}`,
          seq,
          source: 'rfq',
          direction: 'buy',
          placedByMode,
          rfqId: rfqRow.id,
          buyerOrgId: rfqRow.buyerOrgId,
          buyerOrgName: rfqRow.buyerOrgName,
          createdByUserId: session.user.id,
          endClientId: resolvedClientId,
          endClientName: resolvedClientName,
          contractId: iq.contractId ?? rfqRow.contractId ?? null,
          contractName: iq.contractName ?? rfqRow.contractName ?? null,
          contractMode: iq.contractMode ?? rfqRow.contractMode ?? null,
          custodianOrgId: custodian?.id ?? '',
          custodianName: resolvedClientId
            ? orgShortLabel(custodian, '默认托管行')
            : orgShortLabel(custodian, '待指定托管行'),
          custodianStatus: 'not_sent',
          suitabilityStatus: suitability.status,
          suitabilityNote: suitability.note,
          issuerOrgId: iq.issuerOrgId,
          issuerName: orgShortLabel(issuerOrg, iq.issuerName),
          productCode: rfqRow.productCode,
          productName: rfqRow.productName,
          currency: orderCurrency,
          notional: finalNotional,
          orderType,
          limitUnderlying: orderType === 'LIMIT_PRICE' ? (options?.limitUnderlying ?? null) : null,
          limitPrice: orderType === 'LIMIT_PRICE' ? (options?.limitPrice ?? null) : null,
          limitCurrency: orderType === 'LIMIT_PRICE' ? (booking.limitCurrency ?? null) : null,
          settlementType: booking.settlementType ?? null,
          quantityMode: booking.quantityMode,
          sharesPerDay: booking.sharesPerDay ?? null,
          totalShares: booking.totalShares ?? null,
          indicativeNotional: booking.indicativeNotional ?? null,
          maxNotional: booking.maxNotional ?? null,
          denomination: options?.denomination ?? null,
          solveKey: rfqRow.solveKey,
          clientPrice: iq.clientPrice ?? 0,
          nakedPrice: iq.nakedValue ?? 0,
          uf: iq.uf ?? 0,
          grossMargin: iq.grossMargin ?? 0,
          ibOrgId: resolvedIbOrgId,
          ibRebateBps: resolvedIbRebateBps,
          terms: mergedTerms as object,
          tradeDate: new Date().toISOString().slice(0, 10),
          documents: [] as unknown as object,
          modifications: [initMod] as unknown as object,
          bestExecutionSnapshot: bestExecSnapshot as unknown as object,
          approvalRequired: needsApproval,
          riskBlockedReason: issuerExposureOver ? '超出发行商未到期敞口上限' : null,
          status: needsApproval ? 'pending_approval' : 'pending_last_look',
          createdAt: nowLabel(),
        },
      });
      await this.audit.record(
        tx, session, 'ORDER_CREATE', 'order', created.id,
        `${created.code} from ${rfqRow.code} (${placedByMode}, ${iq.issuerName} @ ${iq.clientPrice}, client=${resolvedClientName}, ${orderType}, ${orderCurrency}, notional=${finalNotional})`,
      );
      return created;
    });
    return projectOrderForSession(mapOrder(created), session);
  }

  async placeOrderFromDaily(
    session: AuthenticatedSession,
    dailyQuoteId: string,
    endClientId?: string,
    notional?: number,
    options?: Omit<PlaceOrderBookingOptions, 'quoteId' | 'endClientId' | 'notional'>,
  ) {
    requireSide(session, 'buyer');
    const dq = await this.prisma.dailyQuote.findUnique({where: {id: dailyQuoteId}});
    if (!dq || !dq.published) throw new BadRequestException('每日报价不可用');
    const buyer = await this.prisma.organization.findUnique({where: {id: session.buyerOrgId}});
    if (!buyer) throw new BadRequestException('买方机构无效');
    assertBuyerModule(session, mapOrg(buyer), 'daily', 'place_order');
    assertBuyerModule(session, mapOrg(buyer), 'order');

    const linkedEcId = (session.user.linkedEndClientId || '').trim();
    const placedByMode: OrderPlacedByMode = linkedEcId ? 'self_directed' : 'agency';
    if (linkedEcId && endClientId && endClientId.trim() !== linkedEcId) {
      throw new ForbiddenException('终端客户自主账号仅可为本人账户下单');
    }
    const rawClientId = linkedEcId || (endClientId || '').trim();

    let resolvedClientId = '';
    let resolvedClientName = '未指定客户（待分配）';
    let resolvedIbOrgId: string | null = null;
    let resolvedIbRebateBps = 0;
    let clientObj: Awaited<ReturnType<PrismaService['endClient']['findUnique']>> = null;
    let custodian: Awaited<ReturnType<PrismaService['organization']['findFirst']>> = null;
    if (rawClientId) {
      const client = await this.prisma.endClient.findUnique({where: {id: rawClientId}});
      if (!client || client.buyerOrgId !== buyer.id) throw new BadRequestException('终端客户无效');
      if (!linkedEcId && session.user.dataScope === 'self' && client.advisorUserId && client.advisorUserId !== session.user.id) {
        throw new ForbiddenException('投顾无权替同事名下客户下每日报价单');
      }
      clientObj = client;
      resolvedClientId = client.id;
      resolvedClientName = client.name;
      resolvedIbOrgId = client.ibOrgId ?? null;
      resolvedIbRebateBps = client.ibRebateBps ?? 0;
      custodian =
        (await this.prisma.organization.findUnique({where: {id: client.custodianOrgId}})) ??
        (await this.prisma.organization.findFirst({where: {roleType: 'custodian'}}));
    } else {
      custodian = await this.prisma.organization.findFirst({where: {roleType: 'custodian'}});
    }

    const dqTerms: Record<string, string> = {
      ...((dq.terms || {}) as Record<string, string>),
      underlying: dq.underlying,
      tenor: dq.tenor,
    };
    const orderCurrency = (options?.currency || dq.currency || 'USD').toUpperCase();
    const orderType: OrderExecutionType =
      options?.orderType ?? getAvailableOrderTypesForUnderlyings(dq.underlying).defaultOrderType;

    const booking = validateOrderBooking({
      productCode: dq.productCode,
      underlying: dq.underlying,
      currency: orderCurrency,
      orderType,
      limitUnderlying: options?.limitUnderlying,
      limitPrice: options?.limitPrice,
      settlementType: options?.settlementType,
      notional: notional ?? 500_000,
      sharesPerDay: options?.sharesPerDay,
      totalShares: options?.totalShares,
      referenceSpotPrice: options?.referenceSpotPrice,
      denomination: options?.denomination,
      terms: dqTerms,
    });
    if (!booking.valid) {
      throw new BadRequestException(booking.error || '每日报价下单要素校验失败');
    }

    const finalNotional = booking.finalNotional;
    const suitability = evaluateOrderSuitability(clientObj, dq.productCode);
    const needsApproval = resolveBuyerOrderNeedsApproval({
      orderApprovalEnabled: buyer.orderApprovalEnabled,
      approvalThresholdUsd: buyer.approvalThresholdUsd,
      finalNotional,
      productCode: dq.productCode,
      placedByMode,
      suitabilityStatus: suitability.status,
    });
    const issuerOrg = await this.prisma.organization.findUnique({where: {id: dq.issuerOrgId}});
    const issuerExposureOver =
      issuerOrg?.creditLimitUsd != null &&
      (issuerOrg.usedCreditUsd ?? 0) + finalNotional > issuerOrg.creditLimitUsd;

    const initMod = this.buildModRecord(
      session,
      'create',
      `${placedByMode === 'self_directed' ? '终端客户自主' : '机构代客'}通过每日报价板下单 @ ${dq.clientPrice}`,
      [{field: 'notional', label: '名义本金', oldValue: '—', newValue: `${finalNotional.toLocaleString()} ${orderCurrency}`}],
    );

    const created = await this.createAuditedOrder(session, 'ORDER_CREATE_DAILY', 'ORD-DQ', {
        source: 'rfq',
        direction: 'buy',
        placedByMode,
        buyerOrgId: buyer.id,
        buyerOrgName: buyer.name,
        createdByUserId: session.user.id,
        endClientId: resolvedClientId,
        endClientName: resolvedClientName,
        custodianOrgId: custodian?.id ?? '',
        custodianName: resolvedClientId
          ? orgShortLabel(custodian, '默认托管行')
          : orgShortLabel(custodian, '待指定托管行'),
        custodianStatus: 'not_sent',
        suitabilityStatus: suitability.status,
        suitabilityNote: suitability.note,
        issuerOrgId: dq.issuerOrgId,
        issuerName: orgShortLabel(issuerOrg, dq.issuerName),
        productCode: dq.productCode,
        productName: dq.productName,
        currency: orderCurrency,
        notional: finalNotional,
        orderType,
        limitUnderlying: orderType === 'LIMIT_PRICE' ? (options?.limitUnderlying ?? null) : null,
        limitPrice: orderType === 'LIMIT_PRICE' ? (options?.limitPrice ?? null) : null,
        limitCurrency: orderType === 'LIMIT_PRICE' ? (booking.limitCurrency ?? null) : null,
        settlementType: booking.settlementType ?? null,
        quantityMode: booking.quantityMode,
        sharesPerDay: booking.sharesPerDay ?? null,
        totalShares: booking.totalShares ?? null,
        indicativeNotional: booking.indicativeNotional ?? null,
        maxNotional: booking.maxNotional ?? null,
        denomination: options?.denomination ?? null,
        solveKey: dq.solveKey,
        clientPrice: dq.clientPrice,
        nakedPrice: dq.nakedValue,
        uf: dq.uf,
        grossMargin: dq.uf,
        ibOrgId: resolvedIbOrgId,
        ibRebateBps: resolvedIbRebateBps,
        terms: {
          ...dqTerms,
          currency: orderCurrency,
          ...(dq.solveKey && !dqTerms[dq.solveKey] ? {[dq.solveKey]: String(dq.clientPrice)} : {}),
          ...(booking.settlementType ? {settlementType: booking.settlementType === 'Cash' ? '0' : '1'} : {}),
          ...(booking.sharesPerDay != null ? {sharesPerDay: String(booking.sharesPerDay)} : {}),
          ...(booking.totalShares != null ? {totalShares: String(booking.totalShares)} : {}),
          ...(options?.denomination != null ? {denomination: String(options.denomination)} : {}),
        },
        tradeDate: new Date().toISOString().slice(0, 10),
        documents: [] as unknown as object,
        modifications: [initMod] as unknown as object,
        bestExecutionSnapshot: [
          {
            issuerOrgId: dq.issuerOrgId,
            issuerName: dq.issuerName,
            clientPrice: dq.clientPrice,
            selected: true,
            validUntil: dq.validDate,
          },
        ] as unknown as object,
        approvalRequired: needsApproval,
        riskBlockedReason: issuerExposureOver ? '超出发行商未到期敞口上限' : null,
        status: needsApproval ? 'pending_approval' : 'pending_last_look',
        createdAt: nowLabel(),
    }, `from ${dq.id} (${placedByMode}, ${orderType}, ${orderCurrency})`);
    return projectOrderForSession(mapOrder(created), session);
  }

  async createOfflineOrder(
    session: AuthenticatedSession,
    input: {
      source: 'external' | 'secondary';
      buyerOrgId: string;
      endClientId?: string;
      custodianOrgId?: string;
      contractId?: string;
      issuerOrgId: string;
      productCode: string;
      productName: string;
      solveKey?: string;
      underlying: string;
      tenor?: string;
      currency: string;
      notional: number;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      settlementType?: SettlementType;
      sharesPerDay?: number;
      totalShares?: number;
      referenceSpotPrice?: number;
      denomination?: number;
      clientPrice: number;
      nakedPrice: number;
      uf: number;
      isin?: string;
      valoren?: string;
      terms?: Record<string, string>;
    },
  ) {
    requireSide(session, 'desk');
    const rawClientId = (input.endClientId || '').trim();
    const rawContractId = (input.contractId || '').trim();
    const rawCustodianId = (input.custodianOrgId || '').trim();
    const [buyer, client, issuer, contract, explicitCustodian] = await Promise.all([
      this.prisma.organization.findUnique({where: {id: input.buyerOrgId}}),
      rawClientId ? this.prisma.endClient.findUnique({where: {id: rawClientId}}) : Promise.resolve(null),
      this.prisma.organization.findUnique({where: {id: input.issuerOrgId}}),
      rawContractId ? this.prisma.orgContract.findUnique({where: {id: rawContractId}}) : Promise.resolve(null),
      rawCustodianId ? this.prisma.organization.findUnique({where: {id: rawCustodianId}}) : Promise.resolve(null),
    ]);
    if (!buyer || !issuer) throw new BadRequestException('买方机构或发行商信息无效');
    if (rawClientId && (!client || client.buyerOrgId !== buyer.id)) {
      throw new BadRequestException('所选终端客户不属于该买方机构');
    }
    if (rawContractId) {
      if (!contract || contract.orgId !== buyer.id) {
        throw new BadRequestException('所选合约不属于该买方机构');
      }
      const contractIssuerIds = Array.isArray(contract.issuerOrgIds) ? (contract.issuerOrgIds as string[]) : [];
      if (contract.issuerOrgId && contract.issuerOrgId !== issuer.id && !contractIssuerIds.includes(issuer.id)) {
        throw new BadRequestException('所选合约与出票发行商不匹配');
      }
    }
    if (rawCustodianId && (!explicitCustodian || explicitCustodian.roleType !== 'custodian')) {
      throw new BadRequestException('所选托管行无效');
    }
    const custodian =
      explicitCustodian ??
      (client
        ? (await this.prisma.organization.findUnique({where: {id: client.custodianOrgId}})) ??
          (await this.prisma.organization.findFirst({where: {roleType: 'custodian'}}))
        : await this.prisma.organization.findFirst({where: {roleType: 'custodian'}}));

    const cleanInputTerms: Record<string, string> = {};
    if (input.terms && typeof input.terms === 'object') {
      for (const [k, v] of Object.entries(input.terms)) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          cleanInputTerms[k] = String(v).trim();
        }
      }
    }
    const underlying = (input.underlying || cleanInputTerms.underlying || 'NVDA.US').trim();
    const tenor = (input.tenor || cleanInputTerms.tenor || '6').trim();
    const orderCurrency = (input.currency || cleanInputTerms.currency || 'USD').toUpperCase();
    const orderType: OrderExecutionType =
      input.orderType ?? getAvailableOrderTypesForUnderlyings(underlying).defaultOrderType;
    const bookingTerms: Record<string, string> = {
      ...cleanInputTerms,
      underlying,
      tenor,
      currency: orderCurrency,
    };
    const booking = validateOrderBooking({
      productCode: input.productCode,
      underlying,
      currency: orderCurrency,
      orderType,
      limitUnderlying: input.limitUnderlying,
      limitPrice: input.limitPrice,
      settlementType: input.settlementType,
      notional: input.notional,
      sharesPerDay: input.sharesPerDay,
      totalShares: input.totalShares,
      referenceSpotPrice: input.referenceSpotPrice,
      denomination: input.denomination,
      terms: bookingTerms,
    });
    if (!booking.valid) {
      throw new BadRequestException(booking.error || '线下补录订单要素无效');
    }

    const solveKey = (input.solveKey || '').trim() || 'notePrice';
    const computedClientPrice = round2(input.nakedPrice + input.uf);
    const suitability = evaluateOrderSuitability(client, input.productCode);
    const mergedTerms: Record<string, string> = {
      ...bookingTerms,
      ...(booking.settlementType ? {settlementType: booking.settlementType === 'Cash' ? '0' : '1'} : {}),
      ...(booking.sharesPerDay != null ? {sharesPerDay: String(booking.sharesPerDay)} : {}),
      ...(booking.totalShares != null ? {totalShares: String(booking.totalShares)} : {}),
      ...(input.denomination != null ? {denomination: String(input.denomination)} : {}),
    };
    if (!mergedTerms[solveKey]) {
      mergedTerms[solveKey] = String(computedClientPrice);
    }

    const initMod = this.buildModRecord(
      session,
      'create',
      input.source === 'secondary' ? '分销台补录已发行票据二级转卖订单' : '分销台补录线下谈妥成交订单',
      [{field: 'notional', label: '名义本金', oldValue: '—', newValue: `${booking.finalNotional.toLocaleString()} ${orderCurrency}`}],
    );

    const created = await this.createAuditedOrder(session, 'ORDER_OFFLINE_CREATE', 'ORD-OFF', {
        source: input.source,
        direction: 'buy',
        placedByMode: 'agency',
        buyerOrgId: buyer.id,
        buyerOrgName: buyer.name,
        createdByUserId: session.user.id,
        endClientId: client?.id ?? '',
        endClientName: client?.name ?? '未指定客户（待分配）',
        contractId: contract?.id ?? null,
        contractName: contract?.name ?? null,
        contractMode: contract?.mode ?? null,
        custodianOrgId: custodian?.id ?? '',
        custodianName:
          explicitCustodian || client
            ? orgShortLabel(custodian, '默认托管行')
            : orgShortLabel(custodian, '待指定托管行'),
        custodianStatus: 'not_sent',
        suitabilityStatus: suitability.status,
        suitabilityNote: suitability.note,
        issuerOrgId: issuer.id,
        issuerName: orgShortLabel(issuer),
        productCode: input.productCode,
        productName: input.productName,
        currency: orderCurrency,
        notional: booking.finalNotional,
        orderType,
        limitUnderlying: orderType === 'LIMIT_PRICE' ? (input.limitUnderlying ?? null) : null,
        limitPrice: orderType === 'LIMIT_PRICE' ? (input.limitPrice ?? null) : null,
        limitCurrency: orderType === 'LIMIT_PRICE' ? (booking.limitCurrency ?? null) : null,
        settlementType: booking.settlementType ?? null,
        quantityMode: booking.quantityMode,
        sharesPerDay: booking.sharesPerDay ?? null,
        totalShares: booking.totalShares ?? null,
        indicativeNotional: booking.indicativeNotional ?? null,
        maxNotional: booking.maxNotional ?? null,
        denomination: input.denomination ?? null,
        solveKey,
        clientPrice: computedClientPrice,
        nakedPrice: round2(input.nakedPrice),
        uf: round2(input.uf),
        grossMargin: round2(input.uf),
        ibOrgId: client?.ibOrgId ?? null,
        ibRebateBps: client?.ibRebateBps ?? 0,
        terms: mergedTerms as object,
        isin: input.isin?.trim() || null,
        valoren: input.valoren?.trim() || null,
        ...computeDefaultOrderDates({
          underlying: input.underlying,
          tenor: input.tenor || mergedTerms.tenor,
          tradeDate: mergedTerms.tradeDate || undefined,
          issueDate: mergedTerms.issueDate || undefined,
        }),
        documents: [] as unknown as object,
        modifications: [initMod] as unknown as object,
        approvalRequired: false,
        status: 'confirmed',
        createdAt: nowLabel(),
    }, `(${input.source}, ${orderType}, solve=${solveKey})`);
    return mapOrder(created);
  }

  /** 存续持仓提前平仓 / 二级回购卖单（Unwind Order） */
  async createUnwindOrder(
    session: AuthenticatedSession,
    input: {positionId: string; notional: number; unwindPrice: number; reason?: string},
  ) {
    requireSide(session, 'buyer', 'desk');
    const pos = await this.prisma.lifecyclePosition.findUnique({where: {id: input.positionId}});
    if (!pos) throw new NotFoundException('目标存续持仓不存在');
    if (pos.status !== 'active') throw new BadRequestException('仅存续中（active）的持仓可发起提前平仓');

    if (session.side === 'buyer') {
      if (pos.buyerOrgId !== session.buyerOrgId) {
        throw new ForbiddenException('无权操作其他买方机构的持仓');
      }
      const linkedEcId = (session.user.linkedEndClientId || '').trim();
      if (linkedEcId && pos.endClientId !== linkedEcId) {
        throw new ForbiddenException('终端客户自主账号仅可平仓本人名下持仓');
      }
      if (!linkedEcId && session.user.dataScope === 'self' && pos.endClientId) {
        const client = await this.prisma.endClient.findUnique({where: {id: pos.endClientId}});
        if (client?.advisorUserId && client.advisorUserId !== session.user.id && pos.createdByUserId !== session.user.id) {
          throw new ForbiddenException('投顾无权操作同事名下客户的持仓');
        }
      }
    }

    const unwindNotional = round2(Number(input.notional));
    const unwindPrice = round2(Number(input.unwindPrice));
    if (!Number.isFinite(unwindNotional) || unwindNotional <= 0 || unwindNotional > pos.notional) {
      throw new BadRequestException(`平仓名义本金需在 0 ~ ${pos.notional.toLocaleString()} 之间`);
    }
    if (!Number.isFinite(unwindPrice) || unwindPrice <= 0 || unwindPrice > 200) {
      throw new BadRequestException('请填写有效的二级回购价格（如 98.5%）');
    }

    const placedByMode: OrderPlacedByMode = this.isSelfDirectedUser(session) ? 'self_directed' : 'agency';
    const buyerOrg = await this.prisma.organization.findUnique({where: {id: pos.buyerOrgId}});
    if (session.side === 'buyer') {
      assertBuyerModule(session, buyerOrg ? mapOrg(buyerOrg) : null, 'lifecycle', 'unwind');
      assertBuyerModule(session, buyerOrg ? mapOrg(buyerOrg) : null, 'order');
    }
    const needsApproval =
      session.side === 'buyer' &&
      resolveBuyerOrderNeedsApproval({
        orderApprovalEnabled: buyerOrg?.orderApprovalEnabled,
        approvalThresholdUsd: buyerOrg?.approvalThresholdUsd,
        finalNotional: unwindNotional,
        mode: 'threshold_only',
      });
    const initMod = this.buildModRecord(
      session,
      'unwind',
      input.reason?.trim() || `对持仓 ${pos.code} (${pos.isin}) 发起提前平仓赎回，回购价 ${unwindPrice}%`,
      [
        {field: 'notional', label: '平仓金额', oldValue: '—', newValue: `${unwindNotional.toLocaleString()} ${pos.currency}`},
        {field: 'clientPrice', label: '预期回购价', oldValue: '—', newValue: `${unwindPrice}%`},
      ],
    );

    const created = await this.createAuditedOrder(session, 'ORDER_UNWIND_CREATE', 'UNW-ORD', {
        source: 'unwind',
        direction: 'unwind',
        placedByMode,
        unwindPositionId: pos.id,
        buyerOrgId: pos.buyerOrgId,
        buyerOrgName: pos.buyerOrgName,
        createdByUserId: session.user.id,
        endClientId: pos.endClientId,
        endClientName: pos.endClientName,
        custodianOrgId: '',
        custodianName: pos.custodianName,
        custodianStatus: 'not_sent',
        suitabilityStatus: 'passed',
        suitabilityNote: '存续持仓提前赎回平仓',
        issuerOrgId: pos.calcAgentOrgId,
        issuerName: pos.calcAgentName,
        productCode: pos.productCode,
        productName: pos.productName,
        currency: pos.currency,
        notional: unwindNotional,
        orderType: 'MARKET_PRICE',
        quantityMode: 'notional',
        solveKey: 'notePrice',
        clientPrice: unwindPrice,
        nakedPrice: unwindPrice,
        uf: 0,
        grossMargin: 0,
        ibRebateBps: 0,
        terms: (pos.terms || {underlying: pos.underlying}) as object,
        isin: pos.isin,
        valoren: pos.valoren ?? null,
        tradeDate: new Date().toISOString().slice(0, 10),
        documents: [] as unknown as object,
        modifications: [initMod] as unknown as object,
        approvalRequired: needsApproval,
        status: needsApproval ? 'pending_approval' : 'pending_last_look',
        createdAt: nowLabel(),
    }, `unwind ${pos.code} (${unwindNotional} @ ${unwindPrice}%)`);
    return projectOrderForSession(mapOrder(created), session);
  }

  /** 分阶段修改订单信息（严格按状态与角色边界校验 + 变更对比留痕） */
  async amendOrder(
    session: AuthenticatedSession,
    orderId: string,
    input: {
      reason: string;
      notional?: number;
      sharesPerDay?: number;
      totalShares?: number;
      denomination?: number | null;
      currency?: string;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      endClientId?: string;
      custodianOrgId?: string;
      isin?: string;
      valoren?: string;
      fixingPrices?: Record<string, number>;
      tradeDate?: string;
      issueDate?: string;
      finalValuationDate?: string;
      maturityDate?: string;
    },
  ) {
    const reason = (input.reason || '').trim();
    if (!reason) throw new BadRequestException('修改订单必须填写变更原因');

    const row = await this.loadOrderWithAccess(session, orderId, ['buyer', 'desk', 'issuer']);
    if (session.side === 'buyer') {
      const buyerOrg = await this.prisma.organization.findUnique({where: {id: row.buyerOrgId}});
      assertBuyerModule(session, buyerOrg ? mapOrg(buyerOrg) : null, 'order', 'amend');
    }
    const current = mapOrder(row);
    const isSelfClient = this.isSelfDirectedUser(session);
    const editableFields = new Set(
      getEditableOrderFields(current, session.side, {
        isSelfDirectedEndClient: isSelfClient,
        canConfirmTs: session.user.permissions.includes('order:confirm_ts'),
      }),
    );
    if (editableFields.size === 0) {
      throw new ForbiddenException(`当前订单状态（${current.status}）或角色不允许修改订单信息`);
    }

    // 校验所有提交字段都在当前阶段/角色的可编辑集合内
    const fieldKeysToCheck: Array<keyof typeof input> = [
      'notional',
      'sharesPerDay',
      'totalShares',
      'denomination',
      'currency',
      'orderType',
      'limitUnderlying',
      'limitPrice',
      'endClientId',
      'custodianOrgId',
      'isin',
      'valoren',
      'fixingPrices',
      'tradeDate',
      'issueDate',
      'finalValuationDate',
      'maturityDate',
    ];
    for (const k of fieldKeysToCheck) {
      if (input[k] !== undefined && !editableFields.has(k as any)) {
        throw new ForbiddenException(`当前阶段或角色禁止修改字段：${String(k)}`);
      }
    }

    const beforeSnap: Record<string, unknown> = {
      notional: current.notional,
      sharesPerDay: current.sharesPerDay,
      totalShares: current.totalShares,
      denomination: current.denomination,
      currency: current.currency,
      orderType: current.orderType,
      limitUnderlying: current.limitUnderlying,
      limitPrice: current.limitPrice,
      endClientName: current.endClientName,
      custodianName: current.custodianName,
      isin: current.isin,
      valoren: current.valoren,
      fixingPrices: current.fixingPrices,
      tradeDate: current.tradeDate,
      issueDate: current.issueDate,
      finalValuationDate: current.finalValuationDate,
      maturityDate: current.maturityDate,
    };

    const updateData: Record<string, unknown> = {};
    let nextEndClientName = current.endClientName;
    let nextCustodianName = current.custodianName;
    let nextNotional = current.notional;
    let nextOrderType = current.orderType || 'MARKET_PRICE';
    let nextCurrency = current.currency;
    let nextLimitUnderlying = current.limitUnderlying;
    let nextLimitPrice = current.limitPrice;
    let nextSharesPerDay = current.sharesPerDay;
    let nextTotalShares = current.totalShares;
    let nextDenomination = current.denomination;

    // 1. 终端客户变更（含适当性与默认托管行刷新）
    if (input.endClientId !== undefined && input.endClientId !== current.endClientId) {
      const targetEcId = input.endClientId.trim();
      if (!targetEcId) {
        updateData.endClientId = '';
        updateData.endClientName = '未指定客户（待分配）';
        nextEndClientName = '未指定客户（待分配）';
        const suit = evaluateOrderSuitability(null, current.productCode);
        updateData.suitabilityStatus = suit.status;
        updateData.suitabilityNote = suit.note;
      } else {
        const ec = await this.prisma.endClient.findUnique({where: {id: targetEcId}});
        if (!ec || ec.buyerOrgId !== current.buyerOrgId) {
          throw new BadRequestException('所选终端客户不属于该订单所属买方机构');
        }
        if (session.side === 'buyer' && session.user.dataScope === 'self' && ec.advisorUserId && ec.advisorUserId !== session.user.id) {
          throw new ForbiddenException('投顾无权将订单分配给同事名下的客户');
        }
        updateData.endClientId = ec.id;
        updateData.endClientName = ec.name;
        updateData.ibOrgId = ec.ibOrgId ?? null;
        updateData.ibRebateBps = ec.ibRebateBps ?? 0;
        nextEndClientName = ec.name;
        const suit = evaluateOrderSuitability(ec, current.productCode);
        updateData.suitabilityStatus = suit.status;
        updateData.suitabilityNote = suit.note;
        if (input.custodianOrgId === undefined && ec.custodianOrgId) {
          const cust = await this.prisma.organization.findUnique({where: {id: ec.custodianOrgId}});
          if (cust) {
            updateData.custodianOrgId = cust.id;
            updateData.custodianName = orgShortLabel(cust, cust.name);
            nextCustodianName = orgShortLabel(cust, cust.name);
          }
        }
      }
    }

    // 2. 托管行变更
    if (input.custodianOrgId !== undefined && input.custodianOrgId !== current.custodianOrgId) {
      const cust = await this.prisma.organization.findUnique({where: {id: input.custodianOrgId}});
      if (!cust || cust.roleType !== 'custodian') {
        throw new BadRequestException('所选托管行无效');
      }
      updateData.custodianOrgId = cust.id;
      updateData.custodianName = orgShortLabel(cust, cust.name);
      nextCustodianName = orgShortLabel(cust, cust.name);
    }

    // 3. 未成交前的规模/币种/下单方式/限价变更
    const bookingTouched =
      input.notional !== undefined ||
      input.sharesPerDay !== undefined ||
      input.totalShares !== undefined ||
      input.denomination !== undefined ||
      input.currency !== undefined ||
      input.orderType !== undefined ||
      input.limitUnderlying !== undefined ||
      input.limitPrice !== undefined;

    if (bookingTouched) {
      nextCurrency = (input.currency || current.currency).toUpperCase();
      nextOrderType = input.orderType ?? current.orderType ?? 'MARKET_PRICE';
      nextLimitUnderlying = input.limitUnderlying !== undefined ? input.limitUnderlying : current.limitUnderlying;
      nextLimitPrice = input.limitPrice !== undefined ? input.limitPrice : current.limitPrice;
      nextSharesPerDay = input.sharesPerDay !== undefined ? input.sharesPerDay : current.sharesPerDay;
      nextTotalShares = input.totalShares !== undefined ? input.totalShares : current.totalShares;
      nextDenomination = input.denomination === null ? undefined : (input.denomination ?? current.denomination);

      const booking = validateOrderBooking({
        productCode: current.productCode,
        underlying: current.terms.underlying || 'NVDA.US',
        currency: nextCurrency,
        orderType: nextOrderType,
        limitUnderlying: nextOrderType === 'LIMIT_PRICE' ? nextLimitUnderlying : undefined,
        limitPrice: nextOrderType === 'LIMIT_PRICE' ? nextLimitPrice : undefined,
        settlementType: current.settlementType,
        notional: input.notional ?? current.notional,
        sharesPerDay: nextSharesPerDay,
        totalShares: nextTotalShares,
        denomination: nextDenomination,
        terms: current.terms,
      });
      if (!booking.valid) {
        throw new BadRequestException(booking.error || '修改后的下单要素校验不通过');
      }
      nextNotional = booking.finalNotional;
      updateData.currency = nextCurrency;
      updateData.notional = nextNotional;
      updateData.orderType = nextOrderType;
      updateData.limitUnderlying = nextOrderType === 'LIMIT_PRICE' ? (nextLimitUnderlying ?? null) : null;
      updateData.limitPrice = nextOrderType === 'LIMIT_PRICE' ? (nextLimitPrice ?? null) : null;
      updateData.limitCurrency = nextOrderType === 'LIMIT_PRICE' ? (booking.limitCurrency ?? null) : null;
      updateData.sharesPerDay = booking.sharesPerDay ?? null;
      updateData.totalShares = booking.totalShares ?? null;
      updateData.indicativeNotional = booking.indicativeNotional ?? null;
      updateData.maxNotional = booking.maxNotional ?? null;
      updateData.denomination = nextDenomination ?? null;

      // 若机构开通审批且改大金额跨过审批阈值，自动退回待审批状态
      if (current.status === 'pending_last_look' && nextNotional > current.notional) {
        const buyerOrg = await this.prisma.organization.findUnique({where: {id: current.buyerOrgId}});
        if (
          resolveBuyerOrderNeedsApproval({
            orderApprovalEnabled: buyerOrg?.orderApprovalEnabled,
            approvalThresholdUsd: buyerOrg?.approvalThresholdUsd,
            finalNotional: nextNotional,
            mode: 'threshold_only',
          })
        ) {
          updateData.status = 'pending_approval';
          updateData.approvalRequired = true;
        }
      }
    }

    // 4. 成交后的证券编码、期初定盘与关键日期修正
    if (input.isin !== undefined) updateData.isin = input.isin.trim() || null;
    if (input.valoren !== undefined) updateData.valoren = input.valoren.trim() || null;
    if (input.fixingPrices !== undefined) {
      for (const [sym, px] of Object.entries(input.fixingPrices)) {
        if (!Number.isFinite(Number(px)) || Number(px) <= 0) {
          throw new BadRequestException(`标的 ${sym} 的定盘价必须为正数`);
        }
      }
      updateData.fixingPrices = input.fixingPrices as unknown as object;
    }
    if (input.tradeDate !== undefined) updateData.tradeDate = input.tradeDate.trim() || null;
    if (input.issueDate !== undefined) updateData.issueDate = input.issueDate.trim() || null;
    if (input.finalValuationDate !== undefined) updateData.finalValuationDate = input.finalValuationDate.trim() || null;
    if (input.maturityDate !== undefined) updateData.maturityDate = input.maturityDate.trim() || null;

    const afterSnap: Record<string, unknown> = {
      notional: nextNotional,
      sharesPerDay: nextSharesPerDay,
      totalShares: nextTotalShares,
      denomination: nextDenomination,
      currency: nextCurrency,
      orderType: nextOrderType,
      limitUnderlying: nextOrderType === 'LIMIT_PRICE' ? nextLimitUnderlying : undefined,
      limitPrice: nextOrderType === 'LIMIT_PRICE' ? nextLimitPrice : undefined,
      endClientName: nextEndClientName,
      custodianName: nextCustodianName,
      isin: input.isin !== undefined ? (input.isin.trim() || undefined) : current.isin,
      valoren: input.valoren !== undefined ? (input.valoren.trim() || undefined) : current.valoren,
      fixingPrices: input.fixingPrices !== undefined ? input.fixingPrices : current.fixingPrices,
      tradeDate: input.tradeDate !== undefined ? (input.tradeDate.trim() || undefined) : current.tradeDate,
      issueDate: input.issueDate !== undefined ? (input.issueDate.trim() || undefined) : current.issueDate,
      finalValuationDate:
        input.finalValuationDate !== undefined ? (input.finalValuationDate.trim() || undefined) : current.finalValuationDate,
      maturityDate: input.maturityDate !== undefined ? (input.maturityDate.trim() || undefined) : current.maturityDate,
    };

    const diffs = buildOrderFieldDiffs(beforeSnap, afterSnap, {
      notional: '名义本金',
      sharesPerDay: '每日接股数',
      totalShares: '总接股数',
      denomination: '单张面额',
      currency: '下单币种',
      orderType: '下单方式',
      limitUnderlying: '限价标的',
      limitPrice: '限价价格',
      endClientName: '终端客户',
      custodianName: '交收托管行',
      isin: 'ISIN 编码',
      valoren: 'Valoren',
      fixingPrices: '期初定盘价',
      tradeDate: '交易日',
      issueDate: '起息日',
      finalValuationDate: '最终估值日',
      maturityDate: '到期日',
    });

    if (diffs.length === 0) {
      throw new BadRequestException('未检测到任何字段变化');
    }

    if (updateData.status === 'pending_approval') {
      diffs.push({field: 'status', label: '订单状态', oldValue: current.status, newValue: 'pending_approval（超阈值重审）'});
    }

    const modRecord = this.buildModRecord(session, 'amend', reason, diffs);
    if (diffs.some((diff) => ['isin', 'valoren', 'fixingPrices', 'tradeDate', 'issueDate', 'finalValuationDate', 'maturityDate'].includes(diff.field))) {
      updateData.settlementEvidenceConfirmed = false;
    }
    if (diffs.some((diff) => ['custodianOrgId', 'endClientId'].includes(diff.field))) {
      Object.assign(updateData, {custodianStatus: 'not_sent', custodianSentAt: null, custodianConfirmedAt: null});
    }
    updateData.modifications = this.appendMod(row.modifications, modRecord) as unknown as object;

    const updated = await this.auditedOrderUpdate(
      session, row, updateData, 'ORDER_AMEND',
      `${row.code} 修改 ${diffs.map((d) => `${d.label}:${d.oldValue}->${d.newValue}`).join('; ')} | 原因: ${reason}`,
    );
    return projectOrderForSession(mapOrder(updated), session);
  }

  /** 成交前撤单 */
  async cancelOrder(session: AuthenticatedSession, orderId: string, reason: string) {
    const row = await this.loadOrderWithAccess(session, orderId, ['buyer', 'desk']);
    const current = mapOrder(row);
    let next: TradeOrder;
    try {
      next = applyOrderCancellation(current, reason);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : '无法撤单');
    }
    const mod = this.buildModRecord(session, 'cancel', reason, [
      {field: 'status', label: '订单状态', oldValue: current.status, newValue: 'cancelled'},
    ]);
    const updated = await this.auditedOrderUpdate(session, row, {
        status: next.status,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_CANCEL', `${row.code} 已撤单，原因: ${reason}`);
    return projectOrderForSession(mapOrder(updated), session);
  }

  async approveOrder(session: AuthenticatedSession, orderId: string, approved: boolean, reason?: string) {
    if (typeof approved !== 'boolean') throw new BadRequestException('审批结果必须为布尔值');
    const row = await this.loadOrderWithAccess(session, orderId, ['buyer', 'desk']);
    if (this.isSelfDirectedUser(session)) {
      throw new ForbiddenException('终端客户自主账号无权审批订单');
    }
    if (session.side === 'buyer') {
      const buyerOrg = await this.prisma.organization.findUnique({where: {id: row.buyerOrgId}});
      // 在途可批：只要求订单模块仍开通；approve 子功能关闭后仍须能清完 pending_approval
      assertBuyerModule(session, buyerOrg ? mapOrg(buyerOrg) : null, 'order');
    }
    let next: TradeOrder;
    try {
      next = applyOrderApproval(mapOrder(row), approved);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : '当前订单不可审批');
    }
    const mod = this.buildModRecord(
      session,
      'approve',
      reason?.trim() || (approved ? '买方/风控内部审批通过，派发发行商执行' : '内部审批否决，关闭订单'),
      [{field: 'status', label: '订单状态', oldValue: row.status, newValue: next.status}],
    );
    const updated = await this.auditedOrderUpdate(session, row, {
        status: next.status,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_APPROVE', `${row.code} approved=${approved}`);
    return projectOrderForSession(mapOrder(updated), session);
  }

  /** 统一校验发行商侧执行/代录权限（自有合约允许买方机构管理员代录，平台合约严格仅限 Desk/Issuer） */
  private assertIssuerExecutionAccess(session: AuthenticatedSession, order: Pick<TradeOrder, 'contractMode'>) {
    return assertIssuerExecutionAccess(session, order);
  }

  private channelTag(channel: 'issuer_portal' | 'desk_proxy' | 'buyer_own_proxy' | 'issuer_api'): string {
    return channelTag(channel);
  }

  async issuerLastLook(
    session: AuthenticatedSession,
    orderId: string,
    action: 'confirm' | 'reprice' | 'decline',
    newClientPrice?: number,
    reason?: string,
    externalRef?: string,
  ) {
    const row = await this.loadOrderWithAccess(session, orderId, ['issuer', 'desk', 'buyer']);
    const mapped = mapOrder(row);
    const channel = this.assertIssuerExecutionAccess(session, mapped);
    let next: TradeOrder;
    try {
      next = applyIssuerLastLook(mapped, action, newClientPrice);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Last Look 失败');
    }
    const prefix = `[${this.channelTag(channel)}${externalRef?.trim() ? ` · ${externalRef.trim()}` : ''}] `;
    const actionText =
      action === 'confirm'
        ? `${prefix}确认成交，进入定盘与出具 Final TS 阶段`
        : action === 'reprice'
          ? `${prefix}按最新市场重报对客价至 ${next.clientPrice}`
          : `${prefix}拒单 / 未成交`;
    const diffs: OrderFieldChange[] = [
      {field: 'status', label: '订单状态', oldValue: row.status, newValue: next.status},
    ];
    if (action === 'reprice') {
      diffs.push({field: 'clientPrice', label: '对客价', oldValue: String(row.clientPrice), newValue: String(next.clientPrice)});
    }
    const confirmedDates =
      action === 'confirm'
        ? computeDefaultOrderDates({
            underlying: mapped.terms.underlying,
            tenor: mapped.terms.tenor,
            tradeDate: row.tradeDate || mapped.terms.tradeDate || undefined,
            issueDate: row.issueDate || mapped.terms.issueDate || undefined,
          })
        : null;
    const mod = this.buildModRecord(session, 'last_look', reason?.trim() ? `${prefix}${reason.trim()}` : actionText, diffs);
    const updated = await this.auditedOrderUpdate(session, row, {
        status: next.status,
        clientPrice: next.clientPrice,
        previousClientPrice: next.previousClientPrice ?? null,
        tradeDate: confirmedDates ? (row.tradeDate || confirmedDates.tradeDate) : row.tradeDate,
        issueDate: confirmedDates ? (row.issueDate || confirmedDates.issueDate) : row.issueDate,
        finalValuationDate: confirmedDates
          ? (row.finalValuationDate || confirmedDates.finalValuationDate)
          : row.finalValuationDate,
        maturityDate: confirmedDates ? (row.maturityDate || confirmedDates.maturityDate) : row.maturityDate,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_LAST_LOOK',
      `${row.code} action=${action} channel=${channel}${externalRef ? ` ref=${externalRef}` : ''}`,
    );
    return projectOrderForSession(mapOrder(updated), session);
  }

  /**
   * 模拟投行直连 API 自动回执（便于演示及未来无缝对接 FIX / REST / Contineo 投行通道）：
   * - pending_last_look -> 自动模拟投行撮合引擎回推成交（Filled）
   * - confirmed -> 自动拉取 Yahoo 最新股价定盘 + 分配 ISIN/Valoren + 推算交易日期 + 归档标准 Final TS
   */
  async simulateIssuerApiCallback(
    session: AuthenticatedSession,
    orderId: string,
    step?: 'fill' | 'confirm_ts',
  ) {
    if (!useDemoSettlement()) throw new ForbiddenException('模拟投行 API 回执仅在非生产演示环境可用');
    const row = await this.loadOrderWithAccess(session, orderId, ['issuer', 'desk', 'buyer']);
    const current = mapOrder(row);
    this.assertIssuerExecutionAccess(session, current);

    const targetStep =
      step ||
      (current.status === 'pending_last_look'
        ? 'fill'
        : current.status === 'confirmed'
          ? 'confirm_ts'
          : null);

    if (targetStep === 'fill') {
      if (!session.user.permissions.includes('order:last_look')) {
        throw new ForbiddenException('缺少成交确认/代录权限 (order:last_look)');
      }
      if (current.status !== 'pending_last_look') {
        throw new BadRequestException('仅「委托执行 / Last Look」状态可模拟投行 API 成交回执');
      }
      const apiRef = `API-${current.issuerName.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()}-${Date.now().toString().slice(-6)}`;
      const next = applyIssuerLastLook(current, 'confirm');
      const mod = this.buildModRecord(
        session,
        'last_look',
        `[投行直连 API 自动回执 · ${apiRef}] ${current.issuerName} 定价引擎已自动确认成交（Filled @ ${current.clientPrice}）`,
        [{field: 'status', label: '订单状态', oldValue: current.status, newValue: next.status}],
      );
      const fillDates = computeDefaultOrderDates({
        underlying: current.terms.underlying,
        tenor: current.terms.tenor,
        tradeDate: row.tradeDate || current.terms.tradeDate || undefined,
        issueDate: row.issueDate || current.terms.issueDate || undefined,
      });
      const updated = await this.auditedOrderUpdate(session, row, {
          status: next.status,
          tradeDate: row.tradeDate || fillDates.tradeDate,
          issueDate: row.issueDate || fillDates.issueDate,
          finalValuationDate: row.finalValuationDate || fillDates.finalValuationDate,
          maturityDate: row.maturityDate || fillDates.maturityDate,
          modifications: this.appendMod(row.modifications, mod) as unknown as object,
      }, 'ORDER_ISSUER_API_FILL', `${row.code} apiRef=${apiRef}`);
      return projectOrderForSession(mapOrder(updated), session);
    }

    if (targetStep === 'confirm_ts') {
      if (!session.user.permissions.includes('order:confirm_ts')) {
        throw new ForbiddenException('缺少定盘与确认 TS 权限 (order:confirm_ts)');
      }
      if (current.status !== 'confirmed') {
        throw new BadRequestException('仅「已成交 · 待定盘与 TS」状态可模拟投行 API 回推定盘与 Final TS');
      }
      const apiRef = `TS-${Date.now().toString().slice(-6)}`;
      const summaryText = [
        `FINAL TERM SHEET (AUTO-GENERATED VIA ISSUER API ${apiRef})`,
        `Order Code: ${current.code}`,
        `Issuer: ${current.issuerName}`,
        `Product: ${current.productName} (${current.productCode})`,
        `Underlyings: ${current.terms.underlying || '-'}`,
        `Notional: ${current.notional.toLocaleString()} ${current.currency}`,
        `Client Price: ${current.clientPrice}`,
        `Generated At: ${nowLabel()}`,
      ].join('\n');
      const base64 = `data:text/plain;base64,${Buffer.from(summaryText, 'utf8').toString('base64')}`;
      return this.confirmOrderTs(session, orderId, {
        autoFetchMarketFixing: true,
        finalTsDocument: {
          name: `Final_TermSheet_${current.code}_${apiRef}.txt`,
          mimeType: 'text/plain',
          sizeBytes: Buffer.byteLength(summaryText, 'utf8'),
          contentBase64: base64,
          note: `投行直连 API (${apiRef}) 自动回推标准 Final Term Sheet`,
        },
        reason: `[投行直连 API 自动回执 · ${apiRef}] 自动锁定最新市场收盘定盘价、配发 ISIN/Valoren 并归档 Final Term Sheet`,
      });
    }

    throw new BadRequestException('当前订单状态不支持模拟投行 API 回执（仅待成交或待定盘状态可用）');
  }

  async respondReprice(session: AuthenticatedSession, orderId: string, accept: boolean, reason?: string) {
    const row = await this.loadOrderWithAccess(session, orderId, ['buyer']);
    let next: TradeOrder;
    try {
      next = respondToReprice(mapOrder(row), accept);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : '无需响应重报');
    }
    const mod = this.buildModRecord(
      session,
      'reprice_reply',
      reason?.trim() || (accept ? `买方接受重报对客价 ${row.clientPrice}，确认成交` : '买方放弃重报价，订单关闭'),
      [{field: 'status', label: '订单状态', oldValue: row.status, newValue: next.status}],
    );
    const acceptDates = accept
      ? computeDefaultOrderDates({
          underlying: next.terms.underlying,
          tenor: next.terms.tenor,
          tradeDate: row.tradeDate || undefined,
          issueDate: row.issueDate || undefined,
        })
      : null;
    const updated = await this.auditedOrderUpdate(session, row, {
        status: next.status,
        tradeDate: acceptDates ? (row.tradeDate || acceptDates.tradeDate) : row.tradeDate,
        issueDate: acceptDates ? (row.issueDate || acceptDates.issueDate) : row.issueDate,
        finalValuationDate: acceptDates
          ? (row.finalValuationDate || acceptDates.finalValuationDate)
          : row.finalValuationDate,
        maturityDate: acceptDates ? (row.maturityDate || acceptDates.maturityDate) : row.maturityDate,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_REPRICE_REPLY', `${row.code} accept=${accept}`);
    return projectOrderForSession(mapOrder(updated), session);
  }

  /** 录入期初定盘价、配发 ISIN/Valoren、上传 Final TS 并确认官方观察日历（推进至 ts_confirmed） */
  async confirmOrderTs(
    session: AuthenticatedSession,
    orderId: string,
    input: {
      isin?: string;
      valoren?: string;
      fixingPrices?: Record<string, number>;
      autoFetchMarketFixing?: boolean;
      tradeDate?: string;
      issueDate?: string;
      finalValuationDate?: string;
      maturityDate?: string;
      officialSchedule?: OrderScheduleOverride[];
      finalTsDocument?: {
        name: string;
        mimeType?: string;
        sizeBytes?: number;
        contentBase64?: string;
        url?: string;
        note?: string;
      };
      reason?: string;
    },
  ) {
    const row = await this.loadOrderWithAccess(session, orderId, ['issuer', 'desk', 'buyer']);
    const current = mapOrder(row);
    const channel = this.assertIssuerExecutionAccess(session, current);
    if (current.status !== 'confirmed' && current.status !== 'ts_confirmed') {
      throw new BadRequestException('仅已成交未起息的订单可执行定盘与 Final TS 确认');
    }

    const demo = useDemoSettlement();
    if (!demo && input.autoFetchMarketFixing) throw new BadRequestException('正式定盘必须手工核验录入，不可使用即时行情');
    const parsedUnderlyings = parseUnderlyings(current.terms.underlying || 'NVDA.US');
    const reuseEvidence = demo || row.settlementEvidenceConfirmed;
    const resolvedFixing: Record<string, number> = reuseEvidence ? {...(current.fixingPrices || {})} : {};
    if (input.fixingPrices && Object.keys(input.fixingPrices).length > 0) {
      for (const [sym, px] of Object.entries(input.fixingPrices)) {
        const val = demo ? Number(px) : px;
        if (!Number.isFinite(val) || val <= 0) {
          throw new BadRequestException(`标的 ${sym} 的期初定盘价必须为正数`);
        }
        resolvedFixing[sym] = demo ? round2(val) : val;
      }
    } else if (demo && (input.autoFetchMarketFixing || Object.keys(resolvedFixing).length === 0)) {
      const quoteMap = await this.market.getQuotes(parsedUnderlyings.map((u) => u.code));
      for (const u of parsedUnderlyings) {
        const q = quoteMap[u.code];
        resolvedFixing[u.code] = round2(q?.price ?? u.defaultSpotPrice ?? 100);
      }
    }

    const defaultDates = computeDefaultOrderDates({
      underlying: current.terms.underlying,
      tenor: current.terms.tenor,
      tradeDate: input.tradeDate?.trim() || current.tradeDate || undefined,
      issueDate: input.issueDate?.trim() || current.issueDate || undefined,
    });
    const tradeDate = input.tradeDate?.trim() || current.tradeDate || defaultDates.tradeDate;
    const issueDate = input.issueDate?.trim() || current.issueDate || defaultDates.issueDate;
    const finalValuationDate =
      input.finalValuationDate?.trim() || current.finalValuationDate || defaultDates.finalValuationDate;
    const maturityDate =
      input.maturityDate?.trim() || current.maturityDate || defaultDates.maturityDate;

    const isin =
      input.isin?.trim() ||
      (reuseEvidence ? current.isin : undefined) ||
      (demo ? `XS29${String(Math.floor(100000 + Math.random() * 899999))}` : '');
    const valoren =
      input.valoren?.trim() ||
      (reuseEvidence ? current.valoren : undefined) ||
      (demo ? String(Math.floor(13000000 + Math.random() * 999999)) : '');

    let nextDocs: OrderDocument[] = [...(current.documents || [])];
    if (input.finalTsDocument?.name?.trim()) {
      if (
        input.finalTsDocument.contentBase64 &&
        input.finalTsDocument.contentBase64.length > MAX_DOC_BASE64_LENGTH
      ) {
        throw new BadRequestException('Final TS 附件体积超过 3MB 上限');
      }
      nextDocs = [
        {
          id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          type: 'final_ts',
          name: input.finalTsDocument.name.trim(),
          mimeType: input.finalTsDocument.mimeType || 'application/pdf',
          sizeBytes: input.finalTsDocument.sizeBytes,
          contentBase64: input.finalTsDocument.contentBase64,
          url: input.finalTsDocument.url,
          note: input.finalTsDocument.note,
          uploadedBy: session.user.displayName || session.user.email,
          uploadedRole: session.user.roleName || session.user.roleCode,
          uploadedAt: nowLabel(),
        },
        ...nextDocs,
      ];
    }

    const nextOfficialSchedule = input.officialSchedule ?? current.officialSchedule;
    if (!demo) {
      if (!reuseEvidence && !input.officialSchedule) throw new BadRequestException('请重新录入并核验官方观察日历');
      assertOfficialTerms({
        ...current, isin, valoren, fixingPrices: resolvedFixing, documents: nextDocs,
        tradeDate, issueDate, finalValuationDate, maturityDate, officialSchedule: nextOfficialSchedule,
      });
    }

    const diffs = buildOrderFieldDiffs(
      {
        status: current.status,
        isin: current.isin,
        valoren: current.valoren,
        fixingPrices: current.fixingPrices,
        issueDate: current.issueDate,
        maturityDate: current.maturityDate,
      },
      {
        status: 'ts_confirmed',
        isin,
        valoren,
        fixingPrices: resolvedFixing,
        issueDate,
        maturityDate,
      },
      {
        status: '订单状态',
        isin: 'ISIN 编码',
        valoren: 'Valoren',
        fixingPrices: '期初定盘价',
        issueDate: '起息日',
        maturityDate: '到期日',
      },
    );
    if (input.finalTsDocument?.name?.trim()) {
      diffs.push({field: 'final_ts', label: 'Final Term Sheet', oldValue: '—', newValue: input.finalTsDocument.name.trim()});
    }

    const mod = this.buildModRecord(
      session,
      'confirm_ts',
      input.reason?.trim() || `[${this.channelTag(channel)}] 录入期初定盘价并确认 Final Term Sheet 与官方观察日历`,
      diffs,
    );

    const updated = await this.auditedOrderUpdate(session, row, {
        status: 'ts_confirmed',
        settlementEvidenceConfirmed: !demo,
        isin,
        valoren,
        fixingPrices: resolvedFixing as unknown as object,
        tradeDate,
        issueDate,
        finalValuationDate,
        maturityDate,
        officialSchedule: nextOfficialSchedule ? (nextOfficialSchedule as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        documents: nextDocs as unknown as object,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_CONFIRM_TS', `${row.code} ISIN=${isin} fixing=${JSON.stringify(resolvedFixing)}`);
    return projectOrderForSession(mapOrder(updated), session);
  }

  /** 上传/追加订单文档（按角色与文档类型做权限管控） */
  async addOrderDocument(
    session: AuthenticatedSession,
    orderId: string,
    input: {
      type: OrderDocumentType;
      name: string;
      mimeType?: string;
      sizeBytes?: number;
      contentBase64?: string;
      url?: string;
      note?: string;
    },
  ) {
    const row = await this.loadOrderWithAccess(session, orderId, ['buyer', 'desk', 'issuer']);
    const name = (input.name || '').trim();
    if (!name) throw new BadRequestException('请提供文档文件名');
    if (input.contentBase64 && input.contentBase64.length > MAX_DOC_BASE64_LENGTH) {
      throw new BadRequestException('附件体积不能超过 3MB');
    }

    // 细分角色上传文档类型权限
    if (session.side === 'buyer' && input.type === 'final_ts') {
      const access = canActAsIssuerExecution(mapOrder(row), session.side, {
        isSelfDirectedEndClient: this.isSelfDirectedUser(session),
      });
      if (!access.allowed || !session.user.permissions.includes('order:confirm_ts')) {
        throw new ForbiddenException('Final Term Sheet 仅允许发行商、分销台或自有直签合约的买方授权管理员上传');
      }
    }
    if (session.side === 'issuer' && (input.type === 'client_confirm' || input.type === 'custodian_instruction')) {
      throw new ForbiddenException('发行商无权上传客户回执或买方托管指令');
    }

    const doc: OrderDocument = {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      type: input.type,
      name,
      mimeType: input.mimeType || 'application/pdf',
      sizeBytes: input.sizeBytes,
      contentBase64: input.contentBase64,
      url: input.url,
      note: input.note?.trim() || undefined,
      uploadedBy: session.user.displayName || session.user.email,
      uploadedRole: session.user.roleName || session.user.roleCode,
      uploadedAt: nowLabel(),
    };
    const prevDocs = Array.isArray(row.documents) ? (row.documents as unknown as OrderDocument[]) : [];
    const mod = this.buildModRecord(
      session,
      'document',
      input.note?.trim() || `上传 ${getOrderDocumentTypeLabel(input.type)}：${name}`,
      [{field: input.type, label: getOrderDocumentTypeLabel(input.type), oldValue: '—', newValue: name}],
    );
    const updated = await this.auditedOrderUpdate(session, row, {
        documents: [doc, ...prevDocs] as unknown as object,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_DOC_UPLOAD', `${row.code} ${input.type} ${name}`);
    return projectOrderForSession(mapOrder(updated), session);
  }

  /** 推进托管行交割指令状态（独立于发行商流转） */
  async updateCustodianStatus(
    session: AuthenticatedSession,
    orderId: string,
    targetStatus: CustodianStatus,
    note?: string,
  ) {
    const row = await this.loadOrderWithAccess(session, orderId, ['buyer', 'desk']);
    if (this.isSelfDirectedUser(session)) {
      throw new ForbiddenException('终端客户自主账号不可直接操作机构托管指令状态');
    }
    if (row.status !== 'confirmed' && row.status !== 'ts_confirmed') {
      throw new BadRequestException('仅已成交未起息的订单可推进托管指令状态');
    }
    if (row.isSplitParent) {
      throw new BadRequestException('该母单已拆分为子单，请分别在各子单上跟进托管交割');
    }
    const prevStatus = (row.custodianStatus || 'not_sent') as CustodianStatus;
    if (!['sent', 'confirmed'].includes(targetStatus)) throw new BadRequestException('无效的托管交割目标状态');
    if (targetStatus === prevStatus) return projectOrderForSession(mapOrder(row), session);
    if (prevStatus === 'confirmed' || (!useDemoSettlement() &&
        ((targetStatus === 'confirmed' && (prevStatus !== 'sent' || !row.custodianSentAt)) || !note?.trim()))) {
      throw new BadRequestException('托管交割须按「已发送 → 已确认」推进并记录凭证');
    }
    const now = nowLabel();
    const mod = this.buildModRecord(
      session,
      'custodian',
      note?.trim() || `托管指令状态更新：${getCustodianStatusLabel(prevStatus)} → ${getCustodianStatusLabel(targetStatus)}`,
      [
        {
          field: 'custodianStatus',
          label: '托管交割进度',
          oldValue: getCustodianStatusLabel(prevStatus),
          newValue: getCustodianStatusLabel(targetStatus),
        },
      ],
    );
    const updated = await this.auditedOrderUpdate(session, row, {
        custodianStatus: targetStatus,
        custodianSentAt: targetStatus === 'sent' ? now : (row.custodianSentAt || (targetStatus === 'confirmed' ? now : null)),
        custodianConfirmedAt: targetStatus === 'confirmed' ? now : null,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_CUSTODIAN_STATUS', `${row.code} custodian=${targetStatus} ref=${note?.trim() || '—'}`);
    return projectOrderForSession(mapOrder(updated), session);
  }

  /** 母单拆分子单分账（Block Order Allocation） */
  async splitOrder(
    session: AuthenticatedSession,
    orderId: string,
    allocations: SplitAllocationItem[],
    reason?: string,
  ) {
    const row = await this.loadOrderWithAccess(session, orderId, ['buyer', 'desk']);
    if (this.isSelfDirectedUser(session)) {
      throw new ForbiddenException('终端客户自主账号不支持母单拆单分账');
    }
    if (session.side === 'buyer') {
      const buyerOrg = await this.prisma.organization.findUnique({where: {id: row.buyerOrgId}});
      assertBuyerModule(session, buyerOrg ? mapOrg(buyerOrg) : null, 'order', 'split');
    }
    const parent = mapOrder(row);
    const check = validateSplitAllocations(parent, allocations);
    if (!check.valid) {
      throw new BadRequestException(check.error || '母单拆单参数无效');
    }

    // 校验每笔子单指定的终端客户与托管行
    const resolvedItems: Array<{
      client: NonNullable<Awaited<ReturnType<PrismaService['endClient']['findUnique']>>>;
      custodian: Awaited<ReturnType<PrismaService['organization']['findUnique']>>;
      notional: number;
    }> = [];

    for (const item of allocations) {
      const client = await this.prisma.endClient.findUnique({where: {id: item.endClientId}});
      if (!client || client.buyerOrgId !== parent.buyerOrgId) {
        throw new BadRequestException(`终端客户 ${item.endClientId} 不属于该订单所属买方机构`);
      }
      if (session.side === 'buyer' && session.user.dataScope === 'self' && client.advisorUserId && client.advisorUserId !== session.user.id) {
        throw new ForbiddenException(`投顾无权将母单拆分给同事名下客户（${client.name}）`);
      }
      const custId = item.custodianOrgId || client.custodianOrgId;
      const custodian = custId
        ? await this.prisma.organization.findUnique({where: {id: custId}})
        : await this.prisma.organization.findFirst({where: {roleType: 'custodian'}});
      resolvedItems.push({client, custodian, notional: round2(Number(item.notional))});
    }

    const splitReason = reason?.trim() || `母单 ${parent.code} 拆分为 ${resolvedItems.length} 笔客户子单`;
    const parentMod = this.buildModRecord(
      session,
      'split',
      splitReason,
      resolvedItems.map((it, idx) => ({
        field: `child_${idx + 1}`,
        label: `子单 #${idx + 1}`,
        oldValue: '母单统一头寸',
        newValue: `${it.client.name} · ${it.notional.toLocaleString()} ${parent.currency}`,
      })),
    );

    const children = await this.prisma.$transaction(async (tx) => {
      await this.updateOrder(tx, row, {
          isSplitParent: true,
          modifications: this.appendMod(row.modifications, parentMod) as unknown as object,
      });
      const createdChildren = [];
      for (let i = 0; i < resolvedItems.length; i++) {
        const it = resolvedItems[i];
        const suffix = String.fromCharCode(65 + i); // A, B, C...
        const suit = evaluateOrderSuitability(it.client, parent.productCode);
        const childMod = this.buildModRecord(
          session,
          'split',
          `由母单 ${parent.code} 分账拆出（${splitReason}）`,
          [
            {field: 'notional', label: '分账名义本金', oldValue: String(parent.notional), newValue: `${it.notional.toLocaleString()} ${parent.currency}`},
            {field: 'endClientName', label: '终端客户', oldValue: parent.endClientName, newValue: it.client.name},
          ],
        );
        const child = await tx.tradeOrder.create({
          data: {
            id: `ord-${randomUUID()}`,
            code: `${parent.code}-${suffix}`,
            source: 'split',
            direction: 'buy',
            placedByMode: 'agency',
            rfqId: row.rfqId,
            listingId: row.listingId,
            parentOrderId: parent.id,
            buyerOrgId: row.buyerOrgId,
            buyerOrgName: row.buyerOrgName,
            createdByUserId: session.user.id,
            endClientId: it.client.id,
            endClientName: it.client.name,
            contractId: row.contractId,
            contractName: row.contractName,
            contractMode: row.contractMode,
            custodianOrgId: it.custodian?.id ?? row.custodianOrgId,
            custodianName: orgShortLabel(it.custodian, row.custodianName),
            custodianStatus: 'not_sent',
            suitabilityStatus: suit.status,
            suitabilityNote: suit.note,
            issuerOrgId: row.issuerOrgId,
            issuerName: row.issuerName,
            productCode: row.productCode,
            productName: row.productName,
            currency: row.currency,
            notional: it.notional,
            orderType: row.orderType,
            limitUnderlying: row.limitUnderlying,
            limitPrice: row.limitPrice,
            limitCurrency: row.limitCurrency,
            settlementType: row.settlementType,
            quantityMode: row.quantityMode,
            sharesPerDay: row.sharesPerDay,
            totalShares: row.totalShares,
            denomination: row.denomination,
            solveKey: row.solveKey,
            clientPrice: row.clientPrice,
            previousClientPrice: row.previousClientPrice,
            nakedPrice: row.nakedPrice,
            uf: row.uf,
            grossMargin: row.grossMargin,
            ibOrgId: it.client.ibOrgId ?? null,
            ibRebateBps: it.client.ibRebateBps ?? 0,
            terms: row.terms as object,
            isin: row.isin,
            valoren: row.valoren,
            fixingPrices: row.fixingPrices as Prisma.InputJsonValue ?? Prisma.DbNull,
            tradeDate: row.tradeDate,
            issueDate: row.issueDate,
            finalValuationDate: row.finalValuationDate,
            maturityDate: row.maturityDate,
            officialSchedule: row.officialSchedule as Prisma.InputJsonValue ?? Prisma.DbNull,
            settlementEvidenceConfirmed: row.settlementEvidenceConfirmed,
            documents: (row.documents ?? []) as unknown as object,
            modifications: [childMod] as unknown as object,
            bestExecutionSnapshot: row.bestExecutionSnapshot as Prisma.InputJsonValue ?? Prisma.DbNull,
            isSplitParent: false,
            approvalRequired: false,
            status: row.status,
            createdAt: nowLabel(),
          },
        });
        createdChildren.push(child);
      }
      await this.audit.record(tx, session, 'ORDER_SPLIT', 'order', parent.id, `${parent.code} -> ${createdChildren.map((c) => c.code).join(', ')}`);
      return createdChildren;
    });

    return children.map((c) => projectOrderForSession(mapOrder(c), session));
  }

  async assignIssuanceIds(session: AuthenticatedSession, orderId: string, isin: string, valoren: string) {
    const row = await this.loadOrderWithAccess(session, orderId, ['issuer', 'desk', 'buyer']);
    const channel = this.assertIssuerExecutionAccess(session, mapOrder(row));
    if (row.status === 'settled') throw new BadRequestException('已交割订单的证券代码不能修改');
    const mod = this.buildModRecord(session, 'amend', `[${this.channelTag(channel)}] 配发/更新 ISIN 与 Valoren 证券代码`, [
      {field: 'isin', label: 'ISIN', oldValue: row.isin || '—', newValue: isin.trim() || '—'},
      {field: 'valoren', label: 'Valoren', oldValue: row.valoren || '—', newValue: valoren.trim() || '—'},
    ]);
    const updated = await this.auditedOrderUpdate(session, row, {
        isin: isin.trim() || null,
        valoren: valoren.trim() || null,
        settlementEvidenceConfirmed: false,
        modifications: this.appendMod(row.modifications, mod) as unknown as object,
    }, 'ORDER_ISSUANCE', `${row.code} 更新证券代码`);
    return projectOrderForSession(mapOrder(updated), session);
  }

  async settleOrderToLifecycle(session: AuthenticatedSession, orderId: string, isinInput?: string, valorenInput?: string) {
    try {
      return await this.executeSettlement(session, orderId, isinInput, valorenInput);
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      const row = await this.loadOrderWithAccess(session, orderId, ['desk', 'issuer', 'buyer']);
      this.assertIssuerExecutionAccess(session, mapOrder(row));
      if (row.status !== 'settled') throw error;
      return this.readSettledPosition(session, row);
    }
  }

  private async readSettledPosition(session: AuthenticatedSession, order: {id: string; unwindPositionId: string | null}) {
    const pos = await this.prisma.lifecyclePosition.findUnique({
      where: order.unwindPositionId ? {id: order.unwindPositionId} : {orderId: order.id}, include: {events: true},
    });
    if (!pos) throw new ConflictException('订单已交割但未找到对应持仓，请核对台账');
    return projectPositionForSession(mapPosition(pos), session);
  }

  private async executeSettlement(session: AuthenticatedSession, orderId: string, isinInput?: string, valorenInput?: string) {
    const row = await this.loadOrderWithAccess(session, orderId, ['desk', 'issuer', 'buyer']);
    const order = mapOrder(row);
    this.assertIssuerExecutionAccess(session, order);
    const demo = useDemoSettlement();
    if (!demo && ((isinInput?.trim() && isinInput.trim() !== order.isin) ||
        (valorenInput?.trim() && valorenInput.trim() !== order.valoren))) {
      throw new BadRequestException('不能在交割时覆盖已经确认的证券代码');
    }
    if (order.status === 'settled') return this.readSettledPosition(session, row);
    if (order.status !== 'confirmed' && order.status !== 'ts_confirmed') {
      throw new BadRequestException('仅已成交或已确认 Final TS 的订单可执行起息交割');
    }
    if (order.isSplitParent) {
      throw new BadRequestException('该母单已拆分为多笔子单，请分别对各子单执行起息');
    }
    const today = new Date().toISOString().slice(0, 10);
    if (!demo) assertSettlementReady(order, row.settlementEvidenceConfirmed, today);

    // 特殊分支：存续期提前平仓卖单（Unwind Order）结算 → 联动结清或减仓目标持仓
    if (order.direction === 'unwind' && !order.unwindPositionId) throw new BadRequestException('平仓订单缺少关联持仓');
    if (order.direction === 'unwind' && order.unwindPositionId) {
      const targetPos = await this.prisma.lifecyclePosition.findUnique({
        where: {id: order.unwindPositionId},
        include: {events: true},
      });
      if (!targetPos) throw new NotFoundException('平仓关联的存续持仓不存在');
      const remainingNotional = round2(targetPos.notional - order.notional);
      if (targetPos.status !== 'active' || remainingNotional < 0) throw new ConflictException('持仓已结束或可平仓本金不足');
      const isFullUnwind = remainingNotional <= 0.01;
      const cashProceeds = round2(order.notional * (order.clientPrice / 100));
      const settleMod = this.buildModRecord(session, 'settle', `平仓交割完成：回购价 ${order.clientPrice}%，结清资金 ${cashProceeds.toLocaleString()} ${order.currency}`, [
        {field: 'status', label: '订单状态', oldValue: order.status, newValue: 'settled'},
      ]);
      const updatedPos = await this.prisma.$transaction(async (tx) => {
        await this.updateOrder(tx, row, {
            status: 'settled',
            ...(demo ? {custodianStatus: 'confirmed', custodianConfirmedAt: row.custodianConfirmedAt || nowLabel()} : {}),
            modifications: this.appendMod(row.modifications, settleMod) as unknown as object,
        });
        const claimed = await tx.lifecyclePosition.updateMany({
          where: {id: targetPos.id, revision: targetPos.revision},
          data: {
            revision: {increment: 1},
            notional: isFullUnwind ? targetPos.notional : remainingNotional,
            status: isFullUnwind ? 'early_redeemed' : 'active',
            nextObservationDate: isFullUnwind ? '已结束' : targetPos.nextObservationDate,
          },
        });
        if (claimed.count !== 1) throw new ConflictException('关联持仓已变更，请刷新后重试');
        await tx.lifecycleEvent.create({
          data: {
                positionId: targetPos.id,
                id: `ev-unw-${randomUUID()}`,
                date: today,
                type: 'ko',
                observedPrice: order.clientPrice,
                summary: isFullUnwind
                  ? `提前平仓全额赎回（${order.code}）：回购价 ${order.clientPrice}%，回收资金 ${cashProceeds.toLocaleString()} ${order.currency}`
                  : `部分提前平仓（${order.code}）：减仓 ${order.notional.toLocaleString()} ${order.currency} @ ${order.clientPrice}%，剩余本金 ${remainingNotional.toLocaleString()}`,
                cashAmount: cashProceeds,
                verifiedByCalcAgent: true,
          },
        });
        const updatedPos = await tx.lifecyclePosition.findUniqueOrThrow({where: {id: targetPos.id}, include: {events: true}});
        await this.audit.record(tx, session, 'ORDER_UNWIND_SETTLE', 'order', orderId, `${order.code} -> pos=${targetPos.code} full=${isFullUnwind}`);
        return updatedPos;
      });
      return projectPositionForSession(mapPosition(updatedPos), session);
    }

    const isin = demo
      ? isinInput?.trim() || order.isin || `XS29${String(Math.floor(100000 + Math.random() * 899999))}`
      : order.isin!;
    const valoren = demo
      ? valorenInput?.trim() || order.valoren || String(Math.floor(13000000 + Math.random() * 999999))
      : order.valoren ?? null;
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
    const underlyingStr = order.terms.underlying || 'NVDA.US';
    const parsedUnderlyings = parseUnderlyings(underlyingStr);

    // 优先使用订单 Final TS 已锁定的期初定盘价，否则自动从 MarketService 拉取实时行情定盘
    const initialPrices: Record<string, number> = {};
    if (order.fixingPrices && Object.keys(order.fixingPrices).length > 0) {
      for (const [k, v] of Object.entries(order.fixingPrices)) {
        initialPrices[k] = demo ? round2(Number(v)) : v;
      }
    }
    const missingSymbols = parsedUnderlyings.filter((u) => !initialPrices[u.code]).map((u) => u.code);
    if (demo && missingSymbols.length > 0) {
      const quoteMap = await this.market.getQuotes(missingSymbols);
      for (const u of parsedUnderlyings) {
        if (!initialPrices[u.code]) {
          const q = quoteMap[u.code];
          initialPrices[u.code] = round2(q?.price ?? u.defaultSpotPrice ?? 100);
        }
      }
    }

    const primaryInitialPrice = initialPrices[parsedUnderlyings[0]?.code] ?? 100;
    const issueDate = order.issueDate || order.terms.issueDate || new Date().toISOString().slice(0, 10);
    const markets = extractPositionMarkets(underlyingStr);
    const {daily: isAqDq, frequency: freqMonths, periods: totalPeriods} = observationTerms(order);
    const firstRawDate = isAqDq ? addDaysIso(issueDate, 1) : addMonthsIso(issueDate, freqMonths);
    const firstObs = adjustToNextTradingDay(firstRawDate, markets);
    const officialFirstDate = order.officialSchedule?.[0]?.adjustedDate || firstObs.adjustedDate;
    const posTerms: Record<string, string> = {
      ...order.terms,
      issueDate,
      initialPrices: JSON.stringify(initialPrices),
      ...(order.officialSchedule?.length ? {officialSchedule: JSON.stringify(order.officialSchedule)} : {}),
    };
    const fixingDesc = Object.entries(initialPrices)
      .map(([sym, px]) => `${sym} @ ${px}`)
      .join(' / ');

    const settleMod = this.buildModRecord(
      session,
      'settle',
      `起息生效转入存续：ISIN=${isin}，定盘价 ${fixingDesc}`,
      [
        {field: 'status', label: '订单状态', oldValue: order.status, newValue: 'settled'},
        {field: 'isin', label: 'ISIN', oldValue: order.isin || '—', newValue: isin},
      ],
    );

    const pos = await this.prisma.$transaction(async (tx) => {
      await this.updateOrder(tx, row, {
          status: 'settled',
          isin,
          valoren,
          fixingPrices: initialPrices as unknown as object,
          issueDate,
          ...(demo ? {custodianStatus: 'confirmed', custodianConfirmedAt: row.custodianConfirmedAt || nowLabel()} : {}),
          modifications: this.appendMod(row.modifications, settleMod) as unknown as object,
      });
      const [{seq}] = await tx.$queryRaw<Array<{seq: number}>>`
        SELECT nextval(pg_get_serial_sequence('"LifecyclePosition"', 'seq'))::integer AS seq`;
      const pos = await tx.lifecyclePosition.create({
        data: {
          id: `pos-${randomUUID()}`,
          code: `POS-LC-${seq}`,
          seq,
          orderId: order.id,
          isin,
          valoren,
          productCode: order.productCode,
          productName: order.productName,
          underlying: underlyingStr,
          currency: order.currency,
          notional: order.notional,
          initialPrice: primaryInitialPrice,
          strikePct,
          koPct,
          koStepdownPct: Number(order.terms.koStepdown || 0),
          kiType: (order.terms.kiType as 'NONE' | 'AKI' | 'EKI') || 'AKI',
          kiPct,
          couponBarrierPct: Number(order.terms.couponBarrier || 85),
          couponType: order.terms.couponType === '2' ? 'Non-Memory' : 'Memory',
          couponRatePa: Number.isFinite(couponRatePa) ? couponRatePa : 12,
          leveragePct: Number(order.terms.leverage || 200),
          guaranteedPeriods: Number(order.terms.guaranteedPeriods || order.terms.nonCallPeriod || 0),
          totalPeriods,
          currentPeriod: 0,
          kiTriggered: false,
          missedPeriods: 0,
          accruedCouponAmount: 0,
          paidCouponAmount: 0,
          accumulatedShares: 0,
          status: 'active',
          buyerOrgId: order.buyerOrgId,
          buyerOrgName: order.buyerOrgName,
          createdByUserId: order.createdByUserId ?? null,
          endClientId: order.endClientId,
          endClientName: order.endClientName,
          custodianName: order.custodianName,
          calcAgentOrgId: order.issuerOrgId,
          calcAgentName: order.issuerName,
          nextObservationDate: officialFirstDate,
          terms: posTerms as object,
          events: {
            create: {
              id: `ev-fix-${randomUUID()}`,
              date: issueDate,
              type: 'initial_fixing',
              observedPrice: 100,
              summary: `起息期初定盘锁定：${fixingDesc}；首个观察日 ${officialFirstDate}${firstObs.shiftedReason && !order.officialSchedule?.length ? `（${firstObs.shiftedReason}）` : ''}`,
              cashAmount: 0,
              verifiedByCalcAgent: !demo,
            },
          },
        },
        include: {events: true},
      });
      await this.audit.record(tx, session, 'ORDER_SETTLE', 'order', orderId, `ISIN=${isin} -> ${pos.code}`);
      return pos;
    });

    return projectPositionForSession(mapPosition(pos), session);
  }
}
