import type {IssuerQuote, RfqRequest, RfqStatus} from './types';

/** 是否已有对客释放报价 */
export function hasReleasedQuotes(rfq: RfqRequest): boolean {
  return rfq.issuerQuotes.some((q) => q.status === 'released' && q.clientPrice != null);
}

/** 询价状态文案 */
export function rfqStatusLabel(status: RfqStatus): string {
  const map: Record<RfqStatus, string> = {
    submitted: '待分销台认领',
    inquiring: '发行商比价中',
    released: '对客价已释放',
    ordered: '已转入订单',
    expired: '报价已过期',
    closed: '已关闭',
  };
  return map[status];
}

/** 询价状态徽章色 */
export function rfqStatusClass(status: RfqStatus): string {
  if (status === 'released') return 'teal';
  if (status === 'ordered') return 'ink';
  if (status === 'inquiring') return 'amber';
  return '';
}

/** 短时间展示 mm-dd HH:mm */
export function formatShortTime(ts?: string): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 16);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

/**
 * 在已释放报价中挑出最优对客价摘要。
 * bestId 由调用方提供（通常来自 shared 的 bestQuote 选择逻辑）。
 */
export function bestQuoteSummary(
  rfq: RfqRequest,
  bestId: string | null | undefined,
  issuerLabel: (orgId?: string | null, fallbackName?: string) => string,
): {price: number; issuer: string} | null {
  const released = rfq.issuerQuotes.filter((q) => q.status === 'released' && q.clientPrice != null);
  if (!released.length) return null;
  const picked = (bestId ? released.find((q) => q.id === bestId) : undefined) || released[0];
  return {
    price: picked.clientPrice ?? 0,
    issuer: issuerLabel(picked.issuerOrgId, picked.issuerName),
  };
}

/** 合约是否允许下单（无合约记录时默认允许） */
export function isQuoteContractOrderable(
  quote: IssuerQuote,
  contracts: Array<{id: string; status: string; allowOrder?: boolean | null}>,
): boolean {
  if (!quote.contractId) return true;
  const ctr = contracts.find((c) => c.id === quote.contractId);
  if (!ctr) return true;
  return ctr.status === 'active' && ctr.allowOrder !== false;
}
