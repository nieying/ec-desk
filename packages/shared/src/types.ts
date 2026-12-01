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

export interface Organization {
  id: string;
  name: string;
  roleType: OrgRoleType;
  buyerType?: BuyerOrgType;
  creditLimitUsd?: number;
  usedCreditUsd?: number;
  allowedProducts?: string[];
  allowedIssuers?: string[];
  contactEmail: string;
  status: 'active' | 'suspended';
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

export type OrderSource = 'rfq' | 'external' | 'secondary' | 'marketplace';

export type OrderStatus =
  | 'pending_approval'    // 待买方内部审批/合规
  | 'rejected_internal'   // 买方审批/合规否决（不改价）
  | 'pending_last_look'   // 待发行商 Last Look 终确认
  | 'repriced'            // 发行商重报对客价，待买方重新决定
  | 'declined_issuer'     // 发行商 Last Look 拒单
  | 'confirmed'           // 成交锁定，待结算/托管
  | 'settled';            // 已起息，转入存续

export interface TradeOrder {
  id: string;
  code: string;
  source: OrderSource;
  rfqId?: string;
  listingId?: string;
  buyerOrgId: string;
  buyerOrgName: string;
  endClientId: string;
  endClientName: string;
  custodianOrgId: string;
  custodianName: string;
  issuerOrgId: string;
  issuerName: string;
  productCode: string;
  productName: string;
  currency: string;
  notional: number;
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
  approvalRequired: boolean;
  riskBlockedReason?: string;
  status: OrderStatus;
  createdAt: string;
}

export type LifecycleEventType =
  | 'observation'
  | 'coupon'
  | 'ki'
  | 'ko'
  | 'aq_accrual'
  | 'aq_settle'
  | 'mature_par'
  | 'mature_shares';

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
  status: 'active' | 'knocked_out' | 'matured_par' | 'matured_shares';
  buyerOrgId: string;
  buyerOrgName: string;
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
