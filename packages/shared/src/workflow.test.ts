import {describe, expect, it} from 'vitest';
import {
  SIM_CUSTODIAN_ORGS,
  SIM_ISSUER_ORGS,
  orgShortLabel,
  resolveOrgShortLabel,
} from './legacyCounterparties';
import {simulateNextObservation} from './lifecycleEngine';
import {
  applyIssuerLastLook,
  applyOrderApproval,
  calcListingProgress,
  calcOrderRevenue,
  calcPhysicalSharesNotional,
  canBuyerOrderRfq,
  computeClientPrice,
  computeGrossMargin,
  confirmMarketplaceListing,
  createMarketplaceListing,
  delistMarketplaceListing,
  evaluateParamState,
  getAvailableOrderTypesForUnderlyings,
  getBestReleasedQuoteId,
  isDelistNoteVisibleToBuyer,
  placeJoinOrderOnListing,
  projectOrderForSession,
  projectPositionForSession,
  projectRfqForSession,
  resolveOrderQuantityMode,
  respondToReprice,
  reviewJoinOrderOnListing,
  simulateIssuerNakedQuote,
  updateListingDenomination,
  validateOrderBooking,
  validateOrgContractInput,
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

  it('支持多条已释放报价同时展示给买方，识别最优价并校验指定 quoteId 下单', () => {
    const multiRfq = makeRfq({
      issuerQuotes: [
        {
          id: 'iq-jpm',
          issuerOrgId: 'org-jpm',
          issuerName: 'J.P. Morgan',
          status: 'released',
          nakedValue: 14.5,
          uf: 1.0,
          grossMargin: 1.0,
          clientPrice: 12.5,
          validUntil: '18:00',
          updatedAt: '10:00',
        },
        {
          id: 'iq-gs',
          issuerOrgId: 'org-gs',
          issuerName: 'Goldman Sachs',
          status: 'released',
          nakedValue: 15.2,
          uf: 1.0,
          grossMargin: 1.0,
          clientPrice: 13.2,
          validUntil: '18:00',
          updatedAt: '10:01',
        },
        {
          id: 'iq-ubs',
          issuerOrgId: 'org-ubs',
          issuerName: 'UBS',
          status: 'quoted',
          nakedValue: 16.0,
          updatedAt: '10:02',
        },
      ],
    });
    const buyerView = projectRfqForSession(multiRfq, buyerSession)!;
    // 买方同时看到 JPM 和 GS 两家已释放对客价，看不到未释放的 UBS，也不含裸价/UF
    expect(buyerView.issuerQuotes.map((q) => q.id)).toEqual(['iq-jpm', 'iq-gs']);
    expect(buyerView.issuerQuotes.every((q) => q.nakedValue === undefined && q.uf === undefined)).toBe(true);
    // 票息类求解项越高越好 -> GS 13.2% 最优
    expect(getBestReleasedQuoteId(buyerView)).toBe('iq-gs');
    // 票面价越低越好
    const notePriceRfq = makeRfq({
      solveKey: 'notePrice',
      issuerQuotes: [
        {id: 'q1', issuerOrgId: 'org-jpm', issuerName: 'JPM', status: 'released', clientPrice: 99.1, updatedAt: '10:00'},
        {id: 'q2', issuerOrgId: 'org-gs', issuerName: 'GS', status: 'released', clientPrice: 98.6, updatedAt: '10:00'},
      ],
    });
    expect(getBestReleasedQuoteId(notePriceRfq)).toBe('q2');

    // 指定 quoteId 下单校验：已释放允许，未释放拒绝
    expect(canBuyerOrderRfq(multiRfq, 'iq-gs').allowed).toBe(true);
    expect(canBuyerOrderRfq(multiRfq, 'iq-ubs').allowed).toBe(false);

    // 模拟发行商裸价能产出各行差异化合理价格
    const jpmSim = simulateIssuerNakedQuote('couponPA', {tenor: '6', strike: '80', kiType: 'AKI'}, 'org-jpm');
    const gsSim = simulateIssuerNakedQuote('couponPA', {tenor: '6', strike: '80', kiType: 'AKI'}, 'org-gs');
    expect(jpmSim).toBeGreaterThan(5);
    expect(gsSim).not.toBe(jpmSim);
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

describe('下单币种、按标的股票市场适配下单方式与实物接股数量引擎', () => {
  it('按股票市场精确过滤可用下单方式（美股全量、港股禁用 APOC、A股禁用开盘与 APOC、跨市场取交集）', () => {
    const us = getAvailableOrderTypesForUnderlyings('NVDA.US, AAPL.US');
    expect(us.markets).toEqual(['US']);
    expect(us.options.every((o) => o.supported)).toBe(true);

    const hk = getAvailableOrderTypesForUnderlyings('0700.HK');
    expect(hk.markets).toEqual(['HK']);
    expect(hk.options.find((o) => o.value === 'APOC')?.supported).toBe(false);
    expect(hk.options.find((o) => o.value === 'MARKET_CLOSE')?.supported).toBe(true);

    const cn = getAvailableOrderTypesForUnderlyings('600519.SS');
    expect(cn.options.find((o) => o.value === 'MARKET_OPEN')?.supported).toBe(false);
    expect(cn.options.find((o) => o.value === 'VWAP')?.supported).toBe(true);

    const mixed = getAvailableOrderTypesForUnderlyings('NVDA.US, 0700.HK');
    expect(mixed.markets).toEqual(['US', 'HK']);
    expect(mixed.options.find((o) => o.value === 'APOC')?.supported).toBe(false);
    expect(mixed.options.find((o) => o.value === 'MARKET_OPEN')?.supported).toBe(true);
  });

  it('AQ / DQ / VAN 实物交割切为接股数量并按行业公式测算参考与最大名义本金', () => {
    expect(resolveOrderQuantityMode('AQ', 'Physical')).toBe('shares_per_day');
    expect(resolveOrderQuantityMode('DQ', 'Physical')).toBe('shares_per_day');
    expect(resolveOrderQuantityMode('AQ', 'Cash')).toBe('notional');
    expect(resolveOrderQuantityMode('VAN', 'Physical')).toBe('total_shares');
    expect(resolveOrderQuantityMode('VAN', 'Cash')).toBe('notional');
    expect(resolveOrderQuantityMode('FCN')).toBe('notional');

    // AQ 实物交割：500 股/日，235 天，现货 400 HKD，执行价 85%，杠杆 200%
    const aqCalc = calcPhysicalSharesNotional({
      productCode: 'AQ',
      sharesPerDay: 500,
      referenceSpotPrice: 400,
      strikePct: 85,
      totalDays: 235,
      normalLeveraged: 'Leveraged',
      leveragePct: 200,
    });
    expect(aqCalc.indicativeNotional).toBe(47_000_000);
    expect(aqCalc.maxNotional).toBe(79_900_000);

    // VAN 实物交割：2,000 股，现货 150 USD，执行价 90%
    const vanCalc = calcPhysicalSharesNotional({
      productCode: 'VAN',
      totalShares: 2000,
      referenceSpotPrice: 150,
      strikePct: 90,
    });
    expect(vanCalc.indicativeNotional).toBe(270_000);
  });

  it('validateOrderBooking 拦截不支持的币种/市场方式、缺失限价、非整数接股及面额不整除', () => {
    // 港股选 APOC 拦截
    const badMarketType = validateOrderBooking({
      productCode: 'AQ',
      underlying: '0700.HK',
      currency: 'HKD',
      orderType: 'APOC',
      settlementType: 'Physical',
      sharesPerDay: 500,
    });
    expect(badMarketType.valid).toBe(false);

    // 限价单未填限价拦截
    const missingLimit = validateOrderBooking({
      productCode: 'FCN',
      underlying: 'NVDA.US, AAPL.US',
      currency: 'USD',
      orderType: 'LIMIT_PRICE',
      limitUnderlying: 'NVDA.US',
      notional: 500_000,
    });
    expect(missingLimit.valid).toBe(false);

    // 限价单正常通过并带出标的币种
    const okLimit = validateOrderBooking({
      productCode: 'AQ',
      underlying: '0700.HK',
      currency: 'HKD',
      orderType: 'LIMIT_PRICE',
      limitUnderlying: '0700.HK',
      limitPrice: 410,
      settlementType: 'Physical',
      sharesPerDay: 500,
      referenceSpotPrice: 415,
      terms: {strike: '88', totalDays: '200', normalLeveraged: 'Leveraged', leverage: '200'},
    });
    expect(okLimit.valid).toBe(true);
    expect(okLimit.limitCurrency).toBe('HKD');
    expect(okLimit.sharesPerDay).toBe(500);
    expect(okLimit.indicativeNotional).toBe(41_500_000);

    // 非整数每日接股数拦截
    const decimalShares = validateOrderBooking({
      productCode: 'AQ',
      underlying: '0700.HK',
      currency: 'HKD',
      orderType: 'MARKET_CLOSE',
      settlementType: 'Physical',
      sharesPerDay: 12.5,
    });
    expect(decimalShares.valid).toBe(false);

    // 票据面额整除校验
    const badDenom = validateOrderBooking({
      productCode: 'FCN',
      underlying: 'NVDA.US',
      currency: 'USD',
      orderType: 'MARKET_CLOSE',
      notional: 550_000,
      denomination: 100_000,
    });
    expect(badDenom.valid).toBe(false);

    // VAN 现金交割走名义本金 + 下单币种
    const vanCash = validateOrderBooking({
      productCode: 'VAN',
      underlying: 'NVDA.US',
      currency: 'EUR',
      orderType: 'VWAP',
      settlementType: 'Cash',
      notional: 300_000,
    });
    expect(vanCash.valid).toBe(true);
    expect(vanCash.quantityMode).toBe('notional');
    expect(vanCash.finalNotional).toBe(300_000);
  });
});

describe('SaaS 机构合约配置校验', () => {
  const buyerOrg = {
    id: 'org-eam-1',
    name: 'Helvetia EAM',
    roleType: 'buyer' as const,
    allowedProducts: ['FCN', 'ELN', 'AQ'],
    allowedIssuers: ['org-jpm', 'org-ubs'],
  };

  it('合法的机构 × 发行商单家合约可通过校验，支持缺省自动命名与询价/下单权限控制', () => {
    const res = validateOrgContractInput(
      {
        mode: 'platform',
        issuerOrgId: 'org-jpm',
        productCodes: ['FCN', 'AQ'],
        custodianOrgIds: ['cus-ubs'],
        defaultUfBps: 75.4,
        allowQuote: true,
        allowOrder: false,
        channelAccount: '  EC-JPM-01  ',
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
      },
      buyerOrg,
      ['org-jpm', 'org-gs', 'org-ubs'],
      ['FCN', 'ELN', 'AQ', 'VAN'],
      'JPM',
    );
    expect(res.name).toBe('JPM · 平台分销');
    expect(res.issuerOrgId).toBe('org-jpm');
    expect(res.issuerOrgIds).toEqual(['org-jpm']);
    expect(res.productCodes).toEqual(['FCN', 'AQ']);
    expect(res.defaultUfBps).toBe(75);
    expect(res.allowQuote).toBe(true);
    expect(res.allowOrder).toBe(false);
    expect(res.channelAccount).toBe('EC-JPM-01');
    expect(res.status).toBe('active');
  });

  it('拦截单条合约绑定多家发行商、越权开启平台未授权产品、以及生效中同时关闭询价与下单', () => {
    expect(() =>
      validateOrgContractInput(
        {
          name: '越权产品合约',
          mode: 'own',
          issuerOrgId: 'org-jpm',
          productCodes: ['FCN', 'VAN'],
          defaultUfBps: 50,
          lastLookEnabled: false,
          effectiveDate: '2026-12-01',
        },
        buyerOrg,
        ['org-jpm', 'org-gs', 'org-ubs'],
        ['FCN', 'ELN', 'AQ', 'VAN'],
      ),
    ).toThrow('不可越权开启平台未授权的产品');

    expect(() =>
      validateOrgContractInput(
        {
          name: '错误打包多家发行商',
          mode: 'platform',
          issuerOrgIds: ['org-jpm', 'org-gs'],
          productCodes: ['FCN'],
          defaultUfBps: 50,
          lastLookEnabled: true,
          effectiveDate: '2026-12-01',
        },
        buyerOrg,
        ['org-jpm', 'org-gs', 'org-ubs'],
        ['FCN', 'ELN', 'AQ', 'VAN'],
      ),
    ).toThrow('每条合约对应单一发行商');

    expect(() =>
      validateOrgContractInput(
        {
          name: '无任何权限的生效合约',
          mode: 'own',
          issuerOrgId: 'org-jpm',
          productCodes: ['FCN'],
          defaultUfBps: 50,
          allowQuote: false,
          allowOrder: false,
          lastLookEnabled: false,
          effectiveDate: '2026-12-01',
        },
        buyerOrg,
        ['org-jpm'],
        ['FCN'],
      ),
    ).toThrow('至少开启「允许询价」或「允许下单」之一');
  });

  it('拦截非买方机构、空发行商、异常价差与非法生效日期', () => {
    expect(() =>
      validateOrgContractInput(
        {
          name: '测试',
          mode: 'platform',
          issuerOrgId: 'org-jpm',
          productCodes: ['FCN'],
          defaultUfBps: 50,
          lastLookEnabled: true,
          effectiveDate: '2026-12-01',
        },
        {id: 'org-jpm', name: 'JPM', roleType: 'issuer'},
        ['org-jpm'],
        ['FCN'],
      ),
    ).toThrow('仅买方机构');

    expect(() =>
      validateOrgContractInput(
        {
          name: '超限价差',
          mode: 'platform',
          issuerOrgId: 'org-jpm',
          productCodes: ['FCN'],
          defaultUfBps: 800,
          lastLookEnabled: true,
          effectiveDate: '2026-12-01',
        },
        buyerOrg,
        ['org-jpm', 'org-ubs'],
        ['FCN', 'ELN', 'AQ'],
      ),
    ).toThrow('0 ~ 500 bps');

    expect(() =>
      validateOrgContractInput(
        {
          name: '非法日期',
          mode: 'platform',
          issuerOrgId: 'org-jpm',
          productCodes: ['FCN'],
          defaultUfBps: 50,
          lastLookEnabled: true,
          effectiveDate: '2026/12/01',
        },
        buyerOrg,
        ['org-jpm', 'org-ubs'],
        ['FCN', 'ELN', 'AQ'],
      ),
    ).toThrow('YYYY-MM-DD');
  });

  it('机构自有直签合约 (mode=own) 允许按单家发行商自主配置任意活跃发行商', () => {
    const res = validateOrgContractInput(
      {
        mode: 'own',
        issuerOrgId: 'org-sim-iss-1',
        productCodes: ['FCN', 'ELN'],
        defaultUfBps: 35,
        channelAccount: 'JEFF-BNP-FIX',
        allowQuote: true,
        allowOrder: true,
        lastLookEnabled: false,
        effectiveDate: '2026-12-01',
      },
      buyerOrg,
      ['org-jpm', 'org-ubs', 'org-sim-iss-1', 'org-sim-iss-20'],
      ['FCN', 'ELN', 'AQ'],
      'BNP',
    );
    expect(res.mode).toBe('own');
    expect(res.name).toBe('BNP · 自有直签');
    expect(res.issuerOrgId).toBe('org-sim-iss-1');
    expect(res.issuerOrgIds).toEqual(['org-sim-iss-1']);
    expect(res.channelAccount).toBe('JEFF-BNP-FIX');
    expect(res.defaultUfBps).toBe(35);
  });
});

describe('SIM 发行商/托管行主数据与简称解析', () => {
  it('包含 SIM 全量启用发行商与托管行且均具备简称 shortCode', () => {
    expect(SIM_ISSUER_ORGS.length).toBeGreaterThanOrEqual(30);
    expect(SIM_CUSTODIAN_ORGS.length).toBeGreaterThanOrEqual(30);
    for (const iss of SIM_ISSUER_ORGS) {
      expect(iss.roleType).toBe('issuer');
      expect(iss.shortCode && iss.shortCode.trim().length > 0).toBe(true);
    }
    for (const cus of SIM_CUSTODIAN_ORGS) {
      expect(cus.roleType).toBe('custodian');
      expect(cus.shortCode && cus.shortCode.trim().length > 0).toBe(true);
    }
  });

  it('orgShortLabel 与 resolveOrgShortLabel 优先展示简称并支持动态覆盖回退', () => {
    const bnp = SIM_ISSUER_ORGS.find((o) => o.shortCode === 'BNP');
    const jb = SIM_CUSTODIAN_ORGS.find((o) => o.id === 'cus-jb');
    expect(bnp).toBeDefined();
    expect(jb).toBeDefined();
    expect(orgShortLabel(bnp)).toBe('BNP');
    expect(orgShortLabel(jb)).toBe('JB SG');
    expect(resolveOrgShortLabel(SIM_ISSUER_ORGS, bnp!.id, 'BNP Paribas')).toBe('BNP');
    expect(resolveOrgShortLabel(SIM_ISSUER_ORGS, 'unknown-id', 'Fallback Bank')).toBe('Fallback Bank');
    expect(orgShortLabel({name: 'No ShortCode Org'})).toBe('No ShortCode Org');
  });
});
