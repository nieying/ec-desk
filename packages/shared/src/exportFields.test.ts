import {describe, expect, it} from 'vitest';
import {
  getAllowedExportFields,
  getDefaultExportPresets,
  sanitizeExportColumns,
} from './exportFields';

describe('自定义模板导出字段权限与三边防泄露校验', () => {
  it('买方角色严禁导出发行商裸价、UF、毛利与 IB 返佣字段', () => {
    const buyerUser = {side: 'buyer' as const, canViewInternalPrice: false};
    const fields = getAllowedExportFields('order', buyerUser);
    const keys = fields.map((f) => f.key);
    expect(keys).toContain('clientPrice');
    expect(keys).toContain('endClientName');
    expect(keys).toContain('bestExecutionSummary');
    expect(keys).not.toContain('nakedPrice');
    expect(keys).not.toContain('uf');
    expect(keys).not.toContain('grossMargin');
    expect(keys).not.toContain('ufAmount');
    expect(keys).not.toContain('ibRebateBps');

    const {valid, rejectedKeys} = sanitizeExportColumns(
      'order',
      [
        {key: 'code', label: 'Order #'},
        {key: 'clientPrice'},
        {key: 'nakedPrice'},
        {key: 'uf'},
      ],
      buyerUser,
    );
    expect(valid.map((c) => c.key)).toEqual(['code', 'clientPrice']);
    expect(valid[0].label).toBe('Order #');
    expect(rejectedKeys).toEqual(['nakedPrice', 'uf']);
  });

  it('发行商角色严禁导出买方客户名、Best Execution 与 UF', () => {
    const issuerUser = {side: 'issuer' as const, canViewInternalPrice: true};
    const keys = getAllowedExportFields('order', issuerUser).map((f) => f.key);
    expect(keys).toContain('nakedPrice');
    expect(keys).toContain('isin');
    expect(keys).not.toContain('endClientName');
    expect(keys).not.toContain('clientPrice');
    expect(keys).not.toContain('uf');
    expect(keys).not.toContain('bestExecutionSummary');
  });

  it('分销台授权岗位可导出完整内部毛利与返佣字段，且自带财务预设模板', () => {
    const deskUser = {side: 'desk' as const, canViewInternalPrice: true};
    const keys = getAllowedExportFields('order', deskUser).map((f) => f.key);
    expect(keys).toContain('nakedPrice');
    expect(keys).toContain('uf');
    expect(keys).toContain('ufAmount');
    expect(keys).toContain('ibRebateBps');

    const presets = getDefaultExportPresets('order', deskUser);
    expect(presets.some((p) => p.id === 'preset-order-finance')).toBe(true);
    const buyerPresets = getDefaultExportPresets('order', {side: 'buyer', canViewInternalPrice: false});
    expect(buyerPresets.some((p) => p.id === 'preset-order-finance')).toBe(false);
  });
});
