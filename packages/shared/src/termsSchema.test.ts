import {describe, expect, it} from 'vitest';
import {
  extractUnderlying,
  normalizeTerms,
  readTermsSchemaVersion,
  TERMS_SCHEMA_VERSION,
} from './termsSchema';

describe('termsSchema', () => {
  it('normalizeTerms 盖戳并抽出可检索字段', () => {
    const {terms, searchable} = normalizeTerms({
      underlying: ' NVDA.US, AAPL.US ',
      tenor: 6,
      strike: '80%',
      notePrice: null,
    });
    expect(terms._schemaVersion).toBe(String(TERMS_SCHEMA_VERSION));
    expect(terms.tenor).toBe('6');
    expect(searchable.underlying).toBe('NVDA.US, AAPL.US');
    expect(searchable.strike).toBe('80%');
    expect(searchable.notePrice).toBeUndefined();
  });

  it('历史数据无版本号时 readTermsSchemaVersion 返回 0', () => {
    expect(readTermsSchemaVersion({underlying: 'X'})).toBe(0);
    expect(readTermsSchemaVersion(normalizeTerms({underlying: 'X'}).terms)).toBe(TERMS_SCHEMA_VERSION);
  });

  it('extractUnderlying 空条款返回空串', () => {
    expect(extractUnderlying(null)).toBe('');
    expect(extractUnderlying({tenor: '3'})).toBe('');
  });
});
