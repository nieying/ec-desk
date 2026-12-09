import type {
  ActiveSession,
  ContractMode,
  CustodianStatus,
  DelistReason,
  EndClient,
  EquityMarket,
  IssuerQuote,
  JoinOrder,
  LifecycleEvent,
  LifecyclePosition,
  MarketplaceListing,
  OrderBookingInput,
  OrderDocumentType,
  OrderExecutionOption,
  OrderExecutionType,
  OrderFieldChange,
  OrderPlacedByMode,
  OrderQuantityMode,
  OrderStatus,
  OrgContract,
  OrgContractInput,
  Organization,
  ParsedUnderlying,
  RfqRequest,
  SettlementType,
  Side,
  SuitabilityStatus,
  TradeOrder,
} from './types';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// ======================== 下单币种、股票市场下单方式与实物接股引擎 ========================

export const ORDER_CURRENCIES = [
  'USD',
  'HKD',
  'CNH',
  'EUR',
  'GBP',
  'SGD',
  'CHF',
  'JPY',
  'AUD',
  'CAD',
  'NZD',
] as const;

export const ORDER_EXECUTION_LIST: Array<{
  value: OrderExecutionType;
  label: string;
  enLabel: string;
}> = [
  {value: 'MARKET_PRICE', label: '市价 (Market)', enLabel: 'Market Price'},
  {value: 'LIMIT_PRICE', label: '限价 (Limit)', enLabel: 'Limit Price'},
  {value: 'MARKET_OPEN', label: '开盘价 (Open)', enLabel: 'Market Open'},
  {value: 'MARKET_CLOSE', label: '收盘价 (Close / MOC)', enLabel: 'Market Close'},
  {value: 'VWAP', label: '成交量加权均价 (VWAP)', enLabel: 'VWAP'},
  {value: 'TWAP', label: '时间加权均价 (TWAP)', enLabel: 'TWAP'},
  {value: 'APOC', label: '开盘与收盘均价 (APOC)', enLabel: 'Averaged Price of Open + Close'},
];

const MARKET_ORDER_RULES: Record<
  EquityMarket,
  {label: string; supported: OrderExecutionType[]; unsupportedReasons: Partial<Record<OrderExecutionType, string>>}
> = {
  US: {
    label: '美股 (US)',
    supported: ['MARKET_PRICE', 'LIMIT_PRICE', 'MARKET_OPEN', 'MARKET_CLOSE', 'VWAP', 'TWAP', 'APOC'],
    unsupportedReasons: {},
  },
  HK: {
    label: '港股 (HK)',
    supported: ['MARKET_PRICE', 'LIMIT_PRICE', 'MARKET_OPEN', 'MARKET_CLOSE', 'VWAP', 'TWAP'],
    unsupportedReasons: {
      APOC: '港股交易所不提供开收盘均价 (APOC) 定盘',
    },
  },
  CN: {
    label: 'A股 / 陆股通 (CN)',
    supported: ['MARKET_PRICE', 'LIMIT_PRICE', 'MARKET_CLOSE', 'VWAP', 'TWAP'],
    unsupportedReasons: {
      MARKET_OPEN: 'A股集合竞价流动性受限，发行商通常不接开盘价定盘',
      APOC: 'A股不支持开收盘均价 (APOC)',
    },
  },
  JP: {
    label: '日股 (JP)',
    supported: ['MARKET_PRICE', 'LIMIT_PRICE', 'MARKET_OPEN', 'MARKET_CLOSE', 'VWAP'],
    unsupportedReasons: {
      TWAP: '日股对冲台常规仅支持市价/限价/开收盘/VWAP',
      APOC: '日股不支持开收盘均价 (APOC)',
    },
  },
  EU: {
    label: '欧股 (EU)',
    supported: ['MARKET_PRICE', 'LIMIT_PRICE', 'MARKET_CLOSE', 'VWAP', 'TWAP', 'APOC'],
    unsupportedReasons: {
      MARKET_OPEN: '欧股主用收盘竞价或 VWAP 定盘，暂不开放开盘价',
    },
  },
  OTHER: {
    label: '其他市场',
    supported: ['MARKET_PRICE', 'LIMIT_PRICE', 'MARKET_CLOSE', 'VWAP'],
    unsupportedReasons: {
      MARKET_OPEN: '该市场仅支持常规市价/限价/收盘价/VWAP',
      TWAP: '该市场暂不支持 TWAP',
      APOC: '该市场暂不支持 APOC',
    },
  },
};

const REFERENCE_SPOT_MAP: Record<string, number> = {
  'NVDA.US': 138,
  'AAPL.US': 228,
  'TSLA.US': 345,
  'META.US': 590,
  'MSFT.US': 425,
  'AMZN.US': 210,
  'GOOGL.US': 178,
  'AMD.US': 142,
  '0700.HK': 415,
  '9988.HK': 88,
  '3690.HK': 168,
  '1299.HK': 62,
  '0005.HK': 72,
  '9984.JP': 9200,
  '7203.JP': 2750,
  '600519.SS': 1520,
  '000858.SZ': 145,
};

export function parseUnderlyingTicker(raw: string): ParsedUnderlying {
  const cleaned = raw.trim().toUpperCase();
  const code = cleaned || 'NVDA.US';
  let market: EquityMarket = 'US';
  let quoteCurrency = 'USD';

  if (code.endsWith('.HK') || /^\d{4,5}$/.test(code)) {
    market = 'HK';
    quoteCurrency = 'HKD';
  } else if (code.endsWith('.SS') || code.endsWith('.SH') || code.endsWith('.SZ')) {
    market = 'CN';
    quoteCurrency = 'CNH';
  } else if (code.endsWith('.JP') || code.endsWith('.T')) {
    market = 'JP';
    quoteCurrency = 'JPY';
  } else if (
    code.endsWith('.EU') ||
    code.endsWith('.PA') ||
    code.endsWith('.DE') ||
    code.endsWith('.AS')
  ) {
    market = 'EU';
    quoteCurrency = 'EUR';
  } else if (code.endsWith('.L') || code.endsWith('.LN')) {
    market = 'EU';
    quoteCurrency = 'GBP';
  } else if (code.endsWith('.SW') || code.endsWith('.CH')) {
    market = 'EU';
    quoteCurrency = 'CHF';
  } else if (code.endsWith('.SI') || code.endsWith('.SG')) {
    market = 'OTHER';
    quoteCurrency = 'SGD';
  } else if (code.endsWith('.US') || /^[A-Z]{1,6}$/.test(code)) {
    market = 'US';
    quoteCurrency = 'USD';
  } else {
    market = 'OTHER';
    quoteCurrency = 'USD';
  }

  const defaultSpotPrice =
    REFERENCE_SPOT_MAP[code] ??
    (quoteCurrency === 'HKD' ? 120 : quoteCurrency === 'JPY' ? 3000 : quoteCurrency === 'CNH' ? 100 : 150);

  return {raw: cleaned, code, market, quoteCurrency, defaultSpotPrice};
}

export function parseUnderlyings(underlyingStr: string | undefined): ParsedUnderlying[] {
  const parts = String(underlyingStr || '')
    .split(/[,，/\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return [parseUnderlyingTicker('NVDA.US')];
  const seen = new Set<string>();
  const list: ParsedUnderlying[] = [];
  for (const part of parts) {
    const parsed = parseUnderlyingTicker(part);
    if (!seen.has(parsed.code)) {
      seen.add(parsed.code);
      list.push(parsed);
    }
  }
  return list;
}

/**
 * 按标的股票所属市场（多标的跨市场取交集）计算可选的下单方式
 */
export function getAvailableOrderTypesForUnderlyings(underlyingStr: string | undefined): {
  underlyings: ParsedUnderlying[];
  markets: EquityMarket[];
  marketSummary: string;
  options: OrderExecutionOption[];
  defaultOrderType: OrderExecutionType;
} {
  const underlyings = parseUnderlyings(underlyingStr);
  const markets = Array.from(new Set(underlyings.map((u) => u.market)));
  const marketLabels = markets.map((m) => MARKET_ORDER_RULES[m].label);
  const marketSummary =
    markets.length > 1
      ? `跨市场篮子（${marketLabels.join(' + ')}，已按交易所交集过滤）`
      : marketLabels[0] || '美股 (US)';

  const options: OrderExecutionOption[] = ORDER_EXECUTION_LIST.map((item) => {
    const blockerMarket = markets.find((m) => !MARKET_ORDER_RULES[m].supported.includes(item.value));
    if (!blockerMarket) {
      return {...item, supported: true};
    }
    const reason =
      MARKET_ORDER_RULES[blockerMarket].unsupportedReasons[item.value] ||
      `${MARKET_ORDER_RULES[blockerMarket].label}不支持 ${item.label}`;
    return {...item, supported: false, disabledReason: reason};
  });

  const firstSupported = options.find((o) => o.supported)?.value ?? 'MARKET_PRICE';
  return {
    underlyings,
    markets,
    marketSummary,
    options,
    defaultOrderType: firstSupported,
  };
}

export function getOrderExecutionLabel(orderType?: OrderExecutionType): string {
  if (!orderType) return '市价 (Market)';
  return ORDER_EXECUTION_LIST.find((o) => o.value === orderType)?.label || orderType;
}

export function normalizeSettlementType(raw?: string | number | null): SettlementType {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === '0' || v === 'cash') return 'Cash';
  return 'Physical';
}

/**
 * AQ / DQ / VAN 均支持选择交割类型（实物交割 Physical vs 现金交割 Cash）
 */
export function isSettlementSelectableProduct(productCode: string): boolean {
  return ['AQ', 'DQ', 'VAN'].includes(productCode.toUpperCase());
}

/**
 * 决定下单数量输入口径（参考最大结构化票据交易与 ec-web）：
 * - AQ / DQ 实物交割：输入每日接股/累沽股数（shares_per_day）
 * - VAN 实物交割：输入总接股/行权股数（total_shares）
 * - 其他票据或现金交割：输入名义本金（notional）
 */
export function resolveOrderQuantityMode(
  productCode: string,
  settlementType?: SettlementType,
): OrderQuantityMode {
  const code = productCode.toUpperCase();
  const st = settlementType ?? (isSettlementSelectableProduct(code) ? 'Physical' : undefined);
  if ((code === 'AQ' || code === 'DQ') && st === 'Physical') {
    return 'shares_per_day';
  }
  if (code === 'VAN' && st === 'Physical') {
    return 'total_shares';
  }
  return 'notional';
}

/**
 * 实物交割接股数量 → 测算参考名义本金 & 最大名义本金
 * - AQ / DQ：
 *   - Indicative Notional = sharesPerDay × totalDays × referenceSpotPrice
 *   - Maximum Notional = leverageMultiplier × sharesPerDay × totalDays × (referenceSpotPrice × strike / 100)
 * - VAN：
 *   - Indicative / Effective Notional = totalShares × (referenceSpotPrice × strike / 100)
 */
export function calcPhysicalSharesNotional(params: {
  productCode: string;
  sharesPerDay?: number;
  totalShares?: number;
  referenceSpotPrice: number;
  strikePct?: number;
  totalDays?: number;
  tenorMonths?: number;
  normalLeveraged?: string;
  leveragePct?: number;
}): {
  indicativeNotional: number;
  maxNotional: number;
  observationDays: number;
  leverageMultiplier: number;
  effectiveStrikePrice: number;
} {
  const code = params.productCode.toUpperCase();
  const spot = Math.max(0, Number(params.referenceSpotPrice) || 0);
  const strikePct = Number(params.strikePct) > 0 ? Number(params.strikePct) : 100;
  const effectiveStrikePrice = round2(spot * (strikePct / 100));
  const tenorMonths = Math.max(1, Number(params.tenorMonths) || 6);
  const observationDays =
    Number(params.totalDays) > 0 ? Math.round(Number(params.totalDays)) : Math.round(tenorMonths * 21);

  const isLeveraged = String(params.normalLeveraged || 'Leveraged').toLowerCase() !== 'normal';
  const leverageMultiplier = isLeveraged
    ? (Number(params.leveragePct) > 0 ? Number(params.leveragePct) / 100 : 2)
    : 1;

  if (code === 'AQ' || code === 'DQ') {
    const spd = Math.max(0, Math.round(Number(params.sharesPerDay) || 0));
    const indicativeNotional = round2(spd * observationDays * spot);
    const maxNotional = round2(leverageMultiplier * spd * observationDays * effectiveStrikePrice);
    return {
      indicativeNotional,
      maxNotional,
      observationDays,
      leverageMultiplier,
      effectiveStrikePrice,
    };
  }

  // VAN Physical
  const totalShares = Math.max(0, Math.round(Number(params.totalShares) || 0));
  const indicativeNotional = round2(totalShares * effectiveStrikePrice);
  return {
    indicativeNotional,
    maxNotional: indicativeNotional,
    observationDays,
    leverageMultiplier: 1,
    effectiveStrikePrice,
  };
}

/**
 * 统一校验下单要素（前后端共用，保证绝对一致）
 */
export function validateOrderBooking(input: OrderBookingInput): {
  valid: boolean;
  error?: string;
  quantityMode: OrderQuantityMode;
  settlementType?: SettlementType;
  finalNotional: number;
  indicativeNotional?: number;
  maxNotional?: number;
  sharesPerDay?: number;
  totalShares?: number;
  limitCurrency?: string;
} {
  const currency = String(input.currency || '').trim().toUpperCase();
  if (!ORDER_CURRENCIES.includes(currency as (typeof ORDER_CURRENCIES)[number])) {
    return {
      valid: false,
      error: `不支持的下单币种：${currency || '空'}`,
      quantityMode: 'notional',
      finalNotional: 0,
    };
  }

  const orderAvailability = getAvailableOrderTypesForUnderlyings(input.underlying);
  const matchedOrderType = orderAvailability.options.find((o) => o.value === input.orderType);
  if (!matchedOrderType || !matchedOrderType.supported) {
    return {
      valid: false,
      error: matchedOrderType?.disabledReason || `当前标的（${orderAvailability.marketSummary}）不支持该下单方式`,
      quantityMode: 'notional',
      finalNotional: 0,
    };
  }

  let limitCurrency: string | undefined;
  if (input.orderType === 'LIMIT_PRICE') {
    const targetCode = String(input.limitUnderlying || '').trim().toUpperCase();
    const matchedUnderlying = orderAvailability.underlyings.find((u) => u.code === targetCode);
    if (!matchedUnderlying) {
      return {
        valid: false,
        error: '限价下单必须从挂钩标的中指定一只股票',
        quantityMode: 'notional',
        finalNotional: 0,
      };
    }
    if (!Number.isFinite(input.limitPrice) || (input.limitPrice ?? 0) <= 0) {
      return {
        valid: false,
        error: '限价下单必须填写大于 0 的限价价格',
        quantityMode: 'notional',
        finalNotional: 0,
      };
    }
    limitCurrency = matchedUnderlying.quoteCurrency;
  }

  const selectable = isSettlementSelectableProduct(input.productCode);
  const settlementType: SettlementType | undefined = selectable
    ? input.settlementType ?? normalizeSettlementType(input.terms?.settlementType)
    : undefined;
  const quantityMode = resolveOrderQuantityMode(input.productCode, settlementType);

  const primaryUnderlying = orderAvailability.underlyings[0];
  const spotPrice =
    Number(input.referenceSpotPrice) > 0
      ? Number(input.referenceSpotPrice)
      : primaryUnderlying.defaultSpotPrice;
  const strikePct = Number(String(input.terms?.strike || '100').replace('%', '')) || 100;
  const tenorMonths = Number(String(input.terms?.tenor || '6').replace(/\D/g, '')) || 6;
  const totalDays = Number(input.terms?.totalDays || 0) || undefined;
  const leveragePct = Number(String(input.terms?.leverage || '200').replace('%', '')) || 200;

  if (quantityMode === 'shares_per_day') {
    const spd = Number(input.sharesPerDay);
    if (!Number.isInteger(spd) || spd <= 0) {
      return {
        valid: false,
        error: `${input.productCode} 实物交割必须填写大于 0 的整数每日接股数量`,
        quantityMode,
        settlementType,
        finalNotional: 0,
      };
    }
    const calc = calcPhysicalSharesNotional({
      productCode: input.productCode,
      sharesPerDay: spd,
      referenceSpotPrice: spotPrice,
      strikePct,
      totalDays,
      tenorMonths,
      normalLeveraged: input.terms?.normalLeveraged,
      leveragePct,
    });
    return {
      valid: true,
      quantityMode,
      settlementType,
      sharesPerDay: spd,
      indicativeNotional: calc.indicativeNotional,
      maxNotional: calc.maxNotional,
      finalNotional: calc.maxNotional || calc.indicativeNotional,
      limitCurrency,
    };
  }

  if (quantityMode === 'total_shares') {
    const ts = Number(input.totalShares);
    if (!Number.isInteger(ts) || ts <= 0) {
      return {
        valid: false,
        error: 'VAN 实物交割必须填写大于 0 的整数总接股数量',
        quantityMode,
        settlementType,
        finalNotional: 0,
      };
    }
    const calc = calcPhysicalSharesNotional({
      productCode: input.productCode,
      totalShares: ts,
      referenceSpotPrice: spotPrice,
      strikePct,
      tenorMonths,
    });
    return {
      valid: true,
      quantityMode,
      settlementType,
      totalShares: ts,
      indicativeNotional: calc.indicativeNotional,
      maxNotional: calc.maxNotional,
      finalNotional: calc.indicativeNotional,
      limitCurrency,
    };
  }

  const finalNotional = Number(input.notional);
  if (!Number.isFinite(finalNotional) || finalNotional <= 0) {
    return {
      valid: false,
      error: '下单名义本金必须大于 0',
      quantityMode,
      settlementType,
      finalNotional: 0,
    };
  }

  if (input.denomination != null && input.denomination > 0) {
    if (finalNotional % input.denomination !== 0) {
      return {
        valid: false,
        error: `名义本金（${finalNotional.toLocaleString()}）必须能被票据面额（${input.denomination.toLocaleString()}）整除`,
        quantityMode,
        settlementType,
        finalNotional: 0,
      };
    }
  }

  return {
    valid: true,
    quantityMode,
    settlementType,
    finalNotional: round2(finalNotional),
    limitCurrency,
  };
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
 * 判断某求解项对买方而言是否“数值越高越好”
 * - 票息/红利/返现类：越高对客收益越好
 * - 票面价/发行价/执行价/费用类：越低对客买入成本或接股风险越低
 */
export function isHigherBetterSolveKey(solveKey: string): boolean {
  return ['couponPA', 'conditionalCouponPA', 'bonus', 'cashRebate', 'capCoupon', 'floorCoupon'].includes(solveKey);
}

/**
 * 在多条已释放对客报价中找出对买方最优的一条 quoteId
 */
export function getBestReleasedQuoteId(rfq: RfqRequest): string | null {
  const released = rfq.issuerQuotes.filter((q) => q.status === 'released' && q.clientPrice != null);
  if (!released.length) return null;
  const higherBetter = isHigherBetterSolveKey(rfq.solveKey);
  const sorted = [...released].sort((a, b) =>
    higherBetter ? (b.clientPrice! - a.clientPrice!) : (a.clientPrice! - b.clientPrice!),
  );
  return sorted[0]?.id ?? null;
}

/**
 * 模拟发行商内部裸价（辅助分销台快速联调多行比价与多报价释放）
 * 依据求解项、期限、执行价/敲入线与发行商定价偏移生成贴合真实市场区间的裸价
 */
export function simulateIssuerNakedQuote(
  solveKey: string,
  terms: Record<string, string>,
  issuerOrgId: string,
): number {
  const tenor = Math.max(1, Number(String(terms.tenor || '6').replace(/\D/g, '')) || 6);
  const strike = Number(String(terms.strike || '80').replace('%', '')) || 80;
  const kiType = terms.kiType || 'NONE';

  // 按发行商构造稳定的差异化偏移，便于横向对比选优
  const issuerBiasMap: Record<string, number> = {
    'org-jpm': 0.35,
    'org-gs': 0.65,
    'org-ubs': 0.15,
    'org-ms': -0.1,
  };
  let bias = issuerBiasMap[issuerOrgId];
  if (bias === undefined) {
    const hash = issuerOrgId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    bias = ((hash % 9) - 4) * 0.12;
  }

  if (['notePrice', 'issuePrice', 'bidPrice', 'offerPrice', 'userPremium'].includes(solveKey)) {
    const base = 97.6 - Math.min(2.5, tenor * 0.08);
    // 票面价越低对客越优，故偏移取反体现不同行竞争力
    return round2(Math.max(85, Math.min(99.5, base - bias * 0.45)));
  }

  if (['couponPA', 'conditionalCouponPA', 'capCoupon', 'floorCoupon'].includes(solveKey)) {
    const strikeAdj = (strike - 80) * 0.18;
    const kiAdj = kiType === 'NONE' ? -1.2 : kiType === 'AKI' ? 0.6 : 0.2;
    const tenorAdj = Math.max(-1.0, (12 - tenor) * 0.12);
    const base = 14.4 + strikeAdj + kiAdj + tenorAdj + bias;
    return round2(Math.max(4.5, Math.min(28, base)));
  }

  if (['bonus', 'cashRebate'].includes(solveKey)) {
    return round2(Math.max(3, 8.5 + bias));
  }

  if (solveKey === 'strike') {
    const base = 81.2 - bias * 0.8;
    return round2(Math.max(60, Math.min(98, base)));
  }

  if (solveKey === 'uf') {
    return round2(Math.max(0.2, 0.85 - bias * 0.2));
  }

  return round2(12.0 + bias);
}

/**
 * 买方是否可以对已释放的 RFQ 下单
 * 规则：必须存在已释放且未过期报价（如指定 quoteId 则校验该条报价）；AQ/DQ 若 koSettlementCycle === 'No' 不允许直接下单
 */
export function canBuyerOrderRfq(rfq: RfqRequest, quoteId?: string): {allowed: boolean; reason?: string} {
  const releasedQuotes = rfq.issuerQuotes.filter((q) => q.status === 'released' && q.clientPrice != null);
  if (rfq.status !== 'released' || !releasedQuotes.length) {
    return {allowed: false, reason: '当前询价尚无已释放的对客报价'};
  }
  if (quoteId && !releasedQuotes.some((q) => q.id === quoteId)) {
    return {allowed: false, reason: '所选报价未释放或已失效'};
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
    // 买方可见所有已释放给买方的对客报价（支持多家比价选优），但严禁透出裸价/UF/毛利及未释放报价
    const releasedOnly: IssuerQuote[] = rfq.issuerQuotes
      .filter((q) => q.status === 'released' && q.clientPrice != null)
      .map((q) => ({
        id: q.id,
        issuerOrgId: q.issuerOrgId,
        issuerName: q.issuerName,
        contractId: q.contractId,
        contractName: q.contractName,
        contractMode: q.contractMode,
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
      endClientId: '',
      endClientName: '（对发行商匿名）',
      custodianName: '由分销台运营协调',
      uf: 0,
      grossMargin: 0,
      ibRebateBps: 0,
      // 发行商不可见竞争对手的 Best Execution 比价快照
      bestExecutionSnapshot: undefined,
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

// ======================== 订单全流程状态机、分阶段修改、适当性与母单拆单 ========================

export interface OrderStatusMeta {
  code: OrderStatus;
  label: string;
  badgeClass: string;
  stepIndex: number; // 0: 下单审批, 1: 委托/Last Look, 2: 已成交待定盘TS, 3: TS已确认待托管, 4: 已起息入存续, -1: 异常终态
  isTerminal: boolean;
}

export const ORDER_STATUS_META: Record<OrderStatus, OrderStatusMeta> = {
  pending_approval: {code: 'pending_approval', label: '待内部审批', badgeClass: 'amber', stepIndex: 0, isTerminal: false},
  rejected_internal: {code: 'rejected_internal', label: '内部审批否决', badgeClass: 'danger', stepIndex: -1, isTerminal: true},
  pending_last_look: {code: 'pending_last_look', label: '委托执行 / Last Look', badgeClass: 'indigo', stepIndex: 1, isTerminal: false},
  repriced: {code: 'repriced', label: '重报待买方确认', badgeClass: 'amber', stepIndex: 1, isTerminal: false},
  declined_issuer: {code: 'declined_issuer', label: '发行商拒单 / 未成交', badgeClass: 'danger', stepIndex: -1, isTerminal: true},
  cancelled: {code: 'cancelled', label: '已撤单关闭', badgeClass: 'danger', stepIndex: -1, isTerminal: true},
  confirmed: {code: 'confirmed', label: '已成交 · 待定盘与 TS', badgeClass: 'teal', stepIndex: 2, isTerminal: false},
  ts_confirmed: {code: 'ts_confirmed', label: 'Final TS 已确认 · 待托管', badgeClass: 'teal', stepIndex: 3, isTerminal: false},
  settled: {code: 'settled', label: '已起息 · 进入存续', badgeClass: 'success', stepIndex: 4, isTerminal: true},
};

export function getOrderStatusMeta(status: OrderStatus): OrderStatusMeta {
  return ORDER_STATUS_META[status] || ORDER_STATUS_META.confirmed;
}

/** 订单状态码 → 中文文案；保留「pending_approval（超限额重审）」这类后缀说明 */
export function formatOrderStatusLabel(status: string): string {
  if (!status || status === '—') return status;
  const match = status.match(/^([a-z_]+)(.*)$/i);
  if (!match) return status;
  const code = match[1] as OrderStatus;
  const suffix = match[2] || '';
  const meta = ORDER_STATUS_META[code];
  if (!meta) return status;
  return `${meta.label}${suffix}`;
}

/** Modification Log 字段值展示：状态 / 下单方式 / 托管状态转中文，其余原样 */
export function formatOrderModDisplayValue(field: string, value: string): string {
  if (!value || value === '—') return value;
  if (field === 'status') return formatOrderStatusLabel(value);
  if (field === 'orderType') return getOrderExecutionLabel(value as OrderExecutionType);
  if (field === 'custodianStatus') return getCustodianStatusLabel(value as CustodianStatus);
  return value;
}

/**
 * 买方机构是否需要内部审批。
 * - orderApprovalEnabled === false：一律不审批
 * - 开启时：金额 ≥ 阈值，或 STEP_SCN，或自主下单适当性未通过
 * - mode=threshold_only：仅看金额阈值（如提前平仓）
 */
export function resolveBuyerOrderNeedsApproval(input: {
  orderApprovalEnabled?: boolean | null;
  approvalThresholdUsd?: number | null;
  finalNotional: number;
  productCode?: string;
  placedByMode?: OrderPlacedByMode;
  suitabilityStatus?: SuitabilityStatus;
  mode?: 'standard' | 'threshold_only';
}): boolean {
  if (input.orderApprovalEnabled === false) return false;
  const threshold = input.approvalThresholdUsd ?? 1_000_000;
  if (threshold > 0 && input.finalNotional >= threshold) return true;
  if (input.mode === 'threshold_only') return false;
  if (input.productCode === 'STEP_SCN') return true;
  if (input.placedByMode === 'self_directed' && input.suitabilityStatus && input.suitabilityStatus !== 'passed') {
    return true;
  }
  return false;
}

export function getCustodianStatusLabel(status?: CustodianStatus): string {
  if (status === 'sent') return '已发托管指令 · 待确认';
  if (status === 'confirmed') return '托管行已确认交割';
  return '待发送托管指令';
}

export function getOrderDocumentTypeLabel(type: OrderDocumentType): string {
  const map: Record<OrderDocumentType, string> = {
    indicative_ts: 'Indicative TS（意向条款书）',
    final_ts: 'Final Term Sheet（成交条款书）',
    client_confirm: '客户签单确认回执',
    custodian_instruction: '托管行交割指令',
    support_doc: '补充支持文档',
  };
  return map[type] || type;
}

const COMPLEX_PI_PRODUCTS = new Set(['AQ', 'DQ', 'STEP_SCN', 'VAN', 'BEN', 'DCN']);

/**
 * 适当性校验：结合终端客户 PI 资质与风险承受等级给出校验结论
 */
export function evaluateOrderSuitability(
  client: {name: string; isPI: boolean; riskLevel: string} | null | undefined,
  productCode: string,
): {status: SuitabilityStatus; note: string} {
  if (!client) {
    return {
      status: 'pending',
      note: '尚未指定终端客户，分配客户后需补做适当性校验',
    };
  }
  const needsStrictPi = COMPLEX_PI_PRODUCTS.has(productCode);
  if (!client.isPI && needsStrictPi) {
    return {
      status: 'pending',
      note: `${client.name} 非专业投资者（PI），该复杂/衍生结构需合规复核放行`,
    };
  }
  if (!client.isPI) {
    return {
      status: 'pending',
      note: `${client.name} 未标记专业投资者（PI），建议留存客户风险披露签字件`,
    };
  }
  return {
    status: 'passed',
    note: `${client.name} 为专业投资者（PI · 风险等级 ${client.riskLevel}），符合 ${productCode} 适当性要求`,
  };
}

/** 仅未成交阶段允许撤单 */
export function canCancelOrderStatus(status: OrderStatus): boolean {
  return status === 'pending_approval' || status === 'pending_last_look' || status === 'repriced';
}

export function applyOrderCancellation(order: TradeOrder, reason: string): TradeOrder {
  if (!canCancelOrderStatus(order.status)) {
    throw new Error('订单已成交或已关闭，不可直接撤单');
  }
  if (!reason.trim()) {
    throw new Error('撤单必须填写原因');
  }
  return {
    ...order,
    status: 'cancelled',
  };
}

export type OrderEditableField =
  | 'notional'
  | 'sharesPerDay'
  | 'totalShares'
  | 'denomination'
  | 'currency'
  | 'orderType'
  | 'limitUnderlying'
  | 'limitPrice'
  | 'endClientId'
  | 'custodianOrgId'
  | 'isin'
  | 'valoren'
  | 'fixingPrices'
  | 'tradeDate'
  | 'issueDate'
  | 'finalValuationDate'
  | 'maturityDate';

export type IssuerExecutionChannel = 'issuer_portal' | 'desk_proxy' | 'buyer_own_proxy' | 'issuer_api';

export interface IssuerExecutionAccess {
  allowed: boolean;
  channel?: IssuerExecutionChannel;
  reason?: string;
}

/**
 * 判定当前角色是否可以对该订单执行「发行商侧流转动作」（Last Look 成交确认 / 录入期初定盘与 Final TS / 确认起息）：
 * - issuer：始终允许（发行商门户直连）
 * - desk：始终允许（分销台通过 API / Bloomberg / 邮件代录推进）
 * - buyer：按合约分权 —— 仅允许非终端客户自助账号对「买方自有直签合约 (contractMode === 'own')」代录发行商回执；
 *          平台分销合约 (platform) 严禁买方越权代录，由分销台 Desk 或投行 API 闭环。
 */
export function canActAsIssuerExecution(
  order: Pick<TradeOrder, 'contractMode'>,
  side: Side,
  options?: {isSelfDirectedEndClient?: boolean},
): IssuerExecutionAccess {
  if (side === 'issuer') {
    return {allowed: true, channel: 'issuer_portal'};
  }
  if (side === 'desk') {
    return {allowed: true, channel: 'desk_proxy'};
  }
  if (options?.isSelfDirectedEndClient) {
    return {allowed: false, reason: '终端客户自主账号不可代录发行商成交、定盘或起息'};
  }
  if (order.contractMode === 'own') {
    return {allowed: true, channel: 'buyer_own_proxy'};
  }
  return {
    allowed: false,
    reason: '该订单走平台分销合约，需由分销台交易台（Desk）或投行通道确认，买方不可代录',
  };
}

/**
 * 分阶段、分角色可修改字段白名单：
 * - 成交前 (pending_approval / pending_last_look)：买方与分销台可改规模、限价、下单方式、币种、客户、托管行；发行商只读（走重报）
 *   注意：终端客户自主下单模式下禁止改绑 endClientId
 * - 成交后待定盘/待托管 (confirmed / ts_confirmed)：锁定价格/期限/标的/规模；
 *   买方（非自助）可补录/分配客户与托管行；若为买方自有直签合约且具备定盘权限，也可代录 ISIN/定盘/日期；
 *   发行商与分销台可录 ISIN/Valoren/期初定盘价/关键日期
 * - 已起息或终态：字段全部冻结（仅支持补传修订文档留痕）
 */
export function getEditableOrderFields(
  order: Pick<TradeOrder, 'status' | 'isSplitParent' | 'contractMode'>,
  side: Side,
  options?: {isSelfDirectedEndClient?: boolean; canConfirmTs?: boolean},
): OrderEditableField[] {
  const isSelfClient = Boolean(options?.isSelfDirectedEndClient);
  if (order.status === 'pending_approval' || order.status === 'pending_last_look') {
    if (side === 'issuer') return [];
    const fields: OrderEditableField[] = [
      'notional',
      'sharesPerDay',
      'totalShares',
      'denomination',
      'currency',
      'orderType',
      'limitUnderlying',
      'limitPrice',
      'custodianOrgId',
    ];
    if (!isSelfClient) {
      fields.push('endClientId');
    }
    return fields;
  }

  if (order.status === 'confirmed' || order.status === 'ts_confirmed') {
    if (side === 'buyer') {
      if (isSelfClient || order.isSplitParent) return ['custodianOrgId'];
      const fields: OrderEditableField[] = ['endClientId', 'custodianOrgId'];
      if (order.contractMode === 'own' && options?.canConfirmTs) {
        fields.push('isin', 'valoren', 'fixingPrices', 'tradeDate', 'issueDate', 'finalValuationDate', 'maturityDate');
      }
      return fields;
    }
    if (side === 'issuer') {
      return ['isin', 'valoren', 'fixingPrices', 'tradeDate', 'issueDate', 'finalValuationDate', 'maturityDate'];
    }
    // desk 分销台运营可维护客户分配、托管行及定盘/证券编码日期
    const fields: OrderEditableField[] = [
      'custodianOrgId',
      'isin',
      'valoren',
      'fixingPrices',
      'tradeDate',
      'issueDate',
      'finalValuationDate',
      'maturityDate',
    ];
    if (!order.isSplitParent) {
      fields.push('endClientId');
    }
    return fields;
  }

  return [];
}

export function buildOrderFieldDiffs(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  labels: Record<string, string>,
): OrderFieldChange[] {
  const changes: OrderFieldChange[] = [];
  for (const [field, label] of Object.entries(labels)) {
    const prevRaw = before[field];
    const nextRaw = after[field];
    const prevStr = prevRaw == null || prevRaw === '' ? '—' : typeof prevRaw === 'object' ? JSON.stringify(prevRaw) : String(prevRaw);
    const nextStr = nextRaw == null || nextRaw === '' ? '—' : typeof nextRaw === 'object' ? JSON.stringify(nextRaw) : String(nextRaw);
    if (prevStr !== nextStr) {
      changes.push({
        field,
        label,
        oldValue: formatOrderModDisplayValue(field, prevStr),
        newValue: formatOrderModDisplayValue(field, nextStr),
      });
    }
  }
  return changes;
}

export interface SplitAllocationItem {
  endClientId: string;
  custodianOrgId?: string;
  notional: number;
}

/**
 * 母单拆分子单校验：
 * - 仅已成交未起息（confirmed / ts_confirmed）且非已拆母单、非子单、非平仓单允许拆账
 * - 至少拆分为 2 笔子单，每笔金额 > 0
 * - 金额总和必须严格等于母单名义本金（容差 0.01）
 * - 若母单设定了单张面额 denomination，每笔子单金额需整除面额
 */
export function validateSplitAllocations(
  order: Pick<TradeOrder, 'status' | 'notional' | 'denomination' | 'isSplitParent' | 'parentOrderId' | 'direction'>,
  allocations: SplitAllocationItem[],
): {valid: boolean; error?: string} {
  if (order.status !== 'confirmed' && order.status !== 'ts_confirmed') {
    return {valid: false, error: '仅已成交且尚未起息的订单允许母单拆分子单'};
  }
  if (order.isSplitParent) {
    return {valid: false, error: '该母单已完成拆账，请直接操作各笔子单'};
  }
  if (order.parentOrderId) {
    return {valid: false, error: '子单不可再次拆分'};
  }
  if (order.direction === 'unwind') {
    return {valid: false, error: '提前平仓单不支持母单拆分'};
  }
  if (!Array.isArray(allocations) || allocations.length < 2) {
    return {valid: false, error: '母单拆账至少需要拆分至 2 笔子单'};
  }
  let sum = 0;
  for (let i = 0; i < allocations.length; i++) {
    const item = allocations[i];
    if (!item.endClientId?.trim()) {
      return {valid: false, error: `第 ${i + 1} 笔子单必须指定终端客户`};
    }
    const amt = Number(item.notional);
    if (!Number.isFinite(amt) || amt <= 0) {
      return {valid: false, error: `第 ${i + 1} 笔子单名义金额必须大于 0`};
    }
    if (order.denomination && order.denomination > 0 && Math.abs(amt % order.denomination) > 1e-6) {
      return {
        valid: false,
        error: `第 ${i + 1} 笔子单金额 ${amt} 需为单张面额 ${order.denomination} 的整数倍`,
      };
    }
    sum = round2(sum + amt);
  }
  if (Math.abs(sum - round2(order.notional)) > 0.01) {
    return {
      valid: false,
      error: `各子单名义本金合计（${sum.toLocaleString()}）必须严格等于母单总额（${order.notional.toLocaleString()}）`,
    };
  }
  return {valid: true};
}

export function calcOrderRevenue(order: TradeOrder): {
  ufAmount: number;
  grossMarginAmount: number;
  ibRebateAmount: number;
  netDeskRevenue: number;
} {
  const validStatuses: OrderStatus[] = ['confirmed', 'ts_confirmed', 'settled'];
  if (!validStatuses.includes(order.status) || order.direction === 'unwind' || order.isSplitParent) {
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

// 存续观察推演引擎已迁至 lifecycleEngine.ts（统一从 index.ts 导出 simulateNextObservation / evaluateLifecycleObservation / generateObservationSchedule）

// ======================== SaaS 机构合约配置校验引擎 ========================

export interface ValidatedOrgContract {
  name: string;
  mode: ContractMode;
  issuerOrgId: string;
  issuerOrgIds: string[];
  productCodes: string[];
  custodianOrgIds: string[];
  defaultUfBps: number;
  allowQuote: boolean;
  allowOrder: boolean;
  channelAccount?: string;
  lastLookEnabled: boolean;
  effectiveDate: string;
  status: 'active' | 'inactive';
}

export function getContractModeLabel(mode?: ContractMode): string {
  return mode === 'own' ? '机构自有直签' : '平台分销通道';
}

/**
 * 校验机构 × 发行商合约通道配置（1 条合约 = 1 家买方机构 ↔ 1 家发行商 × 1 条通道）：
 * 1. 仅允许为买方机构配置合约；
 * 2. 必须且仅绑定 1 家平台活跃发行商（issuerOrgId）；
 * 3. 所选适用产品不可超过平台给该机构开通的产品白名单（若配置了 allowedProducts）；
 * 4. 至少开启「允许询价」或「允许下单」之一（且若开启下单须同时允许询价，或按配置清晰约束）；
 * 5. 默认合约价差 / UF 必须在 0 ~ 500 bps 范围内。
 */
export function validateOrgContractInput(
  input: OrgContractInput,
  org: Pick<Organization, 'id' | 'name' | 'roleType' | 'allowedProducts' | 'allowedIssuers'>,
  activeIssuerIds: string[],
  catalogProductCodes: string[],
  issuerDisplayName?: string,
): ValidatedOrgContract {
  if (org.roleType !== 'buyer') {
    throw new Error('仅买方机构支持配置发行商合约');
  }
  const mode: ContractMode = input.mode === 'own' ? 'own' : 'platform';

  const issuerSet = new Set(activeIssuerIds);
  const rawIssuerIds = input.issuerOrgId
    ? [input.issuerOrgId]
    : Array.from(new Set((input.issuerOrgIds || []).filter(Boolean)));
  if (!rawIssuerIds.length) {
    throw new Error('请选择 1 家发行商');
  }
  if (rawIssuerIds.length > 1) {
    throw new Error('每条合约对应单一发行商，请按发行商逐家配置');
  }
  const issuerOrgId = rawIssuerIds[0];
  if (!issuerSet.has(issuerOrgId)) {
    throw new Error(`存在无效或未启用的发行商：${issuerOrgId}`);
  }

  const fallbackName = `${issuerDisplayName || issuerOrgId} · ${mode === 'own' ? '自有直签' : '平台分销'}`;
  const name = (input.name || '').trim() || fallbackName;

  const catalogSet = new Set(catalogProductCodes);
  const productCodes = Array.from(new Set((input.productCodes || []).filter(Boolean)));
  if (!productCodes.length) {
    throw new Error('请至少选择 1 个适用产品');
  }
  const invalidProducts = productCodes.filter((code) => !catalogSet.has(code));
  if (invalidProducts.length) {
    throw new Error(`存在未定义的产品代码：${invalidProducts.join(', ')}`);
  }
  const allowedProducts = Array.isArray(org.allowedProducts) ? org.allowedProducts : [];
  if (allowedProducts.length) {
    const unauthorizedProducts = productCodes.filter((code) => !allowedProducts.includes(code));
    if (unauthorizedProducts.length) {
      throw new Error(`不可越权开启平台未授权的产品：${unauthorizedProducts.join(', ')}`);
    }
  }

  const defaultUfBps = Number(input.defaultUfBps ?? 0);
  if (!Number.isFinite(defaultUfBps) || defaultUfBps < 0 || defaultUfBps > 500) {
    throw new Error('合约默认价差 / UF 需在 0 ~ 500 bps 之间');
  }

  const allowQuote = input.allowQuote !== false;
  const allowOrder = input.allowOrder !== false;
  const status: 'active' | 'inactive' = input.status === 'inactive' ? 'inactive' : 'active';
  if (status === 'active' && !allowQuote && !allowOrder) {
    throw new Error('生效中的合约须至少开启「允许询价」或「允许下单」之一');
  }

  const effectiveDate = (input.effectiveDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
    throw new Error('合约生效日期格式需为 YYYY-MM-DD');
  }

  const custodianOrgIds = Array.from(new Set((input.custodianOrgIds || []).filter(Boolean)));
  const channelAccount = (input.channelAccount || '').trim() || undefined;

  return {
    name,
    mode,
    issuerOrgId,
    issuerOrgIds: [issuerOrgId],
    productCodes,
    custodianOrgIds,
    defaultUfBps: Math.round(defaultUfBps),
    allowQuote,
    allowOrder,
    channelAccount,
    lastLookEnabled: Boolean(input.lastLookEnabled),
    effectiveDate,
    status,
  };
}

/** 筛出某买方机构当前处于生效状态的合约 */
export function getActiveContractsForOrg(contracts: OrgContract[], orgId: string): OrgContract[] {
  return contracts.filter((c) => c.orgId === orgId && c.status === 'active');
}
