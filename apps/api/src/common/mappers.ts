import {
  normalizeBuyerBusinessModules,
  type BestExecutionQuoteSnapshot,
  type BuyerOrgType,
  type ContractMode,
  type CustodianStatus,
  type DailyQuoteItem,
  type DelistReason,
  type EndClient,
  type EnumOption,
  type IssuerQuote,
  type JoinOrder,
  type LifecycleEvent,
  type LifecyclePosition,
  type MarketplaceListing,
  type OrderDirection,
  type OrderDocument,
  type OrderModificationRecord,
  type OrderPlacedByMode,
  type OrderScheduleOverride,
  type OrgContract,
  type Organization,
  type OrgRoleType,
  type ParamAtom,
  type ParamGroup,
  type ParamValueType,
  type ProductCategory,
  type ProductDef,
  type QuoteConfig,
  type RfqRequest,
  type SuitabilityStatus,
  type TradeOrder,
} from '@ec-desk/shared';
import type {PrismaService} from '../infra/prisma.service';

export function nowLabel(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function mapOrg(
  row: Awaited<ReturnType<PrismaService['organization']['findMany']>>[number],
): Organization {
  return {
    id: row.id,
    name: row.name,
    shortCode: row.shortCode ?? undefined,
    roleType: row.roleType as OrgRoleType,
    buyerType: (row.buyerType ?? undefined) as BuyerOrgType | undefined,
    dailyRfqLimit: row.dailyRfqLimit ?? undefined,
    orderApprovalEnabled: row.roleType === 'buyer' ? (row.orderApprovalEnabled ?? true) : undefined,
    approvalThresholdUsd: row.approvalThresholdUsd ?? undefined,
    buyerBusinessModules:
      row.roleType === 'buyer'
        ? normalizeBuyerBusinessModules(row.buyerBusinessModules)
        : undefined,
    creditLimitUsd: row.creditLimitUsd ?? undefined,
    usedCreditUsd: row.usedCreditUsd ?? undefined,
    creditRating: row.creditRating ?? undefined,
    quoteChannel: (row.quoteChannel ?? undefined) as Organization['quoteChannel'],
    supportedProducts: (row.supportedProducts as string[] | null) ?? undefined,
    swiftBic: row.swiftBic ?? undefined,
    clearingSystem: (row.clearingSystem ?? undefined) as Organization['clearingSystem'],
    settlementEmail: row.settlementEmail ?? undefined,
    jurisdiction: row.jurisdiction ?? undefined,
    supportedCurrencies: (row.supportedCurrencies as string[] | null) ?? undefined,
    allowedProducts: (row.allowedProducts as string[] | null) ?? undefined,
    allowedIssuers: (row.allowedIssuers as string[] | null) ?? undefined,
    contactEmail: row.contactEmail,
    status: row.status as Organization['status'],
  };
}

export function mapContract(
  row: Awaited<ReturnType<PrismaService['orgContract']['findMany']>>[number],
): OrgContract {
  const issuerIds = Array.isArray(row.issuerOrgIds) ? (row.issuerOrgIds as string[]) : [];
  const issuerOrgId = row.issuerOrgId || issuerIds[0] || '';
  return {
    id: row.id,
    code: row.code,
    orgId: row.orgId,
    orgName: row.orgName,
    name: row.name,
    mode: row.mode as ContractMode,
    issuerOrgId,
    issuerOrgIds: issuerOrgId ? [issuerOrgId] : issuerIds,
    productCodes: Array.isArray(row.productCodes) ? (row.productCodes as string[]) : [],
    custodianOrgIds: Array.isArray(row.custodianOrgIds) ? (row.custodianOrgIds as string[]) : [],
    defaultUfBps: row.defaultUfBps,
    allowQuote: row.allowQuote ?? true,
    allowOrder: row.allowOrder ?? true,
    channelAccount: row.channelAccount ?? undefined,
    lastLookEnabled: row.lastLookEnabled,
    effectiveDate: row.effectiveDate,
    status: row.status as OrgContract['status'],
    updatedBy: row.updatedBy ?? undefined,
    updatedAt: row.updatedAt,
  };
}

export function mapClient(
  row: Awaited<ReturnType<PrismaService['endClient']['findMany']>>[number],
): EndClient {
  return {
    id: row.id,
    buyerOrgId: row.buyerOrgId,
    name: row.name,
    clientType: row.clientType as EndClient['clientType'],
    riskLevel: row.riskLevel as EndClient['riskLevel'],
    isPI: row.isPI,
    custodianOrgId: row.custodianOrgId,
    custodianAccount: row.custodianAccount,
    advisorUserId: row.advisorUserId ?? undefined,
    advisorName: row.advisorName,
    ibOrgId: row.ibOrgId ?? undefined,
    ibRebateBps: row.ibRebateBps ?? undefined,
  };
}

export function mapParam(
  row: Awaited<ReturnType<PrismaService['paramAtom']['findMany']>>[number],
): ParamAtom {
  return {
    id: row.id,
    key: row.key,
    backendKey: row.backendKey,
    title: row.title,
    group: row.group as ParamGroup,
    valueType: row.valueType as ParamValueType,
    options: row.options as unknown as EnumOption[],
    suffix: row.suffix,
    pattern: row.pattern as ParamAtom['pattern'],
    defaultValue: row.defaultValue,
    custom: row.custom,
  };
}

export function mapProduct(
  row: Awaited<ReturnType<PrismaService['productDef']['findMany']>>[number],
): ProductDef {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category as ProductCategory,
    paramIds: row.paramIds as unknown as string[],
    quote: row.quote as unknown as QuoteConfig,
    custom: row.custom,
  };
}

export function mapRfq(
  row: Awaited<ReturnType<PrismaService['rfqRequest']['findMany']>>[number] & {
    issuerQuotes: Awaited<ReturnType<PrismaService['issuerQuote']['findMany']>>;
  },
): RfqRequest {
  const contractIds = Array.isArray(row.contractIds)
    ? (row.contractIds as string[])
    : row.contractId
      ? [row.contractId]
      : undefined;
  return {
    id: row.id,
    code: row.code,
    buyerOrgId: row.buyerOrgId,
    buyerOrgName: row.buyerOrgName,
    advisorName: row.advisorName,
    createdByUserId: row.createdByUserId ?? undefined,
    endClientId: row.endClientId,
    endClientName: row.endClientName,
    discloseEndClient: row.discloseEndClient,
    productId: row.productId,
    productCode: row.productCode,
    productName: row.productName,
    solveKey: row.solveKey,
    solveTitle: row.solveTitle,
    solveSuffix: row.solveSuffix,
    contractIds,
    contractId: row.contractId ?? undefined,
    contractName: row.contractName ?? undefined,
    contractMode: (row.contractMode ?? undefined) as ContractMode | undefined,
    notional: row.notional,
    currency: row.currency,
    terms: row.terms as Record<string, string>,
    status: row.status as RfqRequest['status'],
    claimedByDesk: row.claimedByDesk ?? undefined,
    releasedQuoteId: row.releasedQuoteId ?? undefined,
    createdAt: row.createdAt,
    issuerQuotes: row.issuerQuotes.map(
      (iq): IssuerQuote => ({
        id: iq.id,
        issuerOrgId: iq.issuerOrgId,
        issuerName: iq.issuerName,
        contractId: iq.contractId ?? undefined,
        contractName: iq.contractName ?? undefined,
        contractMode: (iq.contractMode ?? undefined) as ContractMode | undefined,
        contractUfBps: iq.contractUfBps ?? undefined,
        status: iq.status as IssuerQuote['status'],
        nakedValue: iq.nakedValue ?? undefined,
        uf: iq.uf ?? undefined,
        grossMargin: iq.grossMargin ?? undefined,
        clientPrice: iq.clientPrice ?? undefined,
        rejectReason: iq.rejectReason ?? undefined,
        validUntil: iq.validUntil ?? undefined,
        updatedAt: iq.updatedAt,
      }),
    ),
  };
}

export function mapDaily(
  row: Awaited<ReturnType<PrismaService['dailyQuote']['findMany']>>[number],
): DailyQuoteItem {
  return {
    id: row.id,
    productCode: row.productCode,
    productName: row.productName,
    underlying: row.underlying,
    currency: row.currency,
    tenor: row.tenor,
    solveKey: row.solveKey,
    solveTitle: row.solveTitle,
    terms: row.terms as Record<string, string>,
    issuerOrgId: row.issuerOrgId,
    issuerName: row.issuerName,
    nakedValue: row.nakedValue,
    uf: row.uf,
    clientPrice: row.clientPrice,
    published: row.published,
    validDate: row.validDate,
  };
}

export function mapListing(
  row: Awaited<ReturnType<PrismaService['marketplaceListing']['findMany']>>[number] & {
    joins: Awaited<ReturnType<PrismaService['joinOrder']['findMany']>>;
  },
): MarketplaceListing {
  return {
    id: row.id,
    code: row.code,
    sourceType: row.sourceType as MarketplaceListing['sourceType'],
    sourceId: row.sourceId,
    initiatorName: row.initiatorName,
    productCode: row.productCode,
    productName: row.productName,
    underlying: row.underlying,
    currency: row.currency,
    issuerOrgId: row.issuerOrgId,
    issuerName: row.issuerName,
    clientNotePrice: row.clientNotePrice,
    denomination: row.denomination,
    minSize: row.minSize,
    maxSize: row.maxSize,
    deadline: row.deadline,
    terms: row.terms as Record<string, string>,
    status: row.status as MarketplaceListing['status'],
    delistReason: (row.delistReason ?? undefined) as DelistReason | undefined,
    delistNote: row.delistNote ?? undefined,
    createdAt: row.createdAt,
    joins: row.joins.map(
      (j): JoinOrder => ({
        id: j.id,
        listingId: j.listingId,
        buyerOrgId: j.buyerOrgId,
        buyerOrgName: j.buyerOrgName,
        endClientId: j.endClientId ?? undefined,
        endClientName: j.endClientName ?? undefined,
        amount: j.amount,
        units: j.units,
        lockedNotePrice: j.lockedNotePrice,
        status: j.status as JoinOrder['status'],
        rejectReasonType: (j.rejectReasonType ?? undefined) as JoinOrder['rejectReasonType'],
        rejectNote: j.rejectNote ?? undefined,
        orderId: j.orderId ?? undefined,
        createdAt: j.createdAt,
      }),
    ),
  };
}

export function mapOrder(
  row: Awaited<ReturnType<PrismaService['tradeOrder']['findMany']>>[number],
): TradeOrder {
  return {
    id: row.id,
    code: row.code,
    source: row.source as TradeOrder['source'],
    direction: (row.direction || 'buy') as OrderDirection,
    placedByMode: (row.placedByMode || 'agency') as OrderPlacedByMode,
    rfqId: row.rfqId ?? undefined,
    listingId: row.listingId ?? undefined,
    parentOrderId: row.parentOrderId ?? undefined,
    unwindPositionId: row.unwindPositionId ?? undefined,
    buyerOrgId: row.buyerOrgId,
    buyerOrgName: row.buyerOrgName,
    createdByUserId: row.createdByUserId ?? undefined,
    endClientId: row.endClientId,
    endClientName: row.endClientName,
    contractId: row.contractId ?? undefined,
    contractName: row.contractName ?? undefined,
    contractMode: (row.contractMode ?? undefined) as ContractMode | undefined,
    custodianOrgId: row.custodianOrgId,
    custodianName: row.custodianName,
    custodianStatus: (row.custodianStatus || 'not_sent') as CustodianStatus,
    custodianSentAt: row.custodianSentAt ?? undefined,
    custodianConfirmedAt: row.custodianConfirmedAt ?? undefined,
    suitabilityStatus: (row.suitabilityStatus || 'passed') as SuitabilityStatus,
    suitabilityNote: row.suitabilityNote ?? undefined,
    issuerOrgId: row.issuerOrgId,
    issuerName: row.issuerName,
    productCode: row.productCode,
    productName: row.productName,
    currency: row.currency,
    notional: row.notional,
    orderType: (row.orderType ?? undefined) as TradeOrder['orderType'],
    limitUnderlying: row.limitUnderlying ?? undefined,
    limitPrice: row.limitPrice ?? undefined,
    limitCurrency: row.limitCurrency ?? undefined,
    settlementType: (row.settlementType ?? undefined) as TradeOrder['settlementType'],
    quantityMode: (row.quantityMode ?? undefined) as TradeOrder['quantityMode'],
    sharesPerDay: row.sharesPerDay ?? undefined,
    totalShares: row.totalShares ?? undefined,
    indicativeNotional: row.indicativeNotional ?? undefined,
    maxNotional: row.maxNotional ?? undefined,
    denomination: row.denomination ?? undefined,
    solveKey: row.solveKey,
    clientPrice: row.clientPrice,
    previousClientPrice: row.previousClientPrice ?? undefined,
    nakedPrice: row.nakedPrice,
    uf: row.uf,
    grossMargin: row.grossMargin,
    ibOrgId: row.ibOrgId ?? undefined,
    ibRebateBps: row.ibRebateBps,
    terms: row.terms as Record<string, string>,
    isin: row.isin ?? undefined,
    valoren: row.valoren ?? undefined,
    fixingPrices: (row.fixingPrices as Record<string, number> | null) ?? undefined,
    tradeDate: row.tradeDate ?? undefined,
    issueDate: row.issueDate ?? undefined,
    finalValuationDate: row.finalValuationDate ?? undefined,
    maturityDate: row.maturityDate ?? undefined,
    officialSchedule: Array.isArray(row.officialSchedule)
      ? (row.officialSchedule as unknown as OrderScheduleOverride[])
      : undefined,
    documents: Array.isArray(row.documents) ? (row.documents as unknown as OrderDocument[]) : [],
    modifications: Array.isArray(row.modifications)
      ? (row.modifications as unknown as OrderModificationRecord[])
      : [],
    bestExecutionSnapshot: Array.isArray(row.bestExecutionSnapshot)
      ? (row.bestExecutionSnapshot as unknown as BestExecutionQuoteSnapshot[])
      : undefined,
    isSplitParent: Boolean(row.isSplitParent),
    approvalRequired: row.approvalRequired,
    riskBlockedReason: row.riskBlockedReason ?? undefined,
    status: row.status as TradeOrder['status'],
    createdAt: row.createdAt,
  };
}

export function mapPosition(
  row: Awaited<ReturnType<PrismaService['lifecyclePosition']['findMany']>>[number] & {
    events: Awaited<ReturnType<PrismaService['lifecycleEvent']['findMany']>>;
  },
): LifecyclePosition {
  return {
    id: row.id,
    code: row.code,
    orderId: row.orderId,
    isin: row.isin,
    valoren: row.valoren ?? undefined,
    productCode: row.productCode,
    productName: row.productName,
    underlying: row.underlying,
    currency: row.currency,
    notional: row.notional,
    initialPrice: row.initialPrice,
    strikePct: row.strikePct,
    koPct: row.koPct ?? undefined,
    koStepdownPct: row.koStepdownPct ?? undefined,
    kiType: row.kiType as LifecyclePosition['kiType'],
    kiPct: row.kiPct ?? undefined,
    couponBarrierPct: row.couponBarrierPct ?? undefined,
    couponType: (row.couponType ?? undefined) as LifecyclePosition['couponType'],
    couponRatePa: row.couponRatePa ?? undefined,
    leveragePct: row.leveragePct ?? undefined,
    guaranteedPeriods: row.guaranteedPeriods,
    totalPeriods: row.totalPeriods,
    currentPeriod: row.currentPeriod,
    kiTriggered: row.kiTriggered,
    missedPeriods: row.missedPeriods,
    accruedCouponAmount: row.accruedCouponAmount,
    paidCouponAmount: row.paidCouponAmount,
    accumulatedShares: row.accumulatedShares,
    status: row.status as LifecyclePosition['status'],
    buyerOrgId: row.buyerOrgId,
    buyerOrgName: row.buyerOrgName,
    createdByUserId: row.createdByUserId ?? undefined,
    endClientId: row.endClientId,
    endClientName: row.endClientName,
    custodianName: row.custodianName,
    calcAgentOrgId: row.calcAgentOrgId,
    calcAgentName: row.calcAgentName,
    nextObservationDate: row.nextObservationDate,
    terms: row.terms as Record<string, string>,
    events: row.events.map(
      (ev): LifecycleEvent => ({
        id: ev.id,
        date: ev.date,
        type: ev.type as LifecycleEvent['type'],
        observedPrice: ev.observedPrice,
        summary: ev.summary,
        cashAmount: ev.cashAmount,
        sharesCount: ev.sharesCount ?? undefined,
        verifiedByCalcAgent: ev.verifiedByCalcAgent,
      }),
    ),
  };
}
