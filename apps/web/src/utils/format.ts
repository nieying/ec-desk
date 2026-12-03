import type {DelistReason, JoinOrderStatus, ListingStatus, OrderSource, OrderStatus, RfqStatus} from '@ec-desk/shared';

export function fmtMoney(value: number, currency = 'USD'): string {
  return `${currency} ${value.toLocaleString('en-US', {maximumFractionDigits: 2})}`;
}

export function fmtPct(value?: number): string {
  if (value == null) return '—';
  return `${value.toFixed(2)}%`;
}

export const RFQ_STATUS_LABEL: Record<RfqStatus, string> = {
  submitted: '待认领',
  inquiring: '询价中',
  released: '已释放报价',
  ordered: '已下单',
  expired: '已过期',
  closed: '已关闭',
};

export const LISTING_STATUS_LABEL: Record<ListingStatus, string> = {
  active: '拼单中',
  pending_confirm: '待成单',
  confirmed: '已成单',
  delisted: '已下架',
};

export const JOIN_STATUS_LABEL: Record<JoinOrderStatus, string> = {
  pending: '待处理',
  accepted: '已接受',
  rejected: '已拒绝',
  closed: '已关闭',
  invalidated: '已失效',
  expired: '已过期',
};

export const DELIST_REASON_LABEL: Record<DelistReason, string> = {
  manual_withdraw: '主动撤回',
  wrong_params: '参数填错',
  issuer_rejected: '发行商拒单',
  other: '其他',
  price_recalled: '价格召回',
  expired: '已过期',
};

export const ORDER_SOURCE_LABEL: Record<OrderSource, string> = {
  rfq: '询价接受',
  external: '外部谈妥',
  secondary: '二级再卖',
  marketplace: '跟单拼单',
  split: '母单拆账',
  unwind: '提前平仓',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_approval: '待内部审批',
  rejected_internal: '审批否决',
  pending_last_look: '待 Last Look',
  repriced: '重报待确认',
  declined_issuer: '发行商拒单',
  confirmed: '已成交待定盘',
  ts_confirmed: 'Final TS 已确认',
  settled: '已起息存续',
  cancelled: '已撤单',
};

export const POS_STATUS_LABEL: Record<string, string> = {
  active: '存续观察中',
  knocked_out: '已提前敲出',
  early_redeemed: '已提前平仓赎回',
  matured_par: '到期还本',
  matured_shares: '到期接股/亏损',
};
