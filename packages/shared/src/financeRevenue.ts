export const DESK_REVENUE_STATUSES = ['confirmed', 'ts_confirmed', 'settled'] as const;
export type DeskRevenueStatus = (typeof DESK_REVENUE_STATUSES)[number];

export interface DeskRevenueQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  currency?: string;
  status?: DeskRevenueStatus;
  dateFrom?: string;
  dateTo?: string;
}

/** 金额以十进制字符串传输，避免 JSON Number 再次引入浮点误差。 */
export interface DeskRevenueAmounts {
  notional: string;
  ufAmount: string;
  ibRebateAmount: string;
  netDeskRevenue: string;
}

export interface DeskRevenueRow extends DeskRevenueAmounts {
  id: string;
  code: string;
  tradeDate: string;
  buyerOrgName: string;
  endClientName: string;
  productName: string;
  currency: string;
  uf: string;
  ibRebateBps: number;
}

export interface DeskRevenueCurrencyTotal extends DeskRevenueAmounts {
  currency: string;
  count: number;
}

export interface DeskRevenuePage {
  items: DeskRevenueRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  totalsByCurrency: DeskRevenueCurrencyTotal[];
}
