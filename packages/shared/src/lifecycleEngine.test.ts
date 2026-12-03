import {describe, expect, it} from 'vitest';
import {
  adjustToNextTradingDay,
  evaluateLifecycleObservation,
  generateObservationSchedule,
  getHolidaysForMarkets,
  isTradingDay,
} from './lifecycleEngine';
import type {LifecyclePosition} from './types';

function makeBasePos(override: Partial<LifecyclePosition> = {}): LifecyclePosition {
  return {
    id: 'pos-test-1',
    code: 'POS-2026-999',
    orderId: 'ord-test-1',
    isin: 'XS2900999001',
    productCode: 'FCN',
    productName: 'FCN',
    underlying: 'NVDA.US, AAPL.US',
    currency: 'USD',
    notional: 1_000_000,
    initialPrice: 100,
    strikePct: 80,
    koPct: 100,
    koStepdownPct: 0,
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
    custodianName: 'UBS CH',
    calcAgentOrgId: 'org-jpm',
    calcAgentName: 'JPM',
    nextObservationDate: '2026-12-25',
    terms: {
      underlying: 'NVDA.US, AAPL.US',
      tenor: '6',
      issueDate: '2026-11-25',
      observationFrequency: '1',
      strike: '80',
      ko: '100',
      kiType: 'AKI',
      ki: '70',
      couponPA: '12',
    },
    events: [],
    ...override,
  };
}

describe('多市场法定节假日跳过与交易日顺延引擎', () => {
  it('美股圣诞节 (2026-12-25 周五) + 周末 自动顺延 3 天至周一 2026-12-28', () => {
    expect(isTradingDay('2026-12-25', ['US']).isTradingDay).toBe(false);
    const adj = adjustToNextTradingDay('2026-12-25', ['US']);
    expect(adj.adjustedDate).toBe('2026-12-28');
    expect(adj.shiftedDays).toBe(3);
    expect(adj.shiftedReason).toContain('美股圣诞节');
  });

  it('跨美港多标的组合 (NVDA.US + 0700.HK) 同时避开港股春节假期与美股总统日', () => {
    // 2026-02-16 美股总统日，2026-02-17~19 港股农历新年 -> 顺延至 2026-02-20
    const adj = adjustToNextTradingDay('2026-02-16', ['US', 'HK']);
    expect(adj.adjustedDate).toBe('2026-02-20');
    expect(adj.shiftedDays).toBe(4);
    expect(adj.shiftedReason).toContain('美国总统日');
    expect(adj.shiftedReason).toContain('香港农历新年');
  });

  it('生成观察日历时自动标记每期顺延原因、递减敲出线与到期状态', () => {
    const pos = makeBasePos({
      productCode: 'STEP_FCN',
      koPct: 100,
      koStepdownPct: 2,
      guaranteedPeriods: 1,
    });
    const schedule = generateObservationSchedule(pos, '2026-12-30');
    expect(schedule).toHaveLength(6);
    // 第1期原定 2026-12-25 (美股圣诞) -> 顺延至 2026-12-28，状态应为 due 且在保息期内
    expect(schedule[0].scheduledDate).toBe('2026-12-25');
    expect(schedule[0].adjustedDate).toBe('2026-12-28');
    expect(schedule[0].shiftedDays).toBe(3);
    expect(schedule[0].inGuaranteed).toBe(true);
    expect(schedule[0].status).toBe('due');
    expect(schedule[1].effectiveKoPct).toBe(98);
    expect(schedule[5].isFinal).toBe(true);
    expect(getHolidaysForMarkets(['US'], 2026).length).toBeGreaterThanOrEqual(9);
  });
});

describe('全产品存续事件评估引擎（含节假日顺延与自动推进观察日）', () => {
  it('FCN Period End Memory：观察日收盘 97%，但期内曾触及 101% 仍触发敲出', () => {
    const pos = makeBasePos({
      terms: {
        underlying: 'NVDA.US, AAPL.US',
        koType: 'Period End Memory',
        observationFrequency: '1',
      },
    });
    const next = evaluateLifecycleObservation(pos, {
      observedPricePct: 97,
      periodHighPct: 101,
      date: '2026-12-25',
      worstUnderlyingSymbol: 'NVDA.US',
      worstUnderlyingSpot: 133.86,
    });
    expect(next.status).toBe('knocked_out');
    expect(next.nextObservationDate).toBe('已结束');
    expect(next.events[0].date).toBe('2026-12-28'); // 自动跳过圣诞节和周末
    expect(next.events[0].summary).toContain('NVDA.US');
    expect(next.events[0].summary).toContain('美股圣诞节');
  });

  it('BEN：未敲入到期兑付本金+红利；AKI敲入但到期高于执行价仅还本不付红利', () => {
    const ben = makeBasePos({
      productCode: 'BEN',
      productName: 'BEN',
      koPct: undefined,
      totalPeriods: 2,
      terms: {underlying: 'NVDA.US', bonus: '8', observationFrequency: '3'},
    });
    let p1 = evaluateLifecycleObservation(ben, {observedPricePct: 88, date: '2026-12-01'});
    expect(p1.status).toBe('active');
    p1 = evaluateLifecycleObservation(p1, {observedPricePct: 92, date: '2027-03-01'});
    expect(p1.status).toBe('matured_par');
    expect(p1.events[p1.events.length - 1].cashAmount).toBe(1_080_000);

    // 敲入后反弹至执行价以上 -> 仅还本金 1,000,000
    let p2 = evaluateLifecycleObservation(ben, {observedPricePct: 65, date: '2026-12-01'});
    expect(p2.kiTriggered).toBe(true);
    p2 = evaluateLifecycleObservation(p2, {observedPricePct: 90, date: '2027-03-01'});
    expect(p2.status).toBe('matured_par');
    expect(p2.events[p2.events.length - 1].cashAmount).toBe(1_000_000);
  });

  it('Sharkfin American：中途触及上障碍提前结束拿本金保障+现金返还', () => {
    const sf = makeBasePos({
      productCode: 'SHARKFIN',
      productName: 'Sharkfin',
      strikePct: 100,
      koPct: undefined,
      kiType: 'NONE',
      kiPct: undefined,
      totalPeriods: 6,
      terms: {
        underlying: 'NVDA.US',
        direction: 'Bullish',
        couponKoType: '1',
        upperBarrier: '120',
        cashRebate: '5',
        principalProtection: '100',
      },
    });
    const hit = evaluateLifecycleObservation(sf, {observedPricePct: 121, date: '2026-12-10'});
    expect(hit.status).toBe('knocked_out');
    expect(hit.events[0].type).toBe('rebate');
    expect(hit.events[0].cashAmount).toBe(1_050_000);
  });

  it('AQ 每日累股到达双周结算日（第 10 个交易日）自动生成周期交割事件', () => {
    let aq = makeBasePos({
      productCode: 'AQ',
      productName: 'AQ',
      underlying: '0700.HK',
      currency: 'HKD',
      initialPrice: 400,
      strikePct: 90,
      koPct: 105,
      leveragePct: 200,
      totalPeriods: 20,
      currentPeriod: 9,
      accumulatedShares: 9_000,
      terms: {underlying: '0700.HK', sharesPerDay: '1000', settlementFrequency: 'Biweekly', normalLeveraged: 'Leveraged'},
    });
    aq = evaluateLifecycleObservation(aq, {observedPricePct: 95, date: '2026-12-02'});
    expect(aq.accumulatedShares).toBe(10_000);
    expect(aq.events.some((e) => e.type === 'aq_accrual')).toBe(true);
    expect(aq.events.some((e) => e.type === 'aq_settle')).toBe(true);
    expect(aq.nextObservationDate).toBe('2026-12-03');
  });
});
