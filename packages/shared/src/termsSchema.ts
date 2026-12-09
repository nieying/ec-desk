/** 条款 JSON 的 schema 版本；读写时自动盖戳，便于后续迁移与兼容 */
export const TERMS_SCHEMA_VERSION = 1;

export type TermsBag = Record<string, string> & {
  _schemaVersion?: string;
};

const CANONICAL_KEYS = [
  'underlying',
  'tenor',
  'currency',
  'strike',
  'koBarrier',
  'kiType',
  'kiBarrier',
  'couponBarrier',
  'coupon',
  'notePrice',
  'settlementType',
  'direction',
  'sharesPerDay',
] as const;

export type CanonicalTermKey = (typeof CANONICAL_KEYS)[number];

/** 规范化条款：补齐 schema 版本，并抽出可用于列存/检索的关键字段 */
export function normalizeTerms(input: Record<string, unknown> | null | undefined): {
  terms: TermsBag;
  searchable: Partial<Record<CanonicalTermKey, string>>;
} {
  const terms: TermsBag = {};
  if (input && typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      if (v === undefined || v === null) continue;
      terms[k] = String(v);
    }
  }
  terms._schemaVersion = String(TERMS_SCHEMA_VERSION);

  const searchable: Partial<Record<CanonicalTermKey, string>> = {};
  for (const key of CANONICAL_KEYS) {
    const raw = terms[key];
    if (raw != null && String(raw).trim() !== '') {
      searchable[key] = String(raw).trim();
    }
  }
  return {terms, searchable};
}

/** 从条款中取标的（多标的以逗号分隔时保留原文） */
export function extractUnderlying(terms: Record<string, unknown> | null | undefined): string {
  return normalizeTerms(terms).searchable.underlying || '';
}

/** 读取条款 schema 版本；缺省视为 0（历史数据） */
export function readTermsSchemaVersion(terms: Record<string, unknown> | null | undefined): number {
  const v = terms && typeof terms === 'object' ? Number((terms as TermsBag)._schemaVersion) : NaN;
  return Number.isFinite(v) && v > 0 ? v : 0;
}
