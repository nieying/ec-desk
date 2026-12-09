import {describe, expect, it} from 'vitest';
import type {IssuerQuote, RfqRequest} from '@ec-desk/shared';
import {
  bestQuoteSummary,
  formatShortTime,
  hasReleasedQuotes,
  isQuoteContractOrderable,
  rfqStatusClass,
  rfqStatusLabel,
} from './rfqDisplay';

function quote(partial: Partial<IssuerQuote> & Pick<IssuerQuote, 'id'>): IssuerQuote {
  return {
    id: partial.id,
    issuerOrgId: 'org-jpm',
    issuerName: 'JPM',
    status: 'released',
    nakedValue: 98,
    clientPrice: 99,
    uf: 1,
    grossMargin: 1,
    validUntil: '2026-12-31',
    contractId: null,
    contractName: null,
    contractMode: null,
    rejectReason: null,
    ...partial,
  } as IssuerQuote;
}

function rfq(quotes: IssuerQuote[]): RfqRequest {
  return {
    id: 'rfq-1',
    code: 'RFQ-1',
    status: 'released',
    issuerQuotes: quotes,
  } as unknown as RfqRequest;
}

describe('rfqDisplay helpers', () => {
  it('hasReleasedQuotes 仅在对客价已释放时为真', () => {
    expect(hasReleasedQuotes(rfq([quote({id: 'q1', status: 'pending'})]))).toBe(false);
    expect(hasReleasedQuotes(rfq([quote({id: 'q1', status: 'released', clientPrice: 99})]))).toBe(true);
    expect(hasReleasedQuotes(rfq([quote({id: 'q1', status: 'released', clientPrice: null})]))).toBe(false);
  });

  it('rfqStatusLabel / rfqStatusClass 覆盖关键状态', () => {
    expect(rfqStatusLabel('released')).toBe('对客价已释放');
    expect(rfqStatusLabel('inquiring')).toBe('发行商比价中');
    expect(rfqStatusClass('released')).toBe('teal');
    expect(rfqStatusClass('inquiring')).toBe('amber');
    expect(rfqStatusClass('submitted')).toBe('');
  });

  it('formatShortTime 处理空值与非法日期', () => {
    expect(formatShortTime()).toBe('—');
    expect(formatShortTime('not-a-date')).toBe('not-a-date');
    expect(formatShortTime('2026-03-15T09:05:00.000Z')).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it('bestQuoteSummary 优先选用 bestId，否则回退首个已释放报价', () => {
    const label = (id?: string | null, name?: string) => name || id || '-';
    const q1 = quote({id: 'q1', clientPrice: 99.2, issuerName: 'A'});
    const q2 = quote({id: 'q2', clientPrice: 98.8, issuerName: 'B'});
    expect(bestQuoteSummary(rfq([q1, q2]), 'q2', label)).toEqual({price: 98.8, issuer: 'B'});
    expect(bestQuoteSummary(rfq([q1, q2]), 'missing', label)?.issuer).toBe('A');
    expect(bestQuoteSummary(rfq([]), null, label)).toBeNull();
  });

  it('isQuoteContractOrderable：无合约默认允许；停用或不允许下单则拒绝', () => {
    expect(isQuoteContractOrderable(quote({id: 'q1', contractId: null}), [])).toBe(true);
    expect(
      isQuoteContractOrderable(quote({id: 'q1', contractId: 'c1'}), [
        {id: 'c1', status: 'active', allowOrder: true},
      ]),
    ).toBe(true);
    expect(
      isQuoteContractOrderable(quote({id: 'q1', contractId: 'c1'}), [
        {id: 'c1', status: 'active', allowOrder: false},
      ]),
    ).toBe(false);
    expect(
      isQuoteContractOrderable(quote({id: 'q1', contractId: 'c1'}), [
        {id: 'c1', status: 'suspended', allowOrder: true},
      ]),
    ).toBe(false);
  });
});
