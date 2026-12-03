import type {ParamAtom, ProductDef} from '@ec-desk/shared';

const ZH_PARAM_TITLES: Record<string, string> = {
  currency: '结算币种',
  underlying: '挂钩标的',
  direction: '方向结构',
  optionType: '期权类型',
  format: '发行形式',
  tenor: '产品期限',
  guaranteedPeriods: '保息期数',
  observationFrequency: '观察频率',
  effectiveDateOffset: '起息日偏移 (T+)',
  couponPaymentFrequency: '付息频率',
  callableFrequency: '可赎回频率',
  settlementFrequency: '交割频率',
  nonCallPeriod: '不可赎回期',
  guaranteedDays: '保证天数',
  investmentDays: '投资天数',
  totalDays: '总观察天数',
  issueDate: '发行日',
  finalValuationDate: '期末估值日',
  maturityDate: '到期日',
  koType: '敲出类型',
  ko: '敲出障碍 (KO)',
  koStepdown: '敲出递减 (Stepdown)',
  koSettlementCycle: '敲出周期交割',
  kiType: '敲入类型 (KI Type)',
  ki: '敲入障碍 (KI)',
  couponKoType: '票息敲出类型',
  couponBarrier: '派息障碍',
  upperBarrier: '上障碍',
  lowerBarrier: '下障碍',
  couponPA: '年化票息 (Coupon p.a.)',
  conditionalCouponPA: '条件年化票息',
  couponType: '票息记忆类型',
  bonus: '红利票息 (Bonus)',
  cashRebate: '现金返利 (Rebate)',
  yieldPA: '年化收益率 (Yield p.a.)',
  capCoupon: '票息上限 (Cap)',
  floorCoupon: '票息下限 (Floor)',
  condition: '利率条件',
  fixedRatePA: '固定年利率',
  spreadPA: '利差 (Spread)',
  minimumReturn: '最低回报保障',
  participationRate: '参与率',
  principalProtection: '本金保护比例',
  strike: '执行价 (Strike)',
  notePrice: '票面发行价 (Note Price)',
  nakedNotePrice: '内部裸票面价',
  issuePrice: '发行价 (Issue Price)',
  uf: '渠道价差 (UF)',
  userUf: '对客价差 (bps)',
  grossMargin: '毛利',
  bidPrice: '买价 (Bid)',
  offerPrice: '卖价 (Offer)',
  userPremium: '客户期权费',
  normalLeveraged: '杠杆模式',
  leverage: '杠杆倍数',
  exercise: '行权方式',
  settlementType: '交割方式',
  issuerCallability: '发行商可赎回',
  nonCall: '是否不可赎回',
  size: '名义规模',
  denomination: '单张面额',
  sharesPerDay: '每日接股数',
  totalShares: '总接股数',
  isin: 'ISIN',
  valoren: 'Valoren',
  issuerQuoteId: '发行商报价编号',
};

const ZH_ENUM_OVERRIDES: Record<string, Record<string, string>> = {
  kiType: {NONE: '无敲入 (NONE)', AKI: '美式敲入 (AKI)', EKI: '欧式敲入 (EKI)'},
  couponType: {'1': '记忆票息 (Memory)', '2': '非记忆票息 (Non-Memory)'},
  settlementType: {'0': '现金交割 (Cash)', '1': '实物交割 (Physical)'},
  exercise: {'0': '欧式 (European)', '1': '美式 (American)'},
  couponKoType: {'0': '欧式 (European)', '1': '美式 (American)'},
  optionType: {'0': '看涨 (Call)', '1': '看跌 (Put)'},
  koType: {
    'Period End': '期末观察 (Period End)',
    'Period End Memory': '期末记忆 (Period End Memory)',
    Daily: '每日观察 (Daily)',
    'Daily Memory': '每日记忆 (Daily Memory)',
  },
  normalLeveraged: {Normal: '常规 (1x)', Leveraged: '带杠杆 (Leveraged)'},
  nonCall: {yes: '是', no: '否'},
};

export interface FormattedTermEntry {
  key: string;
  label: string;
  rawValue: string;
  displayValue: string;
  group: 'core' | 'advanced' | 'extra';
  isSolved: boolean;
}

export function getParamDisplayTitle(key: string, atom?: ParamAtom): string {
  if (ZH_PARAM_TITLES[key]) return ZH_PARAM_TITLES[key];
  if (atom) return atom.title;
  return key;
}

export function formatParamValue(key: string, rawValue: string, atom?: ParamAtom): string {
  const val = String(rawValue ?? '').trim();
  if (!val) return '-';

  const zhOverride = ZH_ENUM_OVERRIDES[key]?.[val];
  if (zhOverride) return zhOverride;

  if (atom?.options?.length) {
    const opt = atom.options.find((o) => o.value === val);
    if (opt) {
      if (atom.suffix && /^\d+(\.\d+)?$/.test(opt.label)) {
        return `${opt.label}${atom.suffix}`;
      }
      return opt.label;
    }
  }

  if (atom?.valueType === 'boolean') {
    if (val === 'yes' || val === 'true') return '是';
    if (val === 'no' || val === 'false') return '否';
  }

  if (key === 'denomination' || key === 'sharesPerDay' || key === 'totalShares' || key === 'size') {
    const num = Number(val);
    if (Number.isFinite(num)) {
      if (key === 'sharesPerDay') return `${num.toLocaleString()} 股/日`;
      if (key === 'totalShares') return `${num.toLocaleString()} 股`;
      return num.toLocaleString();
    }
  }

  if (atom?.suffix && !val.endsWith(atom.suffix)) {
    return `${val}${atom.suffix}`;
  }
  return val;
}

export function buildFormattedOrderTerms(options: {
  terms: Record<string, string> | undefined;
  productCode: string;
  solveKey?: string;
  products: ProductDef[];
  params: ParamAtom[];
  hideInternalKeys?: boolean;
}): {core: FormattedTermEntry[]; advanced: FormattedTermEntry[]; extra: FormattedTermEntry[]} {
  const {terms = {}, productCode, solveKey, products, params, hideInternalKeys = true} = options;
  const hiddenKeys = new Set(hideInternalKeys ? ['uf', 'userUf', 'grossMargin', 'nakedNotePrice'] : []);

  const paramByKey = new Map(params.map((p) => [p.key, p]));
  const paramById = new Map(params.map((p) => [p.id, p]));
  const product = products.find((p) => p.code.toUpperCase() === productCode.toUpperCase());

  const seen = new Set<string>();
  const core: FormattedTermEntry[] = [];
  const advanced: FormattedTermEntry[] = [];
  const extra: FormattedTermEntry[] = [];

  const pushEntry = (key: string, group: 'core' | 'advanced' | 'extra') => {
    if (seen.has(key) || hiddenKeys.has(key)) return;
    const raw = terms[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') return;
    seen.add(key);
    const atom = paramByKey.get(key);
    const entry: FormattedTermEntry = {
      key,
      label: getParamDisplayTitle(key, atom),
      rawValue: String(raw),
      displayValue: formatParamValue(key, String(raw), atom),
      group,
      isSolved: Boolean(solveKey && key === solveKey),
    };
    if (group === 'core') core.push(entry);
    else if (group === 'advanced') advanced.push(entry);
    else extra.push(entry);
  };

  if (product) {
    for (const pid of product.quote.common) {
      const atom = paramById.get(pid);
      if (atom) pushEntry(atom.key, 'core');
    }
    for (const pid of product.quote.solveFor) {
      const atom = paramById.get(pid);
      if (atom) pushEntry(atom.key, 'core');
    }
    for (const pid of product.quote.advanced) {
      const atom = paramById.get(pid);
      if (atom) pushEntry(atom.key, 'advanced');
    }
    for (const pid of product.paramIds) {
      const atom = paramById.get(pid);
      if (atom) pushEntry(atom.key, 'advanced');
    }
  } else {
    // 兜底顺序
    for (const k of ['underlying', 'tenor', 'currency', 'strike', 'ko', 'kiType', 'ki', 'couponPA', 'notePrice']) {
      pushEntry(k, 'core');
    }
  }

  for (const key of Object.keys(terms)) {
    pushEntry(key, 'extra');
  }

  return {core, advanced, extra};
}

export function formatTermChips(
  terms: Record<string, string> | undefined,
  productCode: string,
  products: ProductDef[],
  params: ParamAtom[],
): Array<{key: string; label: string; value: string}> {
  const grouped = buildFormattedOrderTerms({terms, productCode, products, params});
  return [...grouped.core, ...grouped.advanced, ...grouped.extra].map((item) => ({
    key: item.key,
    label: item.label,
    value: item.displayValue,
  }));
}

export function enrichPositionTerms(pos: {
  underlying: string;
  currency: string;
  strikePct: number;
  koPct?: number;
  koStepdownPct?: number;
  kiType: 'NONE' | 'AKI' | 'EKI';
  kiPct?: number;
  couponBarrierPct?: number;
  couponType?: 'Memory' | 'Non-Memory';
  couponRatePa?: number;
  leveragePct?: number;
  guaranteedPeriods: number;
  totalPeriods: number;
  productCode: string;
  terms?: Record<string, string>;
}): Record<string, string> {
  const merged: Record<string, string> = {...(pos.terms || {})};
  delete merged.initialPrices;
  const setIfEmpty = (k: string, v: string | number | undefined | null) => {
    if (v === undefined || v === null || String(v).trim() === '') return;
    if (!merged[k] || String(merged[k]).trim() === '') merged[k] = String(v);
  };
  setIfEmpty('underlying', pos.underlying);
  setIfEmpty('currency', pos.currency);
  if (pos.productCode !== 'AQ' && pos.productCode !== 'DQ') {
    setIfEmpty('tenor', pos.totalPeriods);
  } else {
    setIfEmpty('totalDays', pos.totalPeriods);
  }
  setIfEmpty('strike', pos.strikePct);
  if (pos.koPct != null) setIfEmpty('ko', pos.koPct);
  if (pos.koStepdownPct && pos.koStepdownPct > 0) setIfEmpty('koStepdown', pos.koStepdownPct);
  setIfEmpty('kiType', pos.kiType);
  if (pos.kiType !== 'NONE' && pos.kiPct != null) setIfEmpty('ki', pos.kiPct);
  if (pos.productCode === 'PHOENIX' && pos.couponBarrierPct != null) {
    setIfEmpty('couponBarrier', pos.couponBarrierPct);
  }
  if (pos.couponType && pos.productCode === 'PHOENIX') {
    setIfEmpty('couponType', pos.couponType === 'Non-Memory' ? '2' : '1');
  }
  if (pos.couponRatePa != null && pos.couponRatePa > 0 && pos.productCode !== 'AQ' && pos.productCode !== 'DQ') {
    const couponKey = pos.productCode === 'PHOENIX' || pos.productCode === 'STEP_SCN' ? 'conditionalCouponPA' : 'couponPA';
    setIfEmpty(couponKey, pos.couponRatePa);
  }
  if (pos.leveragePct && (pos.productCode === 'AQ' || pos.productCode === 'DQ' || pos.productCode === 'STEP_SCN')) {
    setIfEmpty('leverage', pos.leveragePct);
  }
  if (pos.guaranteedPeriods > 0) {
    setIfEmpty('guaranteedPeriods', pos.guaranteedPeriods);
  }
  return merged;
}
