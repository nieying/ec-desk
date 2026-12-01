import type {
  ActiveSession,
  DelistReason,
  IssuerQuote,
  JoinOrder,
  LifecycleEvent,
  LifecyclePosition,
  MarketplaceListing,
  OrderStatus,
  RfqRequest,
  TradeOrder,
} from './types';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * 跨参数原子联动规则（对应 docs/knowledge/02-product-parameters.html）
 */
export function evaluateParamState(
  key: string,
  terms: Record<string, string>,
  isSolved: boolean,
): {visible: boolean; required: boolean; hint?: string} {
  if (key === 'ki') {
    const kiType = terms.kiType || 'NONE';
    if (kiType === 'NONE') {
      return {visible: false, required: false, hint: '障碍类型为 NONE 时无需敲入价'};
    }
    return {visible: true, required: !isSolved, hint: `障碍类型为 ${kiType} 时必填`};
  }
  if (key === 'leverage') {
    const nl = terms.normalLeveraged || 'Leveraged';
    if (nl === 'Normal') {
      return {visible: false, required: false, hint: 'Normal 模式固定 1 倍'};
    }
    return {visible: true, required: !isSolved, hint: 'Leveraged 时必填杠杆倍数'};
  }
  if (key === 'upperBarrier') {
    const dir = terms.direction || '';
    if (dir === 'Bearish') {
      return {visible: false, required: false, hint: '看跌方向使用下障碍'};
    }
    return {visible: true, required: !isSolved};
  }
  if (key === 'lowerBarrier') {
    const dir = terms.direction || '';
    if (dir === 'Bullish') {
      return {visible: false, required: false, hint: '看涨方向使用上障碍'};
    }
    return {visible: true, required: !isSolved};
  }
  if (key === 'floorCoupon') {
    if (terms.minimumReturn === 'No') {
      return {visible: false, required: false, hint: '无最低收益时无需保底票息'};
    }
    return {visible: true, required: !isSolved};
  }
  if (key === 'fixedRatePA') {
    if (terms.condition === 'Floating Rate') {
      return {visible: false, required: false, hint: '浮动利率时不填固定利率'};
    }
    return {visible: true, required: !isSolved};
  }
  if (key === 'spreadPA') {
    if (terms.condition === 'Fixed Rate') {
      return {visible: false, required: false, hint: '固定利率时不填点差'};
    }
    return {visible: true, required: !isSolved};
  }
  return {visible: true, required: !isSolved};
}

/**
 * 内部价 + UF -> 对客价（不同求解项方向不同）
 * - notePrice / issuePrice / bidPrice / offerPrice：客户买入价/权利金 = 裸价 + UF（对客更高，对发行商裸价更低）
 * - couponPA / conditionalCouponPA / bonus / cashRebate / capCoupon / floorCoupon：客户年化收益 = 裸收益 - 年化摊销 UF
 * - strike：客户执行价 = 裸执行价 + UF 调整
 * - uf：直接转为对客 bp（userUf）
 */
export function computeClientPrice(
  solveKey: string,
  nakedValue: number,
  ufPercent: number,
  tenorMonths = 6,
): number {
  const safeTenor = Math.max(1, tenorMonths);
  if (['notePrice', 'issuePrice', 'bidPrice', 'offerPrice', 'userPremium'].includes(solveKey)) {
    return round2(nakedValue + ufPercent);
  }
  if (['couponPA', 'conditionalCouponPA', 'bonus', 'cashRebate', 'capCoupon', 'floorCoupon'].includes(solveKey)) {
    const annualizedUf = ['bonus', 'cashRebate'].includes(solveKey)
      ? ufPercent
      : ufPercent * (12 / safeTenor);
    return round2(Math.max(0, nakedValue - annualizedUf));
  }
  if (solveKey === 'strike') {
    return round2(nakedValue + ufPercent);
  }
  if (solveKey === 'uf') {
    // 裸值视为成本 bp 或 %，叠加分销 UF
    return round2(nakedValue + ufPercent);
  }
  return round2(nakedValue);
}

/**
 * 对客毛利 = 客户价与裸价之间的分销点差（单位 %）
 */
export function computeGrossMargin(
  solveKey: string,
  nakedValue: number,
  clientPrice: number,
  ufPercent: number,
): number {
  if (['notePrice', 'issuePrice', 'bidPrice', 'offerPrice', 'strike'].includes(solveKey)) {
    return round2(Math.abs(clientPrice - nakedValue));
  }
  return round2(ufPercent);
}

/**
 * 买方是否可以对已释放的 RFQ 下单
 * 规则：必须存在已释放且未过期报价；AQ/DQ 若 koSettlementCycle === 'No' 不出现下单按钮
 */
export function canBuyerOrderRfq(rfq: RfqRequest): {allowed: boolean; reason?: string} {
  if (rfq.status !== 'released' || !rfq.releasedQuoteId) {
    return {allowed: false, reason: '当前询价尚无已释放的对客报价'};
  }
  const released = rfq.issuerQuotes.find((q) => q.id === rfq.releasedQuoteId);
  if (!released || released.status !== 'released' || released.clientPrice == null) {
    return {allowed: false, reason: '已释放报价无效或已过期'};
  }
  if ((rfq.productCode === 'AQ' || rfq.productCode === 'DQ') && rfq.terms.koSettlementCycle === 'No') {
    return {allowed: false, reason: '敲出结算周期为 No 时不允许直接下单'};
  }
  return {allowed: true};
}

/**
 * 三边视图数据裁剪（核心权限与价格硬隔离）
 */
export function projectRfqForSession(rfq: RfqRequest, session: ActiveSession): RfqRequest | null {
  if (session.side === 'buyer') {
    if (rfq.buyerOrgId !== session.buyerOrgId) return null;
    const releasedOnly: IssuerQuote[] = rfq.issuerQuotes
      .filter((q) => q.id === rfq.releasedQuoteId && q.status === 'released')
      .map((q) => ({
        id: q.id,
        issuerOrgId: q.issuerOrgId,
        issuerName: q.issuerName,
        status: q.status,
        clientPrice: q.clientPrice,
        validUntil: q.validUntil,
        updatedAt: q.updatedAt,
      }));
    return {
      ...rfq,
      claimedByDesk: undefined,
      issuerQuotes: releasedOnly,
    };
  }

  if (session.side === 'issuer') {
    const mine = rfq.issuerQuotes.filter((q) => q.issuerOrgId === session.issuerOrgId);
    if (!mine.length) return null;
    return {
      ...rfq,
      // 未勾选披露时隐藏终端客户
      endClientName: rfq.discloseEndClient ? rfq.endClientName : '（未披露终端客户）',
      endClientId: rfq.discloseEndClient ? rfq.endClientId : '',
      issuerQuotes: mine.map((q) => ({
        ...q,
        // 发行商看不到分销台加的 UF、毛利与对客价
        uf: undefined,
        grossMargin: undefined,
        clientPrice: undefined,
      })),
    };
  }

  // 分销台看全量（含内部价、各家回复、未释放报价）
  return rfq;
}

export function projectOrderForSession(order: TradeOrder, session: ActiveSession): TradeOrder | null {
  if (session.side === 'buyer') {
    if (order.buyerOrgId !== session.buyerOrgId) return null;
    return {
      ...order,
      nakedPrice: 0,
      uf: 0,
      grossMargin: 0,
      ibRebateBps: 0,
    };
  }
  if (session.side === 'issuer') {
    if (order.issuerOrgId !== session.issuerOrgId) return null;
    return {
      ...order,
      uf: 0,
      grossMargin: 0,
      ibRebateBps: 0,
    };
  }
  return order;
}

export function projectPositionForSession(pos: LifecyclePosition, session: ActiveSession): LifecyclePosition | null {
  if (session.side === 'buyer') {
    return pos.buyerOrgId === session.buyerOrgId ? pos : null;
  }
  if (session.side === 'issuer') {
    // 只有担任计算代理人才能看对应存续，且隐藏上游买方和终端客户名称
    if (pos.calcAgentOrgId !== session.issuerOrgId) return null;
    return {
      ...pos,
      buyerOrgName: '（保密）',
      endClientName: '（保密）',
    };
  }
  return pos;
}

// ======================== Marketplace 状态机 ========================

export function calcListingProgress(listing: MarketplaceListing): {
  pendingAmount: number;
  acceptedAmount: number;
  raisedAmount: number;
  remainingMax: number;
  reachedMin: boolean;
  pendingCount: number;
} {
  let pendingAmount = 0;
  let acceptedAmount = 0;
  let pendingCount = 0;
  for (const j of listing.joins) {
    if (j.status === 'pending') {
      pendingAmount += j.amount;
      pendingCount += 1;
    } else if (j.status === 'accepted') {
      acceptedAmount += j.amount;
    }
  }
  const raisedAmount = pendingAmount + acceptedAmount;
  const remainingMax = Math.max(0, listing.maxSize - raisedAmount);
  return {
    pendingAmount,
    acceptedAmount,
    raisedAmount,
    remainingMax,
    reachedMin: raisedAmount >= listing.minSize,
    pendingCount,
  };
}

export function createMarketplaceListing(params: {
  id: string;
  code: string;
  sourceType: 'rfq' | 'order';
  sourceId: string;
  initiatorName: string;
  productCode: string;
  productName: string;
  underlying: string;
  currency: string;
  issuerOrgId: string;
  issuerName: string;
  clientNotePrice: number;
  denomination: number;
  minSize: number;
  maxSize: number;
  deadline: string;
  terms: Record<string, string>;
  existingListings: MarketplaceListing[];
  createdAt: string;
}): MarketplaceListing {
  if (params.sourceType === 'rfq') {
    const duplicate = params.existingListings.some(
      (item) => item.sourceType === 'rfq' && item.sourceId === params.sourceId && item.status !== 'delisted',
    );
    if (duplicate) {
      throw new Error('同一条询价在还有进行中的跟单时，不能再挂第二份');
    }
  }
  if (params.denomination <= 0) throw new Error('面额必须大于 0');
  if (params.minSize <= 0 || params.maxSize < params.minSize) {
    throw new Error('最大募集额必须大于等于最小发行额');
  }
  return {
    id: params.id,
    code: params.code,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    initiatorName: params.initiatorName,
    productCode: params.productCode,
    productName: params.productName,
    underlying: params.underlying,
    currency: params.currency,
    issuerOrgId: params.issuerOrgId,
    issuerName: params.issuerName,
    clientNotePrice: round2(params.clientNotePrice),
    denomination: params.denomination,
    minSize: params.minSize,
    maxSize: params.maxSize,
    deadline: params.deadline,
    terms: {...params.terms},
    status: 'active',
    joins: [],
    createdAt: params.createdAt,
  };
}

export function placeJoinOrderOnListing(
  listing: MarketplaceListing,
  input: {
    id: string;
    buyerOrgId: string;
    buyerOrgName: string;
    endClientId?: string;
    endClientName?: string;
    amount: number;
    createdAt: string;
  },
): {listing: MarketplaceListing; join: JoinOrder} {
  if (listing.status === 'delisted') {
    throw new Error('跟单已下架，不能再拼单');
  }
  if (input.amount <= 0 || input.amount % listing.denomination !== 0) {
    throw new Error(`金额必须是面额（${listing.denomination.toLocaleString()}）的整数倍`);
  }
  const progress = calcListingProgress(listing);
  if (input.amount > progress.remainingMax) {
    throw new Error(`单笔金额不能超过剩余最大募集额（${progress.remainingMax.toLocaleString()}）`);
  }
  const join: JoinOrder = {
    id: input.id,
    listingId: listing.id,
    buyerOrgId: input.buyerOrgId,
    buyerOrgName: input.buyerOrgName,
    endClientId: input.endClientId,
    endClientName: input.endClientName,
    amount: input.amount,
    units: input.amount / listing.denomination,
    lockedNotePrice: listing.clientNotePrice,
    status: 'pending',
    createdAt: input.createdAt,
  };
  const nextListing: MarketplaceListing = {
    ...listing,
    joins: [...listing.joins, join],
  };
  const after = calcListingProgress(nextListing);
  if (nextListing.status === 'active' && after.reachedMin) {
    nextListing.status = 'pending_confirm';
  }
  return {listing: nextListing, join};
}

export function reviewJoinOrderOnListing(
  listing: MarketplaceListing,
  joinId: string,
  decision: 'accept' | 'reject',
  rejectDetail?: {reasonType: 'price_changed' | 'other'; note?: string},
): {listing: MarketplaceListing; acceptedJoin?: JoinOrder} {
  if (listing.status === 'delisted') {
    throw new Error('已下架跟单不可审核拼单');
  }
  const target = listing.joins.find((j) => j.id === joinId);
  if (!target) throw new Error('未找到对应拼单');
  if (target.status !== 'pending') {
    throw new Error('已处理过的拼单不可重复改审');
  }

  let acceptedJoin: JoinOrder | undefined;
  const nextJoins = listing.joins.map((j) => {
    if (j.id !== joinId) return j;
    if (decision === 'accept') {
      acceptedJoin = {...j, status: 'accepted'};
      return acceptedJoin;
    }
    return {
      ...j,
      status: 'rejected' as const,
      rejectReasonType: rejectDetail?.reasonType ?? 'other',
      rejectNote: rejectDetail?.note ?? '',
    };
  });

  const nextListing: MarketplaceListing = {...listing, joins: nextJoins};
  if (nextListing.status !== 'confirmed') {
    const progress = calcListingProgress(nextListing);
    nextListing.status = progress.reachedMin ? 'pending_confirm' : 'active';
  }
  return {listing: nextListing, acceptedJoin};
}

export function confirmMarketplaceListing(listing: MarketplaceListing): MarketplaceListing {
  if (listing.status === 'delisted') throw new Error('已下架跟单无法成单');
  const progress = calcListingProgress(listing);
  if (progress.pendingCount > 0) {
    throw new Error('还有待处理的拼单，需先全部接受或拒绝后才可确认成单');
  }
  if (progress.acceptedAmount < listing.minSize) {
    throw new Error('已接受总额未达到最小发行额，不能确认成单');
  }
  return {...listing, status: 'confirmed'};
}

export function updateListingDenomination(listing: MarketplaceListing, newDenomination: number): MarketplaceListing {
  if (listing.status === 'confirmed' || listing.status === 'delisted') {
    throw new Error('成单之后或已下架的跟单不能再改面额');
  }
  if (newDenomination <= 0) throw new Error('面额必须大于 0');

  const activeJoins = listing.joins.filter((j) => j.status === 'pending' || j.status === 'accepted');
  if (activeJoins.length > 0) {
    if (newDenomination > listing.denomination) {
      throw new Error('已有有效拼单时，面额只能改小不能改大');
    }
    const indivisible = activeJoins.find((j) => j.amount % newDenomination !== 0);
    if (indivisible) {
      throw new Error(`拼单 ${indivisible.buyerOrgName}（${indivisible.amount}）不能被新面额整除，请先拒绝该笔再改面额`);
    }
  }

  return {
    ...listing,
    denomination: newDenomination,
    joins: listing.joins.map((j) =>
      j.status === 'pending' || j.status === 'accepted'
        ? {...j, units: j.amount / newDenomination}
        : j,
    ),
  };
}

export function delistMarketplaceListing(
  listing: MarketplaceListing,
  reason: DelistReason,
  note = '',
): MarketplaceListing {
  // 已成单之后，截止或价格召回不再改成已下架，停留在已成单
  if (listing.status === 'confirmed' && (reason === 'expired' || reason === 'price_recalled')) {
    return listing;
  }
  return {
    ...listing,
    status: 'delisted',
    delistReason: reason,
    delistNote: note,
    joins: listing.joins.map((j) =>
      j.status === 'pending'
        ? {
            ...j,
            status: reason === 'expired' ? 'expired' : 'closed',
          }
        : j,
    ),
  };
}

export function isDelistNoteVisibleToBuyer(reason?: DelistReason): boolean {
  return reason === 'other';
}

// ======================== 订单审批与 Last Look ========================

export function applyOrderApproval(order: TradeOrder, approved: boolean): TradeOrder {
  if (order.status !== 'pending_approval') {
    throw new Error('当前订单不在待审批状态');
  }
  return {
    ...order,
    status: approved ? 'pending_last_look' : 'rejected_internal',
  };
}

export function applyIssuerLastLook(
  order: TradeOrder,
  action: 'confirm' | 'reprice' | 'decline',
  newClientPrice?: number,
): TradeOrder {
  if (order.status !== 'pending_last_look') {
    throw new Error('当前订单不在发行商终确认队列');
  }
  if (action === 'confirm') {
    return {...order, status: 'confirmed'};
  }
  if (action === 'decline') {
    return {...order, status: 'declined_issuer'};
  }
  if (newClientPrice == null || Number.isNaN(newClientPrice)) {
    throw new Error('重报时必须提供新的对客价');
  }
  return {
    ...order,
    previousClientPrice: order.clientPrice,
    clientPrice: round2(newClientPrice),
    status: 'repriced',
  };
}

export function respondToReprice(order: TradeOrder, accept: boolean): TradeOrder {
  if (order.status !== 'repriced') {
    throw new Error('当前订单无需响应重报');
  }
  return {
    ...order,
    status: accept ? 'confirmed' : 'declined_issuer',
  };
}

export function calcOrderRevenue(order: TradeOrder): {
  ufAmount: number;
  grossMarginAmount: number;
  ibRebateAmount: number;
  netDeskRevenue: number;
} {
  const validStatuses: OrderStatus[] = ['confirmed', 'settled'];
  if (!validStatuses.includes(order.status)) {
    return {ufAmount: 0, grossMarginAmount: 0, ibRebateAmount: 0, netDeskRevenue: 0};
  }
  const ufAmount = round2(order.notional * (order.uf / 100));
  const grossMarginAmount = round2(order.notional * (order.grossMargin / 100));
  const ibRebateAmount = round2(order.notional * (order.ibRebateBps / 10000));
  return {
    ufAmount,
    grossMarginAmount,
    ibRebateAmount,
    netDeskRevenue: round2(ufAmount - ibRebateAmount),
  };
}

// ======================== 存续观察推演引擎 ========================

export function simulateNextObservation(
  pos: LifecyclePosition,
  observedPricePct: number,
  date: string,
): LifecyclePosition {
  if (pos.status !== 'active') {
    throw new Error('该持仓已结束存续，不可继续记录观察事件');
  }

  const nextPeriod = pos.currentPeriod + 1;
  const isFinal = nextPeriod >= pos.totalPeriods;
  const stepdown = pos.koStepdownPct ?? 0;
  const effectiveKoPct = pos.koPct != null ? round2(pos.koPct - Math.max(0, nextPeriod - 1) * stepdown) : undefined;
  const inGuaranteed = nextPeriod <= pos.guaranteedPeriods;
  const events = [...pos.events];
  const makeEvent = (
    type: LifecycleEvent['type'],
    summary: string,
    cashAmount: number,
    sharesCount?: number,
  ): LifecycleEvent => ({
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date,
    type,
    observedPrice: observedPricePct,
    summary,
    cashAmount: round2(cashAmount),
    sharesCount,
    verifiedByCalcAgent: true,
  });

  // AQ / DQ 每日累股引擎
  if (pos.productCode === 'AQ' || pos.productCode === 'DQ') {
    const isAq = pos.productCode === 'AQ';
    const koHit =
      pos.koPct != null &&
      (isAq ? observedPricePct >= pos.koPct : observedPricePct <= pos.koPct);
    if (koHit) {
      events.push(
        makeEvent(
          'ko',
          `${pos.productCode} 触及敲出线（${observedPricePct}%），停止继续累股，已累 ${pos.accumulatedShares} 股按本期交割`,
          0,
          pos.accumulatedShares,
        ),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        status: 'knocked_out',
        events,
      };
    }
    const baseShares = Number(pos.terms.sharesPerDay || 1000);
    const lev = (pos.leveragePct ?? 200) / 100;
    const unfavorable = isAq ? observedPricePct < pos.strikePct : observedPricePct > pos.strikePct;
    const todayShares = unfavorable ? Math.round(baseShares * lev) : baseShares;
    const newTotal = pos.accumulatedShares + todayShares;
    events.push(
      makeEvent(
        'aq_accrual',
        `第 ${nextPeriod} 日观察 ${observedPricePct}%（${unfavorable ? `不利日按 ${lev}x` : '正常 1x'}），累计 +${todayShares} 股`,
        0,
        todayShares,
      ),
    );
    return {
      ...pos,
      currentPeriod: nextPeriod,
      accumulatedShares: newTotal,
      status: isFinal ? 'matured_par' : 'active',
      events,
    };
  }

  // 敲入判定（AKI 存续中跌破；EKI 到期日看）
  let kiTriggered = pos.kiTriggered;
  if (pos.kiType === 'AKI' && pos.kiPct != null && observedPricePct < pos.kiPct && !kiTriggered) {
    kiTriggered = true;
    events.push(makeEvent('ki', `AKI 跌破敲入线 ${pos.kiPct}%（观察值 ${observedPricePct}%），敲入标记改为是`, 0));
  } else if (pos.kiType === 'EKI' && isFinal && pos.kiPct != null && observedPricePct < pos.kiPct) {
    kiTriggered = true;
    events.push(makeEvent('ki', `EKI 到期跌破敲入线 ${pos.kiPct}%（到期值 ${observedPricePct}%），触发敲入`, 0));
  }

  const periodCoupon = pos.couponRatePa != null ? round2(pos.notional * (pos.couponRatePa / 100 / 12)) : 0;

  // Step-down SCN 雪球：票息先滚存，敲入后停止滚存；敲出时本金+已滚存；到期敲入按杠杆算亏损
  if (pos.productCode === 'STEP_SCN') {
    let accrued = pos.accruedCouponAmount;
    if (!kiTriggered) {
      accrued = round2(accrued + periodCoupon);
    }
    if (!inGuaranteed && effectiveKoPct != null && observedPricePct >= effectiveKoPct) {
      const totalBack = round2(pos.notional + accrued);
      events.push(
        makeEvent(
          'ko',
          `第 ${nextPeriod} 期敲出（${observedPricePct}% >= ${effectiveKoPct}%），兑付本金与累计滚存 ${accrued.toLocaleString()}`,
          totalBack,
        ),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        kiTriggered,
        accruedCouponAmount: accrued,
        paidCouponAmount: round2(pos.paidCouponAmount + accrued),
        status: 'knocked_out',
        events,
      };
    }
    if (isFinal) {
      if (kiTriggered && observedPricePct < pos.strikePct) {
        const dropPct = (pos.strikePct - observedPricePct) / pos.strikePct;
        const lev = (pos.leveragePct ?? 100) / 100;
        const loss = Math.min(pos.notional, pos.notional * dropPct * lev);
        const back = round2(pos.notional - loss);
        events.push(
          makeEvent(
            'mature_shares',
            `到期已敲入且低于执行价 ${pos.strikePct}%（杠杆 ${lev * 100}%），滚存不付，净返还 ${back.toLocaleString()}`,
            back,
          ),
        );
        return {
          ...pos,
          currentPeriod: nextPeriod,
          kiTriggered,
          accruedCouponAmount: 0,
          status: 'matured_shares',
          events,
        };
      }
      const totalBack = round2(pos.notional + accrued);
      events.push(
        makeEvent('mature_par', `持有到期未发生亏损，兑付本金与滚存 ${accrued.toLocaleString()}`, totalBack),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        kiTriggered,
        accruedCouponAmount: accrued,
        paidCouponAmount: round2(pos.paidCouponAmount + accrued),
        status: 'matured_par',
        events,
      };
    }
    events.push(
      makeEvent(
        'observation',
        kiTriggered
          ? `第 ${nextPeriod} 期观察 ${observedPricePct}%（已敲入，停止滚存）`
          : `第 ${nextPeriod} 期观察 ${observedPricePct}%，滚存条件票息 ${periodCoupon.toLocaleString()}`,
        0,
      ),
    );
    return {
      ...pos,
      currentPeriod: nextPeriod,
      kiTriggered,
      accruedCouponAmount: accrued,
      events,
    };
  }

  // Phoenix 凤凰：票息障碍与敲出分开，支持 Memory 补息
  if (pos.productCode === 'PHOENIX') {
    const couponBarrier = pos.couponBarrierPct ?? 85;
    let missed = pos.missedPeriods;
    let paidNow = 0;
    if (observedPricePct >= couponBarrier) {
      if (pos.couponType === 'Memory') {
        paidNow = round2(periodCoupon * (1 + missed));
        missed = 0;
      } else {
        paidNow = periodCoupon;
      }
      events.push(makeEvent('coupon', `第 ${nextPeriod} 期高于票息障碍 ${couponBarrier}%，派发票息 ${paidNow.toLocaleString()}`, paidNow));
    } else {
      if (pos.couponType === 'Memory') missed += 1;
      events.push(makeEvent('observation', `第 ${nextPeriod} 期低于票息障碍 ${couponBarrier}%，当期不派息`, 0));
    }
    const newPaid = round2(pos.paidCouponAmount + paidNow);
    if (!inGuaranteed && effectiveKoPct != null && observedPricePct >= effectiveKoPct) {
      events.push(makeEvent('ko', `第 ${nextPeriod} 期触发敲出（${observedPricePct}% >= ${effectiveKoPct}%），返还本金`, pos.notional));
      return {
        ...pos,
        currentPeriod: nextPeriod,
        kiTriggered,
        missedPeriods: missed,
        paidCouponAmount: newPaid,
        status: 'knocked_out',
        events,
      };
    }
    if (isFinal) {
      const shouldDeliver = (pos.kiType === 'NONE' || kiTriggered) && observedPricePct < pos.strikePct;
      if (shouldDeliver) {
        const shares = Math.round(pos.notional / (pos.initialPrice * (pos.strikePct / 100)));
        events.push(makeEvent('mature_shares', `到期接股票 ${shares.toLocaleString()} 股`, 0, shares));
        return {...pos, currentPeriod: nextPeriod, kiTriggered, missedPeriods: missed, paidCouponAmount: newPaid, status: 'matured_shares', events};
      }
      events.push(makeEvent('mature_par', '到期本金全额返还', pos.notional));
      return {...pos, currentPeriod: nextPeriod, kiTriggered, missedPeriods: missed, paidCouponAmount: newPaid, status: 'matured_par', events};
    }
    return {...pos, currentPeriod: nextPeriod, kiTriggered, missedPeriods: missed, paidCouponAmount: newPaid, events};
  }

  // 通用 FCN / Step-down FCN / WRA / ELN / BEN
  const paysPeriodicCoupon = ['FCN', 'STEP_FCN', 'WRA'].includes(pos.productCode);
  let newPaid = pos.paidCouponAmount;
  if (paysPeriodicCoupon && periodCoupon > 0) {
    newPaid = round2(newPaid + periodCoupon);
  }

  if (!inGuaranteed && effectiveKoPct != null && observedPricePct >= effectiveKoPct) {
    const payout = round2(pos.notional + (paysPeriodicCoupon ? periodCoupon : 0));
    events.push(
      makeEvent(
        'ko',
        `第 ${nextPeriod} 期触发敲出（${observedPricePct}% >= ${effectiveKoPct}%），兑付 ${payout.toLocaleString()}`,
        payout,
      ),
    );
    return {
      ...pos,
      currentPeriod: nextPeriod,
      kiTriggered,
      paidCouponAmount: newPaid,
      status: 'knocked_out',
      events,
    };
  }

  if (paysPeriodicCoupon && !isFinal) {
    events.push(
      makeEvent(
        'coupon',
        inGuaranteed
          ? `第 ${nextPeriod} 期仍在保证期内，仅付固定票息 ${periodCoupon.toLocaleString()}`
          : `第 ${nextPeriod} 期未敲出（${observedPricePct}% < ${effectiveKoPct}%），付固定票息 ${periodCoupon.toLocaleString()}`,
        periodCoupon,
      ),
    );
  }

  if (isFinal) {
    const shouldDeliver = (pos.kiType === 'NONE' || kiTriggered) && observedPricePct < pos.strikePct;
    if (shouldDeliver) {
      const strikePrice = pos.initialPrice * (pos.strikePct / 100);
      const shares = Math.round(pos.notional / strikePrice);
      events.push(
        makeEvent(
          'mature_shares',
          `到期跌破执行价 ${pos.strikePct}%，按执行价交割 ${shares.toLocaleString()} 股（市值约 ${round2(shares * pos.initialPrice * (observedPricePct / 100)).toLocaleString()}）`,
          paysPeriodicCoupon ? periodCoupon : 0,
          shares,
        ),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        kiTriggered,
        paidCouponAmount: newPaid,
        status: 'matured_shares',
        events,
      };
    }
    const parBack = round2(pos.notional + (paysPeriodicCoupon ? periodCoupon : 0));
    events.push(makeEvent('mature_par', `到期未触发接股，返还本金与当期收益 ${parBack.toLocaleString()}`, parBack));
    return {
      ...pos,
      currentPeriod: nextPeriod,
      kiTriggered,
      paidCouponAmount: newPaid,
      status: 'matured_par',
      events,
    };
  }

  if (!paysPeriodicCoupon) {
    events.push(makeEvent('observation', `第 ${nextPeriod} 期观察 ${observedPricePct}%`, 0));
  }
  return {
    ...pos,
    currentPeriod: nextPeriod,
    kiTriggered,
    paidCouponAmount: newPaid,
    events,
  };
}
