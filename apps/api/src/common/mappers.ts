import type {
  BuyerOrgType,
  DailyQuoteItem,
  DelistReason,
  EndClient,
  EnumOption,
  IssuerQuote,
  JoinOrder,
  LifecycleEvent,
  LifecyclePosition,
  MarketplaceListing,
  Organization,
  OrgRoleType,
  ParamAtom,
  ParamGroup,
  ParamValueType,
  ProductCategory,
  ProductDef,
  QuoteConfig,
  RfqRequest,
  TradeOrder,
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
    roleType: row.roleType as OrgRoleType,
    buyerType: (row.buyerType ?? undefined) as BuyerOrgType | undefined,
    creditLimitUsd: row.creditLimitUsd ?? undefined,
    usedCreditUsd: row.usedCreditUsd ?? undefined,
    allowedProducts: (row.allowedProducts as string[] | null) ?? undefined,
    allowedIssuers: (row.allowedIssuers as string[] | null) ?? undefined,
    contactEmail: row.contactEmail,
    status: row.status as Organization['status'],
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
  return {
    id: row.id,
    code: row.code,
    buyerOrgId: row.buyerOrgId,
    buyerOrgName: row.buyerOrgName,
    advisorName: row.advisorName,
    endClientId: row.endClientId,
    endClientName: row.endClientName,
    discloseEndClient: row.discloseEndClient,
    productId: row.productId,
    productCode: row.productCode,
    productName: row.productName,
    solveKey: row.solveKey,
    solveTitle: row.solveTitle,
    solveSuffix: row.solveSuffix,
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
    rfqId: row.rfqId ?? undefined,
    listingId: row.listingId ?? undefined,
    buyerOrgId: row.buyerOrgId,
    buyerOrgName: row.buyerOrgName,
    endClientId: row.endClientId,
    endClientName: row.endClientName,
    custodianOrgId: row.custodianOrgId,
    custodianName: row.custodianName,
    issuerOrgId: row.issuerOrgId,
    issuerName: row.issuerName,
    productCode: row.productCode,
    productName: row.productName,
    currency: row.currency,
    notional: row.notional,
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
