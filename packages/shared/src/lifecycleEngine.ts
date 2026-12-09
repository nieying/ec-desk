import type {
  EquityMarket,
  LifecycleEvent,
  LifecyclePosition,
  MarketHolidayItem,
  ObservationScheduleItem,
} from './types';
import {parseUnderlyings, round2} from './workflow';

// ======================== 多市场法定节假日日历（2025–2028） ========================

const MARKET_HOLIDAYS: Record<EquityMarket, Record<string, string>> = {
  US: {
    // 2025
    '2025-01-01': '美股元旦',
    '2025-01-20': '马丁路德金纪念日',
    '2025-02-17': '美国总统日',
    '2025-04-18': '耶稣受难日',
    '2025-05-26': '美国阵亡将士纪念日',
    '2025-06-19': '美国六月节',
    '2025-07-04': '美国独立日',
    '2025-09-01': '美国劳动节',
    '2025-11-27': '美国感恩节',
    '2025-12-25': '美股圣诞节',
    // 2026
    '2026-01-01': '美股元旦',
    '2026-01-19': '马丁路德金纪念日',
    '2026-02-16': '美国总统日',
    '2026-04-03': '耶稣受难日',
    '2026-05-25': '美国阵亡将士纪念日',
    '2026-06-19': '美国六月节',
    '2026-07-03': '美国独立日补休',
    '2026-09-07': '美国劳动节',
    '2026-11-26': '美国感恩节',
    '2026-12-25': '美股圣诞节',
    // 2027
    '2027-01-01': '美股元旦',
    '2027-01-18': '马丁路德金纪念日',
    '2027-02-15': '美国总统日',
    '2027-03-26': '耶稣受难日',
    '2027-05-31': '美国阵亡将士纪念日',
    '2027-06-18': '美国六月节补休',
    '2027-07-05': '美国独立日补休',
    '2027-09-06': '美国劳动节',
    '2027-11-25': '美国感恩节',
    '2027-12-24': '美股圣诞节补休',
    // 2028
    '2028-01-01': '美股元旦',
    '2028-01-17': '马丁路德金纪念日',
    '2028-02-21': '美国总统日',
    '2028-04-14': '耶稣受难日',
    '2028-05-29': '美国阵亡将士纪念日',
    '2028-06-19': '美国六月节',
    '2028-07-04': '美国独立日',
    '2028-09-04': '美国劳动节',
    '2028-11-23': '美国感恩节',
    '2028-12-25': '美股圣诞节',
  },
  HK: {
    // 2025
    '2025-01-01': '港股元旦',
    '2025-01-29': '香港农历新年',
    '2025-01-30': '香港农历新年',
    '2025-01-31': '香港农历新年',
    '2025-04-04': '香港清明节',
    '2025-04-18': '香港耶稣受难日',
    '2025-04-21': '香港复活节星期一',
    '2025-05-01': '香港劳动节',
    '2025-05-05': '香港佛诞',
    '2025-07-01': '香港特别行政区成立纪念日',
    '2025-10-01': '香港国庆日',
    '2025-10-07': '香港中秋节翌日',
    '2025-10-29': '香港重阳节',
    '2025-12-25': '港股圣诞节',
    '2025-12-26': '港股圣诞节翌日',
    // 2026
    '2026-01-01': '港股元旦',
    '2026-02-17': '香港农历新年',
    '2026-02-18': '香港农历新年',
    '2026-02-19': '香港农历新年',
    '2026-04-03': '香港耶稣受难日',
    '2026-04-06': '香港清明/复活节补休',
    '2026-04-07': '香港清明节补休',
    '2026-05-01': '香港劳动节',
    '2026-05-25': '香港佛诞翌日',
    '2026-06-19': '香港端午节',
    '2026-07-01': '香港特别行政区成立纪念日',
    '2026-09-26': '香港中秋节翌日',
    '2026-10-01': '香港国庆日',
    '2026-10-19': '香港重阳节翌日',
    '2026-12-25': '港股圣诞节',
    // 2027
    '2027-01-01': '港股元旦',
    '2027-02-08': '香港农历新年',
    '2027-02-09': '香港农历新年',
    '2027-03-26': '香港耶稣受难日',
    '2027-03-29': '香港复活节星期一',
    '2027-04-05': '香港清明节',
    '2027-05-13': '香港佛诞',
    '2027-06-09': '香港端午节',
    '2027-07-01': '香港回归纪念日',
    '2027-09-16': '香港中秋节翌日',
    '2027-10-01': '香港国庆日',
    '2027-10-08': '香港重阳节',
    '2027-12-27': '港股圣诞节补休',
    // 2028
    '2028-01-26': '香港农历新年',
    '2028-01-27': '香港农历新年',
    '2028-01-28': '香港农历新年',
    '2028-04-04': '香港清明节',
    '2028-04-14': '香港耶稣受难日',
    '2028-04-17': '香港复活节星期一',
    '2028-05-01': '香港劳动节',
    '2028-05-02': '香港佛诞',
    '2028-10-02': '香港国庆日补休',
    '2028-12-25': '港股圣诞节',
    '2028-12-26': '港股圣诞节翌日',
  },
  CN: {
    '2026-01-01': 'A股元旦',
    '2026-02-16': 'A股春节假期',
    '2026-02-17': 'A股春节假期',
    '2026-02-18': 'A股春节假期',
    '2026-02-19': 'A股春节假期',
    '2026-02-20': 'A股春节假期',
    '2026-04-06': 'A股清明节',
    '2026-05-01': 'A股劳动节',
    '2026-05-04': 'A股劳动节调休',
    '2026-05-05': 'A股劳动节调休',
    '2026-06-19': 'A股端午节',
    '2026-09-25': 'A股中秋节',
    '2026-10-01': 'A股国庆节',
    '2026-10-02': 'A股国庆节',
    '2026-10-05': 'A股国庆节',
    '2026-10-06': 'A股国庆节',
    '2026-10-07': 'A股国庆节',
    '2027-01-01': 'A股元旦',
    '2027-02-08': 'A股春节假期',
    '2027-02-09': 'A股春节假期',
    '2027-02-10': 'A股春节假期',
    '2027-02-11': 'A股春节假期',
    '2027-02-12': 'A股春节假期',
    '2027-04-05': 'A股清明节',
    '2027-05-03': 'A股劳动节',
    '2027-10-01': 'A股国庆节',
    '2027-10-04': 'A股国庆节',
    '2027-10-05': 'A股国庆节',
  },
  JP: {
    '2026-01-01': '日股元旦',
    '2026-01-02': '日本新年休市',
    '2026-01-12': '日本成人之日',
    '2026-02-11': '日本建国纪念日',
    '2026-02-23': '日本天皇诞辰',
    '2026-03-20': '日本春分日',
    '2026-04-29': '日本昭和之日',
    '2026-05-04': '日本绿之日',
    '2026-05-05': '日本儿童节',
    '2026-05-06': '日本黄金周补休',
    '2026-07-20': '日本海之日',
    '2026-08-11': '日本山之日',
    '2026-09-21': '日本敬老日',
    '2026-09-22': '日本国民休假日',
    '2026-09-23': '日本秋分日',
    '2026-10-12': '日本体育日',
    '2026-11-03': '日本文化日',
    '2026-11-23': '日本勤劳感谢日',
    '2026-12-31': '日本年末休市',
    '2027-01-01': '日股元旦',
    '2027-01-04': '日本新年休市',
    '2027-02-11': '日本建国纪念日',
    '2027-05-03': '日本宪法纪念日',
    '2027-05-04': '日本绿之日',
    '2027-05-05': '日本儿童节',
  },
  EU: {
    '2026-01-01': '欧股元旦',
    '2026-04-03': '欧股耶稣受难日',
    '2026-04-06': '欧股复活节星期一',
    '2026-05-01': '欧股劳动节',
    '2026-12-25': '欧股圣诞节',
    '2026-12-26': '欧股节礼日',
    '2027-01-01': '欧股元旦',
    '2027-03-26': '欧股耶稣受难日',
    '2027-03-29': '欧股复活节星期一',
    '2027-05-03': '欧股银行假日',
    '2027-12-27': '欧股圣诞节补休',
  },
  OTHER: {
    '2026-01-01': '元旦休市',
    '2026-12-25': '圣诞节休市',
    '2027-01-01': '元旦休市',
  },
};

function parseIsoDate(dateStr: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || '').trim());
  if (!m) return new Date(Date.UTC(2026, 11, 2));
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysIso(dateStr: string, days: number): string {
  const d = parseIsoDate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return formatIsoDate(d);
}

export function addMonthsIso(dateStr: string, months: number): string {
  const d = parseIsoDate(dateStr);
  const origDay = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const maxDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(origDay, maxDay));
  return formatIsoDate(d);
}

export function diffDaysIso(fromStr: string, toStr: string): number {
  const a = parseIsoDate(fromStr).getTime();
  const b = parseIsoDate(toStr).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function isTradingDay(
  dateStr: string,
  markets: EquityMarket[],
): {isTradingDay: boolean; reasons: string[]} {
  const d = parseIsoDate(dateStr);
  const dow = d.getUTCDay();
  const reasons: string[] = [];
  if (dow === 0) reasons.push('周日休市');
  else if (dow === 6) reasons.push('周六休市');

  const uniqMarkets: EquityMarket[] = markets.length ? Array.from(new Set(markets)) : ['US'];
  for (const m of uniqMarkets) {
    const hName = MARKET_HOLIDAYS[m]?.[dateStr];
    if (hName && !reasons.includes(hName)) {
      reasons.push(hName);
    }
  }
  return {isTradingDay: reasons.length === 0, reasons};
}

/**
 * Following Business Day Convention：
 * 若原定日期落在周末或任意挂钩标的所属交易所法定节假日，自动顺延至下一个共同交易日，并返回跳过的具体节假日原因。
 */
export function adjustToNextTradingDay(
  dateStr: string,
  markets: EquityMarket[],
): {
  scheduledDate: string;
  adjustedDate: string;
  shiftedDays: number;
  shiftedReason?: string;
} {
  let cursor = dateStr;
  const skippedReasons: string[] = [];
  let guard = 0;

  while (guard < 20) {
    const check = isTradingDay(cursor, markets);
    if (check.isTradingDay) break;
    for (const r of check.reasons) {
      if (!skippedReasons.includes(r)) skippedReasons.push(r);
    }
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }

  const shiftedDays = diffDaysIso(dateStr, cursor);
  const shiftedReason =
    shiftedDays > 0
      ? `原定 ${dateStr} 遇${skippedReasons.join(' / ')}，顺延 ${shiftedDays} 天至 ${cursor}`
      : undefined;

  return {scheduledDate: dateStr, adjustedDate: cursor, shiftedDays, shiftedReason};
}

export function nextTradingDayAfter(dateStr: string, markets: EquityMarket[]): string {
  return adjustToNextTradingDay(addDaysIso(dateStr, 1), markets).adjustedDate;
}

export function getHolidaysForMarkets(markets: EquityMarket[], year?: number): MarketHolidayItem[] {
  const uniq: EquityMarket[] = markets.length ? Array.from(new Set(markets)) : ['US'];
  const list: MarketHolidayItem[] = [];
  for (const m of uniq) {
    const dict = MARKET_HOLIDAYS[m] || {};
    for (const [date, name] of Object.entries(dict)) {
      if (!year || date.startsWith(`${year}-`)) {
        list.push({date, market: m, name});
      }
    }
  }
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

export function extractPositionMarkets(underlying: string): EquityMarket[] {
  const parsed = parseUnderlyings(underlying);
  const markets = Array.from(new Set(parsed.map((p) => p.market)));
  return markets.length ? markets : ['US'];
}

export interface DefaultOrderDates {
  tradeDate: string;
  issueDate: string;
  finalValuationDate: string;
  maturityDate: string;
}

/**
 * 按结构化票据市场惯例 + 标的交易所节假日日历自动推算关键交易日期：
 * - tradeDate: 默认取传入值或当日（遇休市自动顺延下一交易日）
 * - issueDate: 默认取 tradeDate + 7 天（约 T+5 交易日）并顺延至交易日
 * - finalValuationDate: issueDate + tenor 个月并顺延至交易日
 * - maturityDate: finalValuationDate + 3 天（约 T+2 结算）并顺延至交易日
 */
export function computeDefaultOrderDates(options: {
  underlying?: string;
  tenor?: string;
  tradeDate?: string;
  issueDate?: string;
  today?: string;
}): DefaultOrderDates {
  const markets = extractPositionMarkets(options.underlying || 'NVDA.US');
  const rawToday = options.today || new Date().toISOString().slice(0, 10);
  const rawTrade = options.tradeDate?.trim() || rawToday;
  const tradeDate = adjustToNextTradingDay(rawTrade, markets).adjustedDate;

  const rawIssue = options.issueDate?.trim() || addDaysIso(tradeDate, 7);
  const issueDate = adjustToNextTradingDay(rawIssue, markets).adjustedDate;

  const tenorStr = String(options.tenor || '6').trim().toLowerCase();
  const num = Number(tenorStr.replace(/[^0-9.]/g, '')) || 6;
  const tenorMonths = tenorStr.endsWith('y') ? Math.max(1, Math.round(num * 12)) : Math.max(1, Math.round(num));

  const rawFinalVal = addMonthsIso(issueDate, tenorMonths);
  const finalValuationDate = adjustToNextTradingDay(rawFinalVal, markets).adjustedDate;

  const rawMaturity = addDaysIso(finalValuationDate, 3);
  const maturityDate = adjustToNextTradingDay(rawMaturity, markets).adjustedDate;

  return {tradeDate, issueDate, finalValuationDate, maturityDate};
}

// ======================== 存续观察日历生成器 ========================

export function generateObservationSchedule(
  pos: LifecyclePosition,
  asOfDate = '2026-12-02',
): ObservationScheduleItem[] {
  const markets = extractPositionMarkets(pos.underlying);
  const total = Math.max(1, pos.totalPeriods || 6);
  const isDailyAqDq = pos.productCode === 'AQ' || pos.productCode === 'DQ';
  const freqMonths = Math.max(
    1,
    Number(String(pos.terms?.observationFrequency || pos.terms?.couponPaymentFrequency || '1').replace(/\D/g, '')) || 1,
  );
  const settleEveryDays = String(pos.terms?.settlementFrequency || 'Biweekly').toLowerCase().includes('month')
    ? 20
    : 10;

  // 推算起息基准日
  let anchorStart = pos.terms?.issueDate;
  if (!anchorStart) {
    if (pos.events.length > 0 && pos.events[0].date) {
      anchorStart = isDailyAqDq
        ? addDaysIso(pos.events[0].date, -1)
        : addMonthsIso(pos.events[0].date, -freqMonths);
    } else if (pos.nextObservationDate && /^\d{4}-\d{2}-\d{2}$/.test(pos.nextObservationDate)) {
      anchorStart = isDailyAqDq
        ? addDaysIso(pos.nextObservationDate, -1)
        : addMonthsIso(pos.nextObservationDate, -(pos.currentPeriod + 1) * freqMonths);
    } else {
      anchorStart = '2026-11-02';
    }
  }

  // 把已有事件按期次/日期做索引
  const periodEvents = pos.events.filter((e) => e.type !== 'initial_fixing');
  const stepdown = pos.koStepdownPct ?? 0;
  const official = new Map<number, {scheduledDate?: string; adjustedDate: string; koPct?: number; note?: string}>();
  try {
    const overrides = JSON.parse(pos.terms?.officialSchedule || '[]');
    if (Array.isArray(overrides)) {
      for (const item of overrides) {
        if (item && Number.isInteger(Number(item.period)) && /^\d{4}-\d{2}-\d{2}$/.test(item.adjustedDate)) {
          official.set(Number(item.period), item);
        }
      }
    }
  } catch {
    // Older positions may not have a usable calendar override.
  }

  const schedule: ObservationScheduleItem[] = [];
  let aqCursor = anchorStart;

  // AQ / DQ 日历最多渲染前 30 个交易日（或全部当 total <= 30），防止 240 期页面过重
  const displayPeriods = isDailyAqDq ? Math.min(total, Math.max(20, pos.currentPeriod + 10)) : total;

  for (let p = 1; p <= displayPeriods; p++) {
    let rawDate: string;
    if (isDailyAqDq) {
      rawDate = addDaysIso(aqCursor, 1);
    } else {
      rawDate = addMonthsIso(anchorStart, p * freqMonths);
    }
    const generated = adjustToNextTradingDay(rawDate, markets);
    const override = official.get(p);
    const scheduledDate = override?.scheduledDate || generated.scheduledDate;
    const adjustedDate = override?.adjustedDate || generated.adjustedDate;
    const shiftedDays = override
      ? Math.round((Date.parse(adjustedDate) - Date.parse(scheduledDate)) / 86_400_000)
      : generated.shiftedDays;
    if (isDailyAqDq) {
      aqCursor = adjustedDate;
    }

    const effectiveKoPct =
      override?.koPct != null && Number.isFinite(Number(override.koPct))
        ? Number(override.koPct)
        : pos.koPct != null
        ? isDailyAqDq
          ? pos.koPct
          : round2(pos.koPct - Math.max(0, p - 1) * stepdown)
        : undefined;
    const inGuaranteed = p <= (pos.guaranteedPeriods || 0);
    const isFinal = p === total;
    const isSettlementDay = isDailyAqDq ? p % settleEveryDays === 0 || isFinal : true;

    const matchedEv = periodEvents.find((event) => event.date === adjustedDate) ?? periodEvents[p - 1];
    let status: ObservationScheduleItem['status'] = 'upcoming';
    if (p <= pos.currentPeriod) {
      status = 'completed';
    } else if (pos.status !== 'active') {
      status = 'terminated';
    } else if (adjustedDate <= asOfDate) {
      status = 'due';
    }

    schedule.push({
      period: p,
      scheduledDate,
      adjustedDate,
      shiftedDays,
      shiftedReason: override ? override.note || (shiftedDays ? '官方观察日历' : undefined) : generated.shiftedReason,
      effectiveKoPct,
      inGuaranteed,
      isSettlementDay,
      isFinal,
      status,
      eventSummary: matchedEv?.summary,
      observedPrice: matchedEv?.observedPrice,
    });
  }

  return schedule;
}

// ======================== 全产品存续事件推演引擎（增强版） ========================

export interface ObservationContext {
  /** 最差标的收盘相对期初表现（%），例如 98.5 表示 98.5% */
  observedPricePct: number;
  /** 观察日（YYYY-MM-DD），若遇周末/法定节假日会自动顺延至下一交易日 */
  date: string;
  /** 若由行情引擎自动评估，记录最差标的代码和实时价 */
  worstUnderlyingSymbol?: string;
  worstUnderlyingSpot?: number;
  /** Period End Memory 模式下，本期内曾触及的最高相对表现（%） */
  periodHighPct?: number;
  /** 是否计算代理人已官方确认（行情自动巡检默认为待官方复核，计算代理人提交为 true） */
  verifiedByCalcAgent?: boolean;
  /** 业务已锁定的官方日历；不能再按本地节假日顺延或自行重算敲出线。 */
  officialSlot?: Pick<ObservationScheduleItem, 'adjustedDate' | 'effectiveKoPct'>;
}

export function evaluateLifecycleObservation(
  pos: LifecyclePosition,
  ctx: ObservationContext,
): LifecyclePosition {
  if (pos.status !== 'active') {
    throw new Error('该持仓已结束存续，不可继续记录观察事件');
  }

  const markets = extractPositionMarkets(pos.underlying);
  const adj = adjustToNextTradingDay(ctx.date, markets);
  const obsDate = ctx.officialSlot?.adjustedDate ?? adj.adjustedDate;
  const shiftNote = !ctx.officialSlot && adj.shiftedDays > 0 ? `（${adj.shiftedReason}）` : '';
  const worstTag = ctx.worstUnderlyingSymbol
    ? ` [最差标的 ${ctx.worstUnderlyingSymbol}${ctx.worstUnderlyingSpot != null ? ` @ ${ctx.worstUnderlyingSpot}` : ''}]`
    : '';
  const verified = ctx.verifiedByCalcAgent ?? true;

  const observedPricePct = round2(ctx.observedPricePct);
  const nextPeriod = pos.currentPeriod + 1;
  const isFinal = nextPeriod >= pos.totalPeriods;
  const stepdown = pos.koStepdownPct ?? 0;
  const effectiveKoPct = ctx.officialSlot?.effectiveKoPct ??
    (pos.koPct != null ? round2(pos.koPct - Math.max(0, nextPeriod - 1) * stepdown) : undefined);
  const inGuaranteed = nextPeriod <= (pos.guaranteedPeriods || 0);
  const events = [...pos.events];

  const makeEvent = (
    type: LifecycleEvent['type'],
    summary: string,
    cashAmount: number,
    sharesCount?: number,
  ): LifecycleEvent => ({
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: obsDate,
    type,
    observedPrice: observedPricePct,
    summary: `${summary}${worstTag}${shiftNote}`,
    cashAmount: round2(cashAmount),
    sharesCount,
    verifiedByCalcAgent: verified,
  });

  const calcNextObsDate = (ended: boolean): string => {
    if (ended) return '已结束';
    if (ctx.officialSlot) {
      const next = generateObservationSchedule(pos, obsDate).find((item) => item.period === nextPeriod + 1);
      if (next) return next.adjustedDate;
    }
    const isDaily = pos.productCode === 'AQ' || pos.productCode === 'DQ';
    if (isDaily) return nextTradingDayAfter(obsDate, markets);
    const freqM = Math.max(
      1,
      Number(String(pos.terms?.observationFrequency || pos.terms?.couponPaymentFrequency || '1').replace(/\D/g, '')) || 1,
    );
    return adjustToNextTradingDay(addMonthsIso(obsDate, freqM), markets).adjustedDate;
  };

  // ==================== 1. AQ / DQ 每日累股 + 周期交割结算 ====================
  if (pos.productCode === 'AQ' || pos.productCode === 'DQ') {
    const isAq = pos.productCode === 'AQ';
    const koHit =
      effectiveKoPct != null && (isAq ? observedPricePct >= effectiveKoPct : observedPricePct <= effectiveKoPct);
    const strikePrice = round2(pos.initialPrice * (pos.strikePct / 100));
    const settleEveryDays = String(pos.terms?.settlementFrequency || 'Biweekly')
      .toLowerCase()
      .includes('month')
      ? 20
      : 10;

    if (koHit) {
      const settleCash = round2(pos.accumulatedShares * strikePrice);
      events.push(
        makeEvent(
          'ko',
          `${pos.productCode} 触及敲出线 ${effectiveKoPct}%（观察 ${observedPricePct}%），当日停止累股，已累 ${pos.accumulatedShares.toLocaleString()} 股按执行价结算（交割金额 ${settleCash.toLocaleString()} ${pos.currency}）`,
          settleCash,
          pos.accumulatedShares,
        ),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        status: 'knocked_out',
        nextObservationDate: '已结束',
        events,
      };
    }

    const baseShares = Number(pos.terms?.sharesPerDay || 1000);
    const isLeveraged = String(pos.terms?.normalLeveraged || 'Leveraged') !== 'Normal';
    const lev = isLeveraged ? (pos.leveragePct ?? 200) / 100 : 1;
    const unfavorable = isAq ? observedPricePct < pos.strikePct : observedPricePct > pos.strikePct;
    const todayShares = unfavorable ? Math.round(baseShares * lev) : baseShares;
    const newTotal = pos.accumulatedShares + todayShares;

    events.push(
      makeEvent(
        'aq_accrual',
        `第 ${nextPeriod} 个交易日观察 ${observedPricePct}%（${unfavorable ? `不利日按 ${lev}x 杠杆` : '正常 1x'}），${isAq ? '买入' : '卖出'} +${todayShares.toLocaleString()} 股（累计 ${newTotal.toLocaleString()} 股）`,
        0,
        todayShares,
      ),
    );

    if (nextPeriod % settleEveryDays === 0 || isFinal) {
      const settleCash = round2(newTotal * strikePrice);
      events.push(
        makeEvent(
          'aq_settle',
          `${isFinal ? '到期最终' : '周期'}交割结算：交割累计 ${newTotal.toLocaleString()} 股，按执行价 ${pos.strikePct}% 结算金额 ${settleCash.toLocaleString()} ${pos.currency}`,
          settleCash,
          newTotal,
        ),
      );
    }

    return {
      ...pos,
      currentPeriod: nextPeriod,
      accumulatedShares: newTotal,
      status: isFinal ? 'matured_par' : 'active',
      nextObservationDate: calcNextObsDate(isFinal),
      events,
    };
  }

  // ==================== 2. Sharkfin 鲨鱼鳍 ====================
  if (pos.productCode === 'SHARKFIN') {
    const direction = String(pos.terms?.direction || 'Bullish');
    const isAmerican = String(pos.terms?.couponKoType || '1') === '1' || String(pos.terms?.exercise || '1') === '1';
    const upper = Number(pos.terms?.upperBarrier || 120);
    const lower = Number(pos.terms?.lowerBarrier || 80);
    const rebatePct = Number(pos.terms?.cashRebate || 5);
    const partPct = Number(pos.terms?.participationRate || 100);
    const protectPct = Number(pos.terms?.principalProtection || 100);
    const floorPct = String(pos.terms?.minimumReturn || 'No') === 'Yes' ? Number(pos.terms?.floorCoupon || 2) : 0;

    const hitUpper = (direction === 'Bullish' || direction === 'TwinWin') && observedPricePct >= upper;
    const hitLower = (direction === 'Bearish' || direction === 'TwinWin') && observedPricePct <= lower;
    const touched = hitUpper || hitLower;

    if (isAmerican && touched) {
      const payout = round2(pos.notional * ((protectPct + rebatePct) / 100));
      events.push(
        makeEvent(
          'rebate',
          `American 鲨鱼鳍触及障碍（观察 ${observedPricePct}%），提前锁定本金保障 ${protectPct}% + 现金返还 ${rebatePct}%，兑付 ${payout.toLocaleString()}`,
          payout,
        ),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        paidCouponAmount: round2(pos.paidCouponAmount + pos.notional * (rebatePct / 100)),
        status: 'knocked_out',
        nextObservationDate: '已结束',
        events,
      };
    }

    if (isFinal) {
      if (touched) {
        const payout = round2(pos.notional * ((protectPct + rebatePct) / 100));
        events.push(makeEvent('rebate', `到期触及障碍，兑付本金保障 + 现金返还 ${payout.toLocaleString()}`, payout));
        return {...pos, currentPeriod: nextPeriod, status: 'matured_par', nextObservationDate: '已结束', events};
      }
      let gainPct = 0;
      if (direction === 'Bullish' && observedPricePct > pos.strikePct) {
        gainPct = ((observedPricePct - pos.strikePct) / 100) * partPct;
      } else if (direction === 'Bearish' && observedPricePct < pos.strikePct) {
        gainPct = ((pos.strikePct - observedPricePct) / 100) * partPct;
      } else if (direction === 'TwinWin') {
        gainPct = (Math.abs(observedPricePct - pos.strikePct) / 100) * partPct;
      }
      const finalCouponPct = Math.max(floorPct, gainPct);
      const payout = round2(pos.notional * ((protectPct + finalCouponPct) / 100));
      events.push(
        makeEvent(
          'mature_par',
          `鲨鱼鳍到期结算：参与收益 ${round2(finalCouponPct)}%，本金保障 ${protectPct}%，合计兑付 ${payout.toLocaleString()}`,
          payout,
        ),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        paidCouponAmount: round2(pos.paidCouponAmount + pos.notional * (finalCouponPct / 100)),
        status: 'matured_par',
        nextObservationDate: '已结束',
        events,
      };
    }

    events.push(makeEvent('observation', `第 ${nextPeriod} 期观察 ${observedPricePct}%，未触及障碍继续持有`, 0));
    return {...pos, currentPeriod: nextPeriod, nextObservationDate: calcNextObsDate(false), events};
  }

  // ==================== 3. BEN / DCN（无逐期票息、无敲出，仅 AKI/EKI 与到期红利/接股） ====================
  if (pos.productCode === 'BEN' || pos.productCode === 'DCN') {
    let kiTriggered = pos.kiTriggered;
    if (pos.kiType === 'AKI' && pos.kiPct != null && observedPricePct < pos.kiPct && !kiTriggered) {
      kiTriggered = true;
      events.push(makeEvent('ki', `AKI 跌破敲入线 ${pos.kiPct}%（观察 ${observedPricePct}%），敲入标记改为是`, 0));
    } else if (pos.kiType === 'EKI' && isFinal && pos.kiPct != null && observedPricePct < pos.kiPct) {
      kiTriggered = true;
      events.push(makeEvent('ki', `EKI 到期跌破敲入线 ${pos.kiPct}%（到期 ${observedPricePct}%），触发敲入`, 0));
    }

    if (isFinal) {
      const bonusPct = Number(pos.terms?.bonus || pos.couponRatePa || 8);
      if (pos.kiType === 'NONE') {
        if (observedPricePct < pos.strikePct) {
          const shares = Math.floor(pos.notional / (pos.initialPrice * (pos.strikePct / 100)));
          events.push(makeEvent('mature_shares', `到期低于执行价 ${pos.strikePct}%，红利不付，接股 ${shares.toLocaleString()} 股`, 0, shares));
          return {...pos, currentPeriod: nextPeriod, kiTriggered, status: 'matured_shares', nextObservationDate: '已结束', events};
        }
        const payout = round2(pos.notional * (1 + bonusPct / 100));
        events.push(makeEvent('mature_par', `到期不低于执行价，兑付本金 + 红利 ${bonusPct}% = ${payout.toLocaleString()}`, payout));
        return {...pos, currentPeriod: nextPeriod, kiTriggered, paidCouponAmount: round2(pos.notional * (bonusPct / 100)), status: 'matured_par', nextObservationDate: '已结束', events};
      }
      if (!kiTriggered) {
        const payout = round2(pos.notional * (1 + bonusPct / 100));
        events.push(makeEvent('mature_par', `未敲入到期，兑付本金 + 红利 ${bonusPct}% = ${payout.toLocaleString()}`, payout));
        return {...pos, currentPeriod: nextPeriod, kiTriggered, paidCouponAmount: round2(pos.notional * (bonusPct / 100)), status: 'matured_par', nextObservationDate: '已结束', events};
      }
      if (observedPricePct < pos.strikePct) {
        const shares = Math.floor(pos.notional / (pos.initialPrice * (pos.strikePct / 100)));
        events.push(makeEvent('mature_shares', `已敲入且到期低于执行价 ${pos.strikePct}%，红利不付，接股 ${shares.toLocaleString()} 股`, 0, shares));
        return {...pos, currentPeriod: nextPeriod, kiTriggered, status: 'matured_shares', nextObservationDate: '已结束', events};
      }
      events.push(makeEvent('mature_par', `已敲入但到期不低于执行价 ${pos.strikePct}%，仅返还本金 ${pos.notional.toLocaleString()}（红利不付）`, pos.notional));
      return {...pos, currentPeriod: nextPeriod, kiTriggered, status: 'matured_par', nextObservationDate: '已结束', events};
    }

    events.push(makeEvent('observation', `第 ${nextPeriod} 期监测 ${observedPricePct}%（${kiTriggered ? '已敲入' : '未敲入'}），持有至到期`, 0));
    return {...pos, currentPeriod: nextPeriod, kiTriggered, nextObservationDate: calcNextObsDate(false), events};
  }

  // ==================== 4. 通用敲入判定（AKI / EKI） ====================
  let kiTriggered = pos.kiTriggered;
  if (pos.kiType === 'AKI' && pos.kiPct != null && observedPricePct < pos.kiPct && !kiTriggered) {
    kiTriggered = true;
    events.push(makeEvent('ki', `AKI 跌破敲入线 ${pos.kiPct}%（观察值 ${observedPricePct}%），敲入标记改为是`, 0));
  } else if (pos.kiType === 'EKI' && isFinal && pos.kiPct != null && observedPricePct < pos.kiPct) {
    kiTriggered = true;
    events.push(makeEvent('ki', `EKI 到期跌破敲入线 ${pos.kiPct}%（到期值 ${observedPricePct}%），触发敲入`, 0));
  }

  const freqMonths = Math.max(
    1,
    Number(String(pos.terms?.observationFrequency || pos.terms?.couponPaymentFrequency || '1').replace(/\D/g, '')) || 1,
  );
  const periodCoupon =
    pos.couponRatePa != null ? round2(pos.notional * (pos.couponRatePa / 100) * (freqMonths / 12)) : 0;

  // 支持 Period End Memory（期内最高曾触及敲出线也算敲出）
  const isMemoryKo = String(pos.terms?.koType || '').includes('Memory');
  const koCheckLevel = isMemoryKo && ctx.periodHighPct != null ? Math.max(observedPricePct, ctx.periodHighPct) : observedPricePct;

  // ==================== 5. Step-down SCN 雪球 ====================
  if (pos.productCode === 'STEP_SCN') {
    let accrued = pos.accruedCouponAmount;
    if (!kiTriggered) {
      accrued = round2(accrued + periodCoupon);
    }
    if (!inGuaranteed && effectiveKoPct != null && koCheckLevel >= effectiveKoPct) {
      const totalBack = round2(pos.notional + accrued);
      events.push(
        makeEvent(
          'ko',
          `第 ${nextPeriod} 期敲出（${koCheckLevel}% >= ${effectiveKoPct}%），兑付本金与累计滚存 ${accrued.toLocaleString()}`,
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
        nextObservationDate: '已结束',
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
          nextObservationDate: '已结束',
          events,
        };
      }
      const totalBack = round2(pos.notional + accrued);
      events.push(makeEvent('mature_par', `持有到期未发生亏损，兑付本金与滚存 ${accrued.toLocaleString()}`, totalBack));
      return {
        ...pos,
        currentPeriod: nextPeriod,
        kiTriggered,
        accruedCouponAmount: accrued,
        paidCouponAmount: round2(pos.paidCouponAmount + accrued),
        status: 'matured_par',
        nextObservationDate: '已结束',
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
      nextObservationDate: calcNextObsDate(false),
      events,
    };
  }

  // ==================== 6. Phoenix 凤凰（条件票息 + Memory 补息） ====================
  if (pos.productCode === 'PHOENIX') {
    const couponBarrier = pos.couponBarrierPct ?? 85;
    let missed = pos.missedPeriods;
    let paidNow = 0;
    if (observedPricePct >= couponBarrier) {
      if (pos.couponType === 'Memory') {
        paidNow = round2(periodCoupon * (1 + missed));
        const catchupNote = missed > 0 ? `（含补发前 ${missed} 期记忆票息）` : '';
        missed = 0;
        events.push(makeEvent('coupon', `第 ${nextPeriod} 期高于票息障碍 ${couponBarrier}%，派发票息 ${paidNow.toLocaleString()}${catchupNote}`, paidNow));
      } else {
        paidNow = periodCoupon;
        events.push(makeEvent('coupon', `第 ${nextPeriod} 期高于票息障碍 ${couponBarrier}%，派发票息 ${paidNow.toLocaleString()}`, paidNow));
      }
    } else {
      if (pos.couponType === 'Memory') missed += 1;
      events.push(makeEvent('observation', `第 ${nextPeriod} 期低于票息障碍 ${couponBarrier}%，当期不派息${pos.couponType === 'Memory' ? `（累计待补 ${missed} 期）` : ''}`, 0));
    }
    const newPaid = round2(pos.paidCouponAmount + paidNow);
    if (!inGuaranteed && effectiveKoPct != null && koCheckLevel >= effectiveKoPct) {
      events.push(makeEvent('ko', `第 ${nextPeriod} 期触发敲出（${koCheckLevel}% >= ${effectiveKoPct}%），返还本金 ${pos.notional.toLocaleString()}`, pos.notional));
      return {
        ...pos,
        currentPeriod: nextPeriod,
        kiTriggered,
        missedPeriods: missed,
        paidCouponAmount: newPaid,
        status: 'knocked_out',
        nextObservationDate: '已结束',
        events,
      };
    }
    if (isFinal) {
      const shouldDeliver = (pos.kiType === 'NONE' || kiTriggered) && observedPricePct < pos.strikePct;
      if (shouldDeliver) {
        const strikePrice = pos.initialPrice * (pos.strikePct / 100);
        const shares = Math.floor(pos.notional / strikePrice);
        const residualCash = round2(pos.notional - shares * strikePrice);
        events.push(
          makeEvent(
            'mature_shares',
            `到期接股票 ${shares.toLocaleString()} 股${residualCash > 0 ? ` + 零股现金补偿 ${residualCash.toLocaleString()}` : ''}`,
            residualCash,
            shares,
          ),
        );
        return {...pos, currentPeriod: nextPeriod, kiTriggered, missedPeriods: missed, paidCouponAmount: newPaid, status: 'matured_shares', nextObservationDate: '已结束', events};
      }
      events.push(makeEvent('mature_par', `到期本金全额返还 ${pos.notional.toLocaleString()}`, pos.notional));
      return {...pos, currentPeriod: nextPeriod, kiTriggered, missedPeriods: missed, paidCouponAmount: newPaid, status: 'matured_par', nextObservationDate: '已结束', events};
    }
    return {...pos, currentPeriod: nextPeriod, kiTriggered, missedPeriods: missed, paidCouponAmount: newPaid, nextObservationDate: calcNextObsDate(false), events};
  }

  // ==================== 7. FCN / Step-down FCN / WRA / ELN / 其他标准结构化票据 ====================
  const paysPeriodicCoupon = ['FCN', 'STEP_FCN', 'WRA', 'FLOATER', 'VANILLA_BOND'].includes(pos.productCode);
  let newPaid = pos.paidCouponAmount;
  if (paysPeriodicCoupon && periodCoupon > 0) {
    newPaid = round2(newPaid + periodCoupon);
  }

  if (!inGuaranteed && effectiveKoPct != null && koCheckLevel >= effectiveKoPct) {
    const payout = round2(pos.notional + (paysPeriodicCoupon ? periodCoupon : 0));
    events.push(
      makeEvent(
        'ko',
        `第 ${nextPeriod} 期触发敲出（${koCheckLevel}% >= ${effectiveKoPct}%${isMemoryKo ? ' · Memory' : ''}），兑付本金${paysPeriodicCoupon ? '及当期票息' : ''} ${payout.toLocaleString()}`,
        payout,
      ),
    );
    return {
      ...pos,
      currentPeriod: nextPeriod,
      kiTriggered,
      paidCouponAmount: newPaid,
      status: 'knocked_out',
      nextObservationDate: '已结束',
      events,
    };
  }

  if (paysPeriodicCoupon && !isFinal) {
    events.push(
      makeEvent(
        'coupon',
        inGuaranteed
          ? `第 ${nextPeriod} 期仍在保证期内，不看敲出，支付固定票息 ${periodCoupon.toLocaleString()}`
          : `第 ${nextPeriod} 期未敲出（${observedPricePct}% < ${effectiveKoPct ?? '-'}%），支付固定票息 ${periodCoupon.toLocaleString()}`,
        periodCoupon,
      ),
    );
  } else if (!isFinal) {
    events.push(makeEvent('observation', `第 ${nextPeriod} 期观察 ${observedPricePct}%，未触发敲出，继续持有`, 0));
  }

  if (isFinal) {
    const shouldDeliver =
      (pos.productCode === 'ELN' || pos.kiType === 'NONE' || kiTriggered) && observedPricePct < pos.strikePct;
    if (shouldDeliver) {
      const strikePrice = pos.initialPrice * (pos.strikePct / 100);
      const shares = Math.floor(pos.notional / strikePrice);
      const residualCash = round2(pos.notional - shares * strikePrice);
      const finalCash = round2((paysPeriodicCoupon ? periodCoupon : 0) + residualCash);
      events.push(
        makeEvent(
          'mature_shares',
          `到期低于执行价 ${pos.strikePct}%，实物接股 ${shares.toLocaleString()} 股${paysPeriodicCoupon && periodCoupon > 0 ? ` + 末期票息 ${periodCoupon.toLocaleString()}` : ''}${residualCash > 0 ? ` + 零股现金 ${residualCash.toLocaleString()}` : ''}`,
          finalCash,
          shares,
        ),
      );
      return {
        ...pos,
        currentPeriod: nextPeriod,
        kiTriggered,
        paidCouponAmount: newPaid,
        status: 'matured_shares',
        nextObservationDate: '已结束',
        events,
      };
    }
    const payout = round2(pos.notional + (paysPeriodicCoupon ? periodCoupon : 0));
    events.push(
      makeEvent(
        'mature_par',
        `到期兑付本金${paysPeriodicCoupon && periodCoupon > 0 ? '及末期票息' : ''} ${payout.toLocaleString()}`,
        payout,
      ),
    );
    return {
      ...pos,
      currentPeriod: nextPeriod,
      kiTriggered,
      paidCouponAmount: newPaid,
      status: 'matured_par',
      nextObservationDate: '已结束',
      events,
    };
  }

  return {
    ...pos,
    currentPeriod: nextPeriod,
    kiTriggered,
    paidCouponAmount: newPaid,
    nextObservationDate: calcNextObsDate(false),
    events,
  };
}

export function simulateNextObservation(
  pos: LifecyclePosition,
  observedPricePct: number,
  date: string,
): LifecyclePosition {
  return evaluateLifecycleObservation(pos, {
    observedPricePct,
    date,
    verifiedByCalcAgent: true,
  });
}

