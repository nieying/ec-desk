import {describe, expect, it} from 'vitest';
import {
  applyIssuerLastLook,
  applyOrderApproval,
  calcListingProgress,
  calcOrderRevenue,
  canBuyerOrderRfq,
  computeClientPrice,
  computeGrossMargin,
  confirmMarketplaceListing,
  createMarketplaceListing,
  delistMarketplaceListing,
  evaluateParamState,
  isDelistNoteVisibleToBuyer,
  placeJoinOrderOnListing,
  projectOrderForSession,
  projectPositionForSession,
  projectRfqForSession,
  respondToReprice,
  reviewJoinOrderOnListing,
  simulateNextObservation,
  updateListingDenomination,
} from './workflow';
import type {
  ActiveSession,
  LifecyclePosition,
  MarketplaceListing,
  RfqRequest,
  TradeOrder,
} from './types';

const buyerSession: ActiveSession = {
  side: 'buyer',
  buyerOrgId: 'org-eam-1',
  issuerOrgId: 'org-jpm',
  deskSeat: '交易台',
};

const otherBuyerSession: ActiveSession = {
  side: 'buyer',
  buyerOrgId: 'org-pb-2',
  issuerOrgId: 'org-jpm',
  deskSeat: '交易台',
};

const jpmSession: ActiveSession = {
  side: 'issuer',
  buyerOrgId: 'org-eam-1',
  issuerOrgId: 'org-jpm',
  deskSeat: '交易台',
};

const gsSession: ActiveSession = {
  side: 'issuer',
  buyerOrgId: 'org-eam-1',
  issuerOrgId: 'org-gs',
  deskSeat: '交易台',
};

const deskSession: ActiveSession = {
  side: 'desk',
  buyerOrgId: 'org-eam-1',
  issuerOrgId: 'org-jpm',
  deskSeat: '交易台',
};

function makeRfq(overrides: Partial<RfqRequest> = {}): RfqRequest {
  return {
    id: 'rfq-1',
    code: 'RFQ-2026-001',
    buyerOrgId: 'org-eam-1',
    buyerOrgName: 'Helvetia EAM',
    advisorName: 'Alice PM',
    endClientId: 'ec-1',
    endClientName: 'Zhang Family Trust',
    discloseEndClient: false,
    productId: 'prod-FCN',
    productCode: 'FCN',
    productName: 'FCN',
    solveKey: 'couponPA',
    solveTitle: '年化票息',
    solveSuffix: '%',
    notional: 1_000_000,
    currency: 'USD',
    terms: {
      currency: 'USD',
      underlying: 'NVDA.US, AAPL.US',
      tenor: '6',
      strike: '80',
      ko: '100',
      koType: 'Period End',
      kiType: 'AKI',
      ki: '70',
      notePrice: '99',
    },
    status: 'released',
    claimedByDesk: 'Leo Trader',
    releasedQuoteId: 'q-1',
    issuerQuotes: [
      {
        id: 'q-1',
        issuerOrgId: 'org-jpm',
        issuerName: 'J.P. Morgan',
        status: 'released',
        nakedValue: 14.5,
        uf: 1.0,
        grossMargin: 1.0,
        clientPrice: 12.5,
        validUntil: '18:00',
        updatedAt: '2026-12-01 16:00',
      },
      {
        id: 'q-2',
        issuerOrgId: 'org-gs',
        issuerName: 'Goldman Sachs',
        status: 'quoted',
        nakedValue: 13.8,
        validUntil: '18:00',
        updatedAt: '2026-12-01 16:02',
      },
    ],
    createdAt: '2026-12-01 15:50',
    ...overrides,
  };
}

function makeListing(overrides: Partial<MarketplaceListing> = {}): MarketplaceListing {
  return createMarketplaceListing({
    id: 'lst-1',
    code: 'MKT-001',
    sourceType: 'rfq',
    sourceId: 'rfq-1',
    initiatorName: 'Helvetia EAM',
    productCode: 'FCN',
    productName: 'FCN',
    underlying: 'NVDA.US, AAPL.US',
    currency: 'USD',
    issuerOrgId: 'org-jpm',
    issuerName: 'J.P. Morgan',
    clientNotePrice: 99,
    denomination: 100_000,
    minSize: 500_000,
    maxSize: 1_000_000,
    deadline: '2026-12-02 10:00',
    terms: {tenor: '6', strike: '80', ko: '100'},
    existingListings: [],
    createdAt: '2026-12-01 16:05',
    ...overrides,
  });
}

describe('参数联动与两档价格计算', () => {
  it('根据 kiType / normalLeveraged / direction / condition 控制显隐与必填', () => {
    expect(evaluateParamState('ki', {kiType: 'NONE'}, false).visible).toBe(false);
    expect(evaluateParamState('ki', {kiType: 'AKI'}, false)).toMatchObject({visible: true, required: true});
    expect(evaluateParamState('ki', {kiType: 'EKI'}, true)).toMatchObject({visible: true, required: false});
    expect(evaluateParamState('leverage', {normalLeveraged: 'Normal'}, false).visible).toBe(false);
    expect(evaluateParamState('upperBarrier', {direction: 'Bearish'}, false).visible).toBe(false);
    expect(evaluateParamState('lowerBarrier', {direction: 'Bullish'}, false).visible).toBe(false);
    expect(evaluateParamState('fixedRatePA', {condition: 'Floating Rate'}, false).visible).toBe(false);
    expect(evaluateParamState('spreadPA', {condition: 'Fixed Rate'}, false).visible).toBe(false);
  });

  it('按不同求解项正确换算对客价与毛利', () => {
    const noteClient = computeClientPrice('notePrice', 97.5, 1.5, 6);
    expect(noteClient).toBe(99);
    expect(computeGrossMargin('notePrice', 97.5, noteClient, 1.5)).toBe(1.5);

    // 6 个月期年化 UF 1% -> 折合年化 2%，裸票息 14.5% -> 对客 12.5%
    const couponClient = computeClientPrice('couponPA', 14.5, 1.0, 6);
    expect(couponClient).toBe(12.5);
    expect(computeGrossMargin('couponPA', 14.5, couponClient, 1.0)).toBe(1.0);

    // 极端高 UF 时票息不低于 0
    expect(computeClientPrice('couponPA', 2, 5, 6)).toBe(0);
  });
});

describe('三边权限与价格硬隔离', () => {
  it('买方仅看到已释放那家报价且看不到未释放竞对与别家机构询价', () => {
    const rfq = makeRfq();
    const buyerView = projectRfqForSession(rfq, buyerSession);
    expect(buyerView).not.toBeNull();
    expect(buyerView?.claimedByDesk).toBeUndefined();
    expect(buyerView?.issuerQuotes).toHaveLength(1);
    expect(buyerView?.issuerQuotes[0].issuerOrgId).toBe('org-jpm');
    expect(buyerView?.issuerQuotes[0].clientPrice).toBe(12.5);
    expect(buyerView?.issuerQuotes[0].nakedValue).toBeUndefined();
    expect(buyerView?.issuerQuotes[0].uf).toBeUndefined();
    expect(buyerView?.issuerQuotes[0].grossMargin).toBeUndefined();

    expect(projectRfqForSession(rfq, otherBuyerSession)).toBeNull();
  });

  it('发行商看不到竞对报价、UF/毛利/对客价，且默认隐藏 End Client', () => {
    const rfq = makeRfq({discloseEndClient: false});
    const jpmView = projectRfqForSession(rfq, jpmSession);
    expect(jpmView?.issuerQuotes).toHaveLength(1);
    expect(jpmView?.issuerQuotes[0].uf).toBeUndefined();
    expect(jpmView?.issuerQuotes[0].grossMargin).toBeUndefined();
    expect(jpmView?.issuerQuotes[0].clientPrice).toBeUndefined();
    expect(jpmView?.issuerQuotes[0].nakedValue).toBe(14.5);
    expect(jpmView?.endClientName).toBe('（未披露终端客户）');

    const gsView = projectRfqForSession(rfq, gsSession);
    expect(gsView?.issuerQuotes).toHaveLength(1);
    expect(gsView?.issuerQuotes[0].issuerOrgId).toBe('org-gs');

    const disclosedView = projectRfqForSession(makeRfq({discloseEndClient: true}), jpmSession);
    expect(disclosedView?.endClientName).toBe('Zhang Family Trust');
  });

  it('AQ/DQ 敲出结算周期为 No 时禁止下单', () => {
    const aq = makeRfq({
      productCode: 'AQ',
      productName: 'AQ',
      terms: {koSettlementCycle: 'No'},
    });
    expect(canBuyerOrderRfq(aq)).toEqual({
      allowed: false,
      reason: '敲出结算周期为 No 时不允许直接下单',
    });
    expect(canBuyerOrderRfq(makeRfq()).allowed).toBe(true);
  });

  it('订单与存续按三边与计算代理人规则隔离', () => {
    const order: TradeOrder = {
      id: 'ord-1',
      code: 'ORD-001',
      source: 'rfq',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      endClientId: 'ec-1',
      endClientName: 'Zhang Family Trust',
      custodianOrgId: 'cus-1',
      custodianName: 'UBS Zurich',
      issuerOrgId: 'org-jpm',
      issuerName: 'J.P. Morgan',
      productCode: 'FCN',
      productName: 'FCN',
      currency: 'USD',
      notional: 1_000_000,
      solveKey: 'couponPA',
      clientPrice: 12.5,
      nakedPrice: 14.5,
      uf: 1.0,
      grossMargin: 1.0,
      ibRebateBps: 30,
      terms: {},
      approvalRequired: false,
      status: 'confirmed',
      createdAt: '2026-12-01 16:10',
    };

    const buyerOrd = projectOrderForSession(order, buyerSession);
    expect(buyerOrd?.nakedPrice).toBe(0);
    expect(buyerOrd?.uf).toBe(0);
    expect(buyerOrd?.grossMargin).toBe(0);

    const issuerOrd = projectOrderForSession(order, jpmSession);
    expect(issuerOrd?.nakedPrice).toBe(14.5);
    expect(issuerOrd?.uf).toBe(0);
    expect(projectOrderForSession(order, gsSession)).toBeNull();

    const deskRev = calcOrderRevenue(order);
    expect(deskRev).toEqual({
      ufAmount: 10_000,
      grossMarginAmount: 10_000,
      ibRebateAmount: 3_000,
      netDeskRevenue: 7_000,
    });

    const pos: LifecyclePosition = {
      id: 'pos-1',
      code: 'POS-001',
      orderId: 'ord-1',
      isin: 'XS123456',
      productCode: 'FCN',
      productName: 'FCN',
      underlying: 'NVDA.US',
      currency: 'USD',
      notional: 1_000_000,
      initialPrice: 100,
      strikePct: 80,
      koPct: 100,
      kiType: 'AKI',
      kiPct: 70,
      couponRatePa: 12,
      guaranteedPeriods: 0,
      totalPeriods: 6,
      currentPeriod: 0,
      kiTriggered: false,
      missedPeriods: 0,
      accruedCouponAmount: 0,
      paidCouponAmount: 0,
      accumulatedShares: 0,
      status: 'active',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      endClientId: 'ec-1',
      endClientName: 'Zhang Family Trust',
      custodianName: 'UBS Zurich',
      calcAgentOrgId: 'org-jpm',
      calcAgentName: 'J.P. Morgan',
      nextObservationDate: '2027-01-01',
      terms: {},
      events: [],
    };
    expect(projectPositionForSession(pos, jpmSession)).not.toBeNull();
    expect(projectPositionForSession(pos, gsSession)).toBeNull();
    expect(projectPositionForSession(pos, deskSession)).not.toBeNull();
  });
});

describe('Marketplace 拼单募集状态机', () => {
  it('同一条询价在还有进行中跟单时不能再挂第二份', () => {
    const l1 = makeListing();
    expect(() =>
      createMarketplaceListing({
        id: 'lst-2',
        code: 'MKT-002',
        sourceType: 'rfq',
        sourceId: 'rfq-1',
        initiatorName: 'Helvetia EAM',
        productCode: 'FCN',
        productName: 'FCN',
        underlying: 'NVDA.US',
        currency: 'USD',
        issuerOrgId: 'org-jpm',
        issuerName: 'J.P. Morgan',
        clientNotePrice: 99,
        denomination: 100_000,
        minSize: 500_000,
        maxSize: 1_000_000,
        deadline: '2026-12-02 10:00',
        terms: {},
        existingListings: [l1],
        createdAt: '2026-12-01 16:06',
      }),
    ).toThrow('不能再挂第二份');
  });

  it('校验面额整数倍、超额拦截、改价不追溯、待成单与回退及确认成单', () => {
    let listing = makeListing();

    expect(() =>
      placeJoinOrderOnListing(listing, {
        id: 'j-err',
        buyerOrgId: 'org-eam-1',
        buyerOrgName: 'Helvetia EAM',
        amount: 150_000,
        createdAt: '2026-12-01 16:10',
      }),
    ).toThrow('整数倍');

    listing = placeJoinOrderOnListing(listing, {
      id: 'j-1',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      amount: 300_000,
      createdAt: '2026-12-01 16:10',
    }).listing;

    // 改价后新拼单使用新价，旧拼单锁死原价 99
    listing = {...listing, clientNotePrice: 98.5};
    listing = placeJoinOrderOnListing(listing, {
      id: 'j-2',
      buyerOrgId: 'org-pb-2',
      buyerOrgName: 'Cathay PB',
      amount: 200_000,
      createdAt: '2026-12-01 16:12',
    }).listing;

    expect(listing.joins[0].lockedNotePrice).toBe(99);
    expect(listing.joins[1].lockedNotePrice).toBe(98.5);
    expect(listing.status).toBe('pending_confirm');
    expect(calcListingProgress(listing).raisedAmount).toBe(500_000);

    // 仍有待处理时禁止确认成单
    expect(() => confirmMarketplaceListing(listing)).toThrow('待处理');

    // 拒绝 j-2 后低于最小发行额，回退为 active
    listing = reviewJoinOrderOnListing(listing, 'j-2', 'reject', {
      reasonType: 'price_changed',
      note: '票面价变动',
    }).listing;
    expect(listing.status).toBe('active');

    // 补单并全部接受后确认成单
    listing = placeJoinOrderOnListing(listing, {
      id: 'j-3',
      buyerOrgId: 'org-pb-2',
      buyerOrgName: 'Cathay PB',
      amount: 300_000,
      createdAt: '2026-12-01 16:15',
    }).listing;
    listing = reviewJoinOrderOnListing(listing, 'j-1', 'accept').listing;
    listing = reviewJoinOrderOnListing(listing, 'j-3', 'accept').listing;
    listing = confirmMarketplaceListing(listing);
    expect(listing.status).toBe('confirmed');

    // 已成单后到期或价格召回不下架
    expect(delistMarketplaceListing(listing, 'expired').status).toBe('confirmed');
    expect(delistMarketplaceListing(listing, 'price_recalled').status).toBe('confirmed');
    // 人手下架可以下架，备注仅 other 外展
    const manual = delistMarketplaceListing(listing, 'manual_withdraw', '内部原因');
    expect(manual.status).toBe('delisted');
    expect(isDelistNoteVisibleToBuyer(manual.delistReason)).toBe(false);
    expect(isDelistNoteVisibleToBuyer('other')).toBe(true);
  });

  it('面额在有有效拼单时仅可改小且须整除，并重算张数', () => {
    let listing = makeListing({denomination: 100_000});
    listing = placeJoinOrderOnListing(listing, {
      id: 'j-1',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      amount: 300_000,
      createdAt: '2026-12-01 16:10',
    }).listing;

    expect(() => updateListingDenomination(listing, 200_000)).toThrow('只能改小');
    expect(() => updateListingDenomination(listing, 40_000)).toThrow('整除');

    const shrunk = updateListingDenomination(listing, 50_000);
    expect(shrunk.denomination).toBe(50_000);
    expect(shrunk.joins[0].units).toBe(6);
  });
});

describe('订单审批与 Last Look 及存续推演', () => {
  it('审批、Last Look 重报及买方接受重报全流转', () => {
    const baseOrder: TradeOrder = {
      id: 'ord-1',
      code: 'ORD-001',
      source: 'rfq',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      endClientId: 'ec-1',
      endClientName: 'Zhang Family Trust',
      custodianOrgId: 'cus-1',
      custodianName: 'UBS Zurich',
      issuerOrgId: 'org-jpm',
      issuerName: 'J.P. Morgan',
      productCode: 'FCN',
      productName: 'FCN',
      currency: 'USD',
      notional: 1_000_000,
      solveKey: 'couponPA',
      clientPrice: 12.5,
      nakedPrice: 14.5,
      uf: 1.0,
      grossMargin: 1.0,
      ibRebateBps: 0,
      terms: {},
      approvalRequired: true,
      status: 'pending_approval',
      createdAt: '2026-12-01 16:20',
    };

    const approved = applyOrderApproval(baseOrder, true);
    expect(approved.status).toBe('pending_last_look');

    const repriced = applyIssuerLastLook(approved, 'reprice', 11.8);
    expect(repriced.status).toBe('repriced');
    expect(repriced.previousClientPrice).toBe(12.5);
    expect(repriced.clientPrice).toBe(11.8);

    const confirmed = respondToReprice(repriced, true);
    expect(confirmed.status).toBe('confirmed');
  });

  it('Step-down FCN 保证期内不敲出，第 2 期按递减敲出线敲出', () => {
    let pos: LifecyclePosition = {
      id: 'pos-1',
      code: 'POS-001',
      orderId: 'ord-1',
      isin: 'XS2900112233',
      productCode: 'STEP_FCN',
      productName: 'Step-down FCN',
      underlying: 'NVDA.US, AAPL.US',
      currency: 'USD',
      notional: 1_000_000,
      initialPrice: 100,
      strikePct: 80,
      koPct: 100,
      koStepdownPct: 2,
      kiType: 'AKI',
      kiPct: 70,
      couponRatePa: 12,
      guaranteedPeriods: 1,
      totalPeriods: 6,
      currentPeriod: 0,
      kiTriggered: false,
      missedPeriods: 0,
      accruedCouponAmount: 0,
      paidCouponAmount: 0,
      accumulatedShares: 0,
      status: 'active',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      endClientId: 'ec-1',
      endClientName: 'Zhang Family Trust',
      custodianName: 'UBS Zurich',
      calcAgentOrgId: 'org-jpm',
      calcAgentName: 'J.P. Morgan',
      nextObservationDate: '2027-01-01',
      terms: {},
      events: [],
    };

    pos = simulateNextObservation(pos, 102, '2027-01-01');
    expect(pos.status).toBe('active');
    expect(pos.paidCouponAmount).toBe(10_000);

    pos = simulateNextObservation(pos, 98.5, '2027-02-01');
    expect(pos.status).toBe('knocked_out');
    expect(pos.events[1].cashAmount).toBe(1_010_000);
  });

  it('Phoenix Memory 漏付后在下期越过票息障碍自动补息，到期敲入后接股', () => {
    let pos: LifecyclePosition = {
      id: 'pos-2',
      code: 'POS-002',
      orderId: 'ord-2',
      isin: 'XS2900998877',
      productCode: 'PHOENIX',
      productName: 'Phoenix',
      underlying: 'TSLA.US',
      currency: 'USD',
      notional: 1_000_000,
      initialPrice: 100,
      strikePct: 80,
      koPct: 100,
      koStepdownPct: 0,
      kiType: 'AKI',
      kiPct: 70,
      couponBarrierPct: 85,
      couponType: 'Memory',
      couponRatePa: 12,
      guaranteedPeriods: 0,
      totalPeriods: 3,
      currentPeriod: 0,
      kiTriggered: false,
      missedPeriods: 0,
      accruedCouponAmount: 0,
      paidCouponAmount: 0,
      accumulatedShares: 0,
      status: 'active',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      endClientId: 'ec-1',
      endClientName: 'Zhang Family Trust',
      custodianName: 'UBS Zurich',
      calcAgentOrgId: 'org-jpm',
      calcAgentName: 'J.P. Morgan',
      nextObservationDate: '2027-01-01',
      terms: {},
      events: [],
    };

    // 第1期跌破敲入 68% 且低于票息障碍 85%
    pos = simulateNextObservation(pos, 68, '2027-01-01');
    expect(pos.kiTriggered).toBe(true);
    expect(pos.missedPeriods).toBe(1);
    expect(pos.paidCouponAmount).toBe(0);

    // 第2期涨回 88%，补发第1期 + 当期共 20,000
    pos = simulateNextObservation(pos, 88, '2027-02-01');
    expect(pos.missedPeriods).toBe(0);
    expect(pos.paidCouponAmount).toBe(20_000);

    // 第3期到期价 75% < 执行价 80%，按执行价接 12,500 股
    pos = simulateNextObservation(pos, 75, '2027-03-01');
    expect(pos.status).toBe('matured_shares');
    expect(pos.events.find((e) => e.type === 'mature_shares')?.sharesCount).toBe(12_500);
  });

  it('Step-down SCN 敲入后停止滚存，到期跌破执行价按 200% 杠杆扣除跌幅', () => {
    let scn: LifecyclePosition = {
      id: 'pos-scn',
      code: 'POS-SCN',
      orderId: 'ord-scn',
      isin: 'XS2900776655',
      productCode: 'STEP_SCN',
      productName: 'Step-down SCN',
      underlying: 'NVDA.US',
      currency: 'USD',
      notional: 1_000_000,
      initialPrice: 100,
      strikePct: 80,
      koPct: 100,
      koStepdownPct: 2,
      kiType: 'AKI',
      kiPct: 70,
      couponRatePa: 24,
      leveragePct: 200,
      guaranteedPeriods: 1,
      totalPeriods: 3,
      currentPeriod: 0,
      kiTriggered: false,
      missedPeriods: 0,
      accruedCouponAmount: 0,
      paidCouponAmount: 0,
      accumulatedShares: 0,
      status: 'active',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      endClientId: 'ec-1',
      endClientName: 'Zhang Family Trust',
      custodianName: 'UBS Zurich',
      calcAgentOrgId: 'org-jpm',
      calcAgentName: 'J.P. Morgan',
      nextObservationDate: '2027-01-01',
      terms: {},
      events: [],
    };

    // 第1期未敲入，滚存 20,000
    scn = simulateNextObservation(scn, 95, '2027-01-01');
    expect(scn.accruedCouponAmount).toBe(20_000);

    // 第2期跌破敲入 65%，停止继续滚存（保持 20,000）
    scn = simulateNextObservation(scn, 65, '2027-02-01');
    expect(scn.kiTriggered).toBe(true);
    expect(scn.accruedCouponAmount).toBe(20_000);

    // 第3期到期价 60%（相对执行价 80% 跌了 25%，2倍杠杆亏损 50%，返还 500,000）
    scn = simulateNextObservation(scn, 60, '2027-03-01');
    expect(scn.status).toBe('matured_shares');
    expect(scn.events.find((e) => e.type === 'mature_shares')?.cashAmount).toBe(500_000);
  });

  it('AQ 不利日按 200% 杠杆累股，敲出日停止累股并保留已累股数交割', () => {
    let aq: LifecyclePosition = {
      id: 'pos-3',
      code: 'POS-003',
      orderId: 'ord-3',
      isin: 'OTC-AQ-001',
      productCode: 'AQ',
      productName: 'AQ',
      underlying: '0700.HK',
      currency: 'HKD',
      notional: 1_000_000,
      initialPrice: 100,
      strikePct: 90,
      koPct: 105,
      kiType: 'NONE',
      leveragePct: 200,
      guaranteedPeriods: 0,
      totalPeriods: 10,
      currentPeriod: 0,
      kiTriggered: false,
      missedPeriods: 0,
      accruedCouponAmount: 0,
      paidCouponAmount: 0,
      accumulatedShares: 0,
      status: 'active',
      buyerOrgId: 'org-eam-1',
      buyerOrgName: 'Helvetia EAM',
      endClientId: 'ec-1',
      endClientName: 'Zhang Family Trust',
      custodianName: 'UBS Zurich',
      calcAgentOrgId: 'org-jpm',
      calcAgentName: 'J.P. Morgan',
      nextObservationDate: '2027-01-01',
      terms: {sharesPerDay: '1000'},
      events: [],
    };

    aq = simulateNextObservation(aq, 88, '2027-01-01');
    expect(aq.accumulatedShares).toBe(2000);

    aq = simulateNextObservation(aq, 106, '2027-01-02');
    expect(aq.status).toBe('knocked_out');
    expect(aq.events[1].sharesCount).toBe(2000);
  });
});
