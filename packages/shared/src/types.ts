export type ParamGroup =
  | 'underlying'
  | 'tenor'
  | 'barrier'
  | 'coupon'
  | 'price'
  | 'leverage'
  | 'size'
  | 'issuance';

export type ParamValueType = 'string' | 'number' | 'date' | 'array' | 'boolean';

export type ProductCategory = 'Notes' | 'OTC' | 'Other';

export interface EnumOption {
  value: string;
  label: string;
}

export interface ParamAtom {
  id: string;
  key: string;
  backendKey: string;
  title: string;
  group: ParamGroup;
  valueType: ParamValueType;
  options: EnumOption[];
  suffix: string;
  pattern: '' | 'float2' | 'int' | 'date';
  defaultValue: string;
  custom: boolean;
}

/** 一笔询价只求解其中一个字段，其余由客户填写。 */
export interface QuoteConfig {
  solveFor: string[];
  common: string[];
  advanced: string[];
}

export function emptyQuote(): QuoteConfig {
  return {solveFor: [], common: [], advanced: []};
}

export interface ProductDef {
  id: string;
  code: string;
  name: string;
  category: ProductCategory;
  paramIds: string[];
  /** 该产品的询价单：常用项、进阶项、可求解项。值是参数 id。 */
  quote: QuoteConfig;
  custom: boolean;
}

export interface Catalog {
  params: ParamAtom[];
  products: ProductDef[];
}

export const GROUP_LABEL: Record<ParamGroup, string> = {
  underlying: '标的与方向',
  tenor: '期限与日期',
  barrier: '敲出与敲入',
  coupon: '票息与收益',
  price: '价格与费用',
  leverage: '杠杆与结算',
  size: '规模',
  issuance: '发行标识',
};

export const CATEGORIES: ProductCategory[] = ['Notes', 'OTC', 'Other'];

// ======================== SaaS 三边业务域模型 ========================

export type Side = 'buyer' | 'desk' | 'issuer';

export type BuyerOrgType = 'EAM' | 'Broker' | 'PrivateBank' | 'FamilyOffice' | 'IFA' | 'Fund' | 'Corporate';

export type OrgRoleType = 'buyer' | 'desk' | 'issuer' | 'custodian' | 'ib';

export type IssuerQuoteChannel = 'FIX_API' | 'EMAIL' | 'MANUAL';

export type ClearingSystem = 'Euroclear' | 'Clearstream' | 'DTC' | 'CMU' | 'Multi';

export interface Organization {
  id: string;
  name: string;
  roleType: OrgRoleType;
  /** 简称/代码（发行商如 JPM/UBS，托管行如 UBS-CH/JB-SG） */
  shortCode?: string;
  buyerType?: BuyerOrgType;
  /** 买方机构风控：每日询价次数上限（0 或空表示不限） */
  dailyRfqLimit?: number;
  /**
   * 买方机构风控：是否开通交易订单内部审批。
   * false = 下单一律直通发行商 Last Look；true / 缺省 = 按阈值与复杂结构规则走审批。
   */
  orderApprovalEnabled?: boolean;
  /** 买方机构风控：单笔下单触发本机构审批的名义本金阈值（USD，默认 1,000,000；0 表示不按金额触发）。仅在 orderApprovalEnabled 开启时生效 */
  approvalThresholdUsd?: number;
  /**
   * 买方机构业务模块与子功能开通配置。
   * null/缺省 = 全模块全子功能开通。仅 roleType=buyer 有意义。
   * 结构见 BuyerBusinessModules（packages/shared buyerModules）。
   */
  buyerBusinessModules?: import('./buyerModules').BuyerBusinessModules;
  /** 发行商风控：单一出票银行未到期敞口上限（USD，Counterparty Exposure Limit） */
  creditLimitUsd?: number;
  /** 发行商风控：当前已占用的未到期敞口（USD） */
  usedCreditUsd?: number;
  /** 发行商配置：主体信用评级（如 A+ / Aa2） */
  creditRating?: string;
  /** 发行商配置：报价接入方式（FIX_API 自动直连 / EMAIL / MANUAL） */
  quoteChannel?: IssuerQuoteChannel;
  /** 发行商配置：支持报价与出票的产品代码清单 */
  supportedProducts?: string[];
  /** 托管行配置：SWIFT / BIC 代码 */
  swiftBic?: string;
  /** 托管行配置：清算结算通道（Euroclear / Clearstream / DTC / CMU / Multi） */
  clearingSystem?: ClearingSystem;
  /** 托管行配置：成交确认与 ISIN 结算抄送邮箱 */
  settlementEmail?: string;
  /** 托管行配置：托管司法辖区（如 Switzerland / Singapore / Hong Kong） */
  jurisdiction?: string;
  /** 托管行配置：支持交收的币种列表 */
  supportedCurrencies?: string[];
  allowedProducts?: string[];
  allowedIssuers?: string[];
  contactEmail: string;
  status: 'active' | 'suspended';
}

export type ContractMode = 'platform' | 'own';

/**
 * 机构 × 发行商合约通道配置（1 条记录 = 1 家买方机构 ↔ 1 家发行商 × 1 条通道 platform/own）
 * 同一买方机构对同一发行商可同时存在 1 条平台分销通道 + 1 条自有直签通道（双通道比价）
 */
export interface OrgContract {
  id: string;
  code: string;
  orgId: string;
  orgName: string;
  name: string;
  mode: ContractMode;
  /** 本条合约唯一绑定的发行商机构 ID */
  issuerOrgId: string;
  /** 兼容数组形式（恒等于 [issuerOrgId]） */
  issuerOrgIds: string[];
  productCodes: string[];
  custodianOrgIds: string[];
  /** 合约默认价差 / UF（bps，例如 50 bps = 0.50%） */
  defaultUfBps: number;
  /** 是否允许向该发行商通道发起询价并获取报价 */
  allowQuote: boolean;
  /** 是否允许对该发行商通道的报价确认下单 */
  allowOrder: boolean;
  /** 协议编号 / 直签 FIX 账号 / 专属路由标识（可选） */
  channelAccount?: string;
  /** 是否默认开启发行商 Last Look */
  lastLookEnabled: boolean;
  /** 合约生效日期（YYYY-MM-DD） */
  effectiveDate: string;
  status: 'active' | 'inactive';
  updatedBy?: string;
  updatedAt: string;
}

export interface OrgContractInput {
  orgId?: string;
  name?: string;
  mode: ContractMode;
  issuerOrgId?: string;
  issuerOrgIds?: string[];
  productCodes: string[];
  custodianOrgIds?: string[];
  defaultUfBps: number;
  allowQuote?: boolean;
  allowOrder?: boolean;
  channelAccount?: string;
  lastLookEnabled: boolean;
  effectiveDate: string;
  status?: 'active' | 'inactive';
}

export interface BatchOrgContractInput {
  orgId: string;
  mode: ContractMode;
  issuerOrgIds: string[];
  productCodes: string[];
  custodianOrgIds?: string[];
  defaultUfBps: number;
  allowQuote?: boolean;
  allowOrder?: boolean;
  lastLookEnabled: boolean;
  effectiveDate: string;
}

export interface EndClient {
  id: string;
  buyerOrgId: string;
  name: string;
  clientType: 'HNWI' | 'Fund' | 'Corporate' | 'FamilyTrust';
  riskLevel: 'Conservative' | 'Balanced' | 'Growth' | 'Aggressive';
  isPI: boolean;
  custodianOrgId: string;
  custodianAccount: string;
  advisorUserId?: string;
  advisorName: string;
  ibOrgId?: string;
  ibRebateBps?: number;
}

export type IssuerQuoteStatus = 'pending' | 'quoted' | 'rejected' | 'released' | 'expired';

export interface IssuerQuote {
  id: string;
  issuerOrgId: string;
  issuerName: string;
  /** 本条报价所走的合约通道（区分平台分销合约 vs 机构自有直签合约） */
  contractId?: string;
  contractName?: string;
  contractMode?: ContractMode;
  contractUfBps?: number;
  status: IssuerQuoteStatus;
  /** 内部价：发行商回的裸价/裸票息/裸执行价（买方永远不可见） */
  nakedValue?: number;
  /** 内部价：分销台加上的 UF(%)（买方与发行商均不可见） */
  uf?: number;
  /** 内部价：对客毛利(%)（买方与发行商均不可见） */
  grossMargin?: number;
  /** 对客价：加上 UF 后释放给买方的最终报价 */
  clientPrice?: number;
  rejectReason?: string;
  validUntil?: string;
  updatedAt: string;
}

export type RfqStatus =
  | 'submitted'      // 买方已提交，待分销台认领
  | 'inquiring'      // 分销台已拆发给多家发行商
  | 'released'       // 已选中一家加 UF 释放对客价给买方
  | 'ordered'        // 买方已接受报价并生成订单
  | 'expired'        // 报价已过期，可按当下市场重询
  | 'closed';

export interface RfqRequest {
  id: string;
  code: string;
  buyerOrgId: string;
  buyerOrgName: string;
  advisorName: string;
  createdByUserId?: string;
  /** 意向终端客户（非必填；为空表示先询价后分享客户） */
  endClientId: string;
  endClientName: string;
  discloseEndClient: boolean;
  productId: string;
  productCode: string;
  productName: string;
  /** 求解字段 key（单条询价只求解 1 个字段） */
  solveKey: string;
  solveTitle: string;
  solveSuffix: string;
  /** 询价所选合约通道（支持多选，同时包含平台分销合约与机构自有合约） */
  contractIds?: string[];
  contractId?: string;
  contractName?: string;
  contractMode?: ContractMode;
  /** 名义本金（票据）或每日股数（AQ/DQ） */
  notional: number;
  currency: string;
  /** 统一参数原子键值字典 */
  terms: Record<string, string>;
  status: RfqStatus;
  claimedByDesk?: string;
  /** 发给各家发行商的询价回执 */
  issuerQuotes: IssuerQuote[];
  releasedQuoteId?: string;
  createdAt: string;
}

export interface DailyQuoteItem {
  id: string;
  productCode: string;
  productName: string;
  underlying: string;
  currency: string;
  tenor: string;
  solveKey: string;
  solveTitle: string;
  terms: Record<string, string>;
  issuerOrgId: string;
  issuerName: string;
  nakedValue: number;
  uf: number;
  clientPrice: number;
  published: boolean;
  validDate: string;
}

export type ListingStatus = 'active' | 'pending_confirm' | 'confirmed' | 'delisted';

export type JoinOrderStatus = 'pending' | 'accepted' | 'rejected' | 'closed' | 'invalidated' | 'expired';

export type DelistReason =
  | 'manual_withdraw'
  | 'wrong_params'
  | 'issuer_rejected'
  | 'other'
  | 'price_recalled'
  | 'expired';

export interface JoinOrder {
  id: string;
  listingId: string;
  buyerOrgId: string;
  buyerOrgName: string;
  endClientId?: string;
  endClientName?: string;
  amount: number;
  units: number;
  lockedNotePrice: number;
  status: JoinOrderStatus;
  rejectReasonType?: 'price_changed' | 'other';
  rejectNote?: string;
  orderId?: string;
  createdAt: string;
}

export interface MarketplaceListing {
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
  status: ListingStatus;
  delistReason?: DelistReason;
  delistNote?: string;
  joins: JoinOrder[];
  createdAt: string;
}

export type OrderSource = 'rfq' | 'external' | 'secondary' | 'marketplace' | 'split' | 'unwind';

export type OrderDirection = 'buy' | 'unwind';

export type OrderPlacedByMode = 'agency' | 'self_directed';

export type CustodianStatus = 'not_sent' | 'sent' | 'confirmed';

export type SuitabilityStatus = 'passed' | 'pending' | 'waived';

export type OrderDocumentType =
  | 'indicative_ts'
  | 'final_ts'
  | 'client_confirm'
  | 'custodian_instruction'
  | 'support_doc';

export interface OrderDocument {
  id: string;
  type: OrderDocumentType;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  contentBase64?: string;
  url?: string;
  note?: string;
  uploadedBy: string;
  uploadedRole?: string;
  uploadedAt: string;
}

export interface OrderFieldChange {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface OrderModificationRecord {
  id: string;
  at: string;
  actorName: string;
  actorRole: string;
  actorSide: Side;
  action:
    | 'create'
    | 'amend'
    | 'cancel'
    | 'approve'
    | 'last_look'
    | 'reprice_reply'
    | 'fixing'
    | 'confirm_ts'
    | 'custodian'
    | 'document'
    | 'split'
    | 'settle'
    | 'unwind';
  reason: string;
  changes: OrderFieldChange[];
}

export interface BestExecutionQuoteSnapshot {
  issuerOrgId: string;
  issuerName: string;
  contractMode?: ContractMode;
  contractName?: string;
  clientPrice: number;
  selected: boolean;
  validUntil?: string;
}

export interface OrderScheduleOverride {
  period: number;
  scheduledDate: string;
  adjustedDate: string;
  koPct?: number;
  note?: string;
}

export type OrderExecutionType =
  | 'MARKET_PRICE'
  | 'LIMIT_PRICE'
  | 'MARKET_OPEN'
  | 'MARKET_CLOSE'
  | 'VWAP'
  | 'TWAP'
  | 'APOC';

export type SettlementType = 'Physical' | 'Cash';

export type OrderQuantityMode = 'notional' | 'shares_per_day' | 'total_shares';

export type EquityMarket = 'US' | 'HK' | 'CN' | 'JP' | 'EU' | 'OTHER';

export interface ParsedUnderlying {
  raw: string;
  code: string;
  market: EquityMarket;
  quoteCurrency: string;
  defaultSpotPrice: number;
}

export interface OrderExecutionOption {
  value: OrderExecutionType;
  label: string;
  enLabel: string;
  supported: boolean;
  disabledReason?: string;
}

export interface OrderBookingInput {
  productCode: string;
  underlying: string;
  currency: string;
  orderType: OrderExecutionType;
  limitUnderlying?: string;
  limitPrice?: number;
  settlementType?: SettlementType;
  notional?: number;
  sharesPerDay?: number;
  totalShares?: number;
  referenceSpotPrice?: number;
  denomination?: number;
  terms?: Record<string, string>;
}

export type OrderStatus =
  | 'pending_approval'    // 待买方内部审批/合规
  | 'rejected_internal'   // 买方审批/合规否决（不改价）
  | 'pending_last_look'   // 委托执行中 / 待发行商 Last Look 终确认
  | 'repriced'            // 发行商重报对客价，待买方重新决定
  | 'declined_issuer'     // 发行商 Last Look 拒单 / 未成交
  | 'cancelled'           // 成交前已撤单
  | 'confirmed'           // 已成交锁定，待期初定盘与出具 Final TS
  | 'ts_confirmed'        // Final TS 已确认，待托管交割与起息
  | 'settled';            // 已起息，转入存续

export interface TradeOrder {
  id: string;
  code: string;
  source: OrderSource;
  /** 订单方向：默认 buy（认购），unwind 为存续期提前平仓/赎回 */
  direction?: OrderDirection;
  /** 下单主体模式：agency（机构代客下单） / self_directed（终端客户自主下单） */
  placedByMode?: OrderPlacedByMode;
  rfqId?: string;
  listingId?: string;
  /** 母单 ID（拆分子单时指向母单） */
  parentOrderId?: string;
  /** 提前平仓关联的存续持仓 ID */
  unwindPositionId?: string;
  buyerOrgId: string;
  buyerOrgName: string;
  createdByUserId?: string;
  /** 终端客户（非必填；为空表示先锁单后分配客户） */
  endClientId: string;
  endClientName: string;
  /** 成交所走的合约通道（继承自所选报价） */
  contractId?: string;
  contractName?: string;
  contractMode?: ContractMode;
  custodianOrgId: string;
  custodianName: string;
  /** 托管交割指令独立状态 */
  custodianStatus?: CustodianStatus;
  custodianSentAt?: string;
  custodianConfirmedAt?: string;
  /** 客户适当性检查结果 */
  suitabilityStatus?: SuitabilityStatus;
  suitabilityNote?: string;
  issuerOrgId: string;
  issuerName: string;
  productCode: string;
  productName: string;
  currency: string;
  notional: number;
  /** 下单执行方式（按标的股票市场适配） */
  orderType?: OrderExecutionType;
  /** 限价单指定的标的股票代码 */
  limitUnderlying?: string;
  /** 限价单指定的触发价格 */
  limitPrice?: number;
  /** 限价标的报价币种 */
  limitCurrency?: string;
  /** 交割类型：AQ / DQ / VAN 区分实物交割与现金交割 */
  settlementType?: SettlementType;
  /** 下单数量口径：名义本金 / 每日接股数 / 总接股数 */
  quantityMode?: OrderQuantityMode;
  /** AQ / DQ 实物交割每日接股/累沽股数 */
  sharesPerDay?: number;
  /** VAN 实物交割总接股/行权股数 */
  totalShares?: number;
  /** 实物交割测算的参考名义本金 */
  indicativeNotional?: number;
  /** AQ / DQ 实物交割测算的最大名义本金 */
  maxNotional?: number;
  /** 票据单张面额（若填写需整除名义本金） */
  denomination?: number;
  solveKey: string;
  /** 对客价 */
  clientPrice: number;
  /** 重报前旧对客价（用于 repriced 对比） */
  previousClientPrice?: number;
  /** 内部价：裸价与 UF（买方/发行商不可见） */
  nakedPrice: number;
  uf: number;
  grossMargin: number;
  ibOrgId?: string;
  ibRebateBps: number;
  terms: Record<string, string>;
  isin?: string;
  valoren?: string;
  /** 成交期初定盘价（按挂钩标的 ticker 映射） */
  fixingPrices?: Record<string, number>;
  tradeDate?: string;
  issueDate?: string;
  finalValuationDate?: string;
  maturityDate?: string;
  /** Final TS 确认后的官方观察日历（起息后供存续引擎沿用） */
  officialSchedule?: OrderScheduleOverride[];
  /** 关联文档流（Indicative TS / Final TS / 客户回执 / 托管指令等） */
  documents?: OrderDocument[];
  /** 全流程修改与状态操作留痕（含前后值对比与修改原因） */
  modifications?: OrderModificationRecord[];
  /** 下单时刻 Best Execution 发行商比价快照 */
  bestExecutionSnapshot?: BestExecutionQuoteSnapshot[];
  /** 已拆分给子单的标识（母单已拆账） */
  isSplitParent?: boolean;
  approvalRequired: boolean;
  riskBlockedReason?: string;
  status: OrderStatus;
  createdAt: string;
}

export type LifecycleEventType =
  | 'initial_fixing'
  | 'observation'
  | 'coupon'
  | 'ki'
  | 'ko'
  | 'rebate'
  | 'aq_accrual'
  | 'aq_settle'
  | 'mature_par'
  | 'mature_shares';

export interface StockSearchItem {
  symbol: string;
  yahooSymbol: string;
  name: string;
  zhName?: string;
  market: EquityMarket;
  exchange: string;
  currency: string;
  price?: number;
  changePct?: number;
  source: 'yahoo' | 'catalog';
}

export interface StockQuote {
  symbol: string;
  yahooSymbol: string;
  name: string;
  zhName?: string;
  market: EquityMarket;
  exchange: string;
  currency: string;
  price: number;
  previousClose: number;
  changePct: number;
  high?: number;
  low?: number;
  updatedAt: string;
  source: 'yahoo' | 'fallback';
}

export interface MarketHolidayItem {
  date: string;
  market: EquityMarket;
  name: string;
}

export interface ObservationScheduleItem {
  period: number;
  scheduledDate: string;
  adjustedDate: string;
  shiftedDays: number;
  shiftedReason?: string;
  effectiveKoPct?: number;
  inGuaranteed: boolean;
  isSettlementDay: boolean;
  isFinal: boolean;
  status: 'completed' | 'due' | 'upcoming' | 'terminated';
  eventSummary?: string;
  observedPrice?: number;
}

export interface UnderlyingPerformance {
  symbol: string;
  name: string;
  market: EquityMarket;
  currency: string;
  initialPrice: number;
  spotPrice: number;
  performancePct: number;
  changePct: number;
  isWorstOf: boolean;
  source: 'yahoo' | 'fallback' | 'manual';
}

export interface PositionScheduleOverview {
  positionId: string;
  markets: EquityMarket[];
  asOfDate: string;
  underlyings: UnderlyingPerformance[];
  worstOf?: UnderlyingPerformance;
  schedule: ObservationScheduleItem[];
  nextDuePeriod?: ObservationScheduleItem;
  holidaysSkippedCount: number;
}

export interface LifecycleEvent {
  id: string;
  date: string;
  type: LifecycleEventType;
  observedPrice: number;
  summary: string;
  cashAmount: number;
  sharesCount?: number;
  verifiedByCalcAgent: boolean;
}

export interface LifecyclePosition {
  id: string;
  code: string;
  orderId: string;
  isin: string;
  valoren?: string;
  productCode: string;
  productName: string;
  underlying: string;
  currency: string;
  notional: number;
  initialPrice: number;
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
  currentPeriod: number;
  kiTriggered: boolean;
  missedPeriods: number;
  accruedCouponAmount: number;
  paidCouponAmount: number;
  accumulatedShares: number;
  status: 'active' | 'knocked_out' | 'early_redeemed' | 'matured_par' | 'matured_shares';
  buyerOrgId: string;
  buyerOrgName: string;
  createdByUserId?: string;
  endClientId: string;
  endClientName: string;
  custodianName: string;
  calcAgentOrgId: string;
  calcAgentName: string;
  nextObservationDate: string;
  terms: Record<string, string>;
  events: LifecycleEvent[];
}

export interface ActiveSession {
  side: Side;
  buyerOrgId: string;
  issuerOrgId: string;
  deskSeat: '交易台' | '覆盖销售' | '存续运营' | '合规风控' | '收入财务';
}
