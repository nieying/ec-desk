import type {AuthUser} from './auth';
import type {Side} from './types';

export type ExportModule = 'rfq' | 'order';
export type ExportFormat = 'xlsx' | 'csv';
export type ExportTemplateScope = 'personal' | 'org';

export interface ExportFieldDef {
  key: string;
  label: string;
  group: string;
  allowedSides: Side[];
  requiresInternalPrice?: boolean;
  defaultWidth?: number;
}

export interface ExportColumnConfig {
  key: string;
  label?: string;
}

export interface ExportTemplateRecord {
  id: string;
  module: ExportModule;
  name: string;
  scope: ExportTemplateScope;
  orgId: string;
  ownerUserId: string;
  ownerName?: string;
  columns: ExportColumnConfig[];
  isDefault: boolean;
  isPreset?: boolean;
  createdAt: string;
  updatedAt: string;
}

export const RFQ_EXPORT_FIELDS: ExportFieldDef[] = [
  // 基本信息
  {key: 'code', label: '询价单号', group: '基本信息', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'createdAt', label: '询价时间', group: '基本信息', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 18},
  {key: 'statusLabel', label: '询价状态', group: '基本信息', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'buyerOrgName', label: '买方机构', group: '参与方', allowedSides: ['buyer', 'desk'], defaultWidth: 18},
  {key: 'advisorName', label: '负责投顾 / 下单人', group: '参与方', allowedSides: ['buyer', 'desk'], defaultWidth: 16},
  {key: 'endClientName', label: '意向终端客户', group: '参与方', allowedSides: ['buyer', 'desk'], defaultWidth: 20},
  {key: 'contractName', label: '签约通道', group: '参与方', allowedSides: ['buyer', 'desk'], defaultWidth: 22},
  {key: 'contractModeLabel', label: '通道类型', group: '参与方', allowedSides: ['buyer', 'desk'], defaultWidth: 14},
  // 产品与条款
  {key: 'productName', label: '产品名称', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'productCode', label: '产品代码', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 12},
  {key: 'underlying', label: '挂钩标的', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 22},
  {key: 'tenor', label: '产品期限', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 10},
  {key: 'notional', label: '意向规模/股数', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'currency', label: '计价币种', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 10},
  {key: 'strike', label: '执行价 (Strike %)', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'ko', label: '敲出价 (KO %)', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'ki', label: '敲入障碍 (KI %)', group: '产品与条款', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'solveTitle', label: '求解项', group: '报价与定价', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  // 报价与定价
  {key: 'quoteCount', label: '已回价家数', group: '报价与定价', allowedSides: ['buyer', 'desk'], defaultWidth: 12},
  {key: 'bestIssuer', label: '最优报价发行商', group: '报价与定价', allowedSides: ['buyer', 'desk'], defaultWidth: 18},
  {key: 'bestClientPrice', label: '最优对客价', group: '报价与定价', allowedSides: ['buyer', 'desk'], defaultWidth: 14},
  {key: 'allQuotesSummary', label: '各家报价明细汇总', group: '报价与定价', allowedSides: ['buyer', 'desk'], defaultWidth: 34},
  {key: 'bestNakedPrice', label: '最优内部裸价', group: '内部财务 (仅授权)', allowedSides: ['desk', 'issuer'], requiresInternalPrice: true, defaultWidth: 14},
  {key: 'bestUf', label: '最优通道 UF', group: '内部财务 (仅授权)', allowedSides: ['desk'], requiresInternalPrice: true, defaultWidth: 12},
  {key: 'claimedByDesk', label: '认领交易员', group: '内部财务 (仅授权)', allowedSides: ['desk'], defaultWidth: 14},
];

export const ORDER_EXPORT_FIELDS: ExportFieldDef[] = [
  // 基本与状态
  {key: 'code', label: '订单编号', group: '基本与状态', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'createdAt', label: '下单时间', group: '基本与状态', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 18},
  {key: 'statusLabel', label: '订单状态', group: '基本与状态', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 18},
  {key: 'sourceLabel', label: '订单来源', group: '基本与状态', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'directionLabel', label: '交易方向', group: '基本与状态', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 12},
  {key: 'placedByModeLabel', label: '下单模式', group: '基本与状态', allowedSides: ['buyer', 'desk'], defaultWidth: 16},
  // 参与方与托管
  {key: 'buyerOrgName', label: '买方机构', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 18},
  {key: 'advisorName', label: '负责投顾', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 16},
  {key: 'endClientName', label: '终端客户', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 20},
  {key: 'suitabilityLabel', label: '适当性结论', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 14},
  {key: 'custodianName', label: '交收托管行', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 16},
  {key: 'custodianStatusLabel', label: '托管交割进度', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 16},
  {key: 'issuerName', label: '出票发行商', group: '参与方与托管', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 18},
  {key: 'contractName', label: '签约通道', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 22},
  {key: 'contractModeLabel', label: '通道类型', group: '参与方与托管', allowedSides: ['buyer', 'desk'], defaultWidth: 14},
  // 产品、执行与规模
  {key: 'productName', label: '产品名称', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'productCode', label: '产品代码', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 12},
  {key: 'underlying', label: '挂钩标的', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 22},
  {key: 'tenor', label: '产品期限', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 10},
  {key: 'orderTypeLabel', label: '下单方式', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'limitPriceInfo', label: '限价条件', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 18},
  {key: 'settlementTypeLabel', label: '交割方式', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 12},
  {key: 'notional', label: '名义本金', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'currency', label: '结算币种', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 10},
  {key: 'sharesInfo', label: '接股数量 (AQ/DQ/VAN)', group: '产品与执行', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 18},
  // 价格与内部财务
  {key: 'clientPrice', label: '锁定对客价', group: '价格与财务', allowedSides: ['buyer', 'desk'], defaultWidth: 14},
  {key: 'nakedPrice', label: '发行商内部裸价', group: '价格与财务', allowedSides: ['desk', 'issuer'], requiresInternalPrice: true, defaultWidth: 14},
  {key: 'uf', label: '分销加点 UF (%)', group: '价格与财务', allowedSides: ['desk'], requiresInternalPrice: true, defaultWidth: 14},
  {key: 'grossMargin', label: '平台毛利 (%)', group: '价格与财务', allowedSides: ['desk'], requiresInternalPrice: true, defaultWidth: 14},
  {key: 'ufAmount', label: '预估毛利金额', group: '价格与财务', allowedSides: ['desk'], requiresInternalPrice: true, defaultWidth: 16},
  {key: 'ibRebateBps', label: 'IB 返佣 (bps)', group: '价格与财务', allowedSides: ['desk'], requiresInternalPrice: true, defaultWidth: 14},
  // 定盘、证券代码与关键日期
  {key: 'isin', label: 'ISIN 编码', group: '定盘与交割', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 16},
  {key: 'valoren', label: 'Valoren', group: '定盘与交割', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'fixingPricesText', label: '期初定盘价 (Fixing)', group: '定盘与交割', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 24},
  {key: 'tradeDate', label: '交易日 (Trade Date)', group: '定盘与交割', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'issueDate', label: '起息日 (Issue Date)', group: '定盘与交割', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'finalValuationDate', label: '最终估值日', group: '定盘与交割', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'maturityDate', label: '到期日 (Maturity Date)', group: '定盘与交割', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 14},
  {key: 'bestExecutionSummary', label: 'Best Execution 比价留痕', group: '合规与留痕', allowedSides: ['buyer', 'desk'], defaultWidth: 32},
  {key: 'modCount', label: '变更审计次数', group: '合规与留痕', allowedSides: ['buyer', 'desk', 'issuer'], defaultWidth: 12},
];

export function getExportFieldCatalog(module: ExportModule): ExportFieldDef[] {
  return module === 'rfq' ? RFQ_EXPORT_FIELDS : ORDER_EXPORT_FIELDS;
}

/** 按当前用户的业务边与内部价权限严格过滤允许导出的字段池 */
export function getAllowedExportFields(
  module: ExportModule,
  user: Pick<AuthUser, 'side' | 'canViewInternalPrice'>,
): ExportFieldDef[] {
  return getExportFieldCatalog(module).filter((f) => {
    if (!f.allowedSides.includes(user.side)) return false;
    if (f.requiresInternalPrice && !user.canViewInternalPrice) return false;
    return true;
  });
}

/** 校验并规范化前端提交的导出列配置（自动剔除越权字段或未知字段） */
export function sanitizeExportColumns(
  module: ExportModule,
  columns: ExportColumnConfig[],
  user: Pick<AuthUser, 'side' | 'canViewInternalPrice'>,
): {valid: Array<{key: string; label: string; width: number}>; rejectedKeys: string[]} {
  const allowed = getAllowedExportFields(module, user);
  const allowedMap = new Map(allowed.map((f) => [f.key, f]));
  const valid: Array<{key: string; label: string; width: number}> = [];
  const rejectedKeys: string[] = [];
  const seen = new Set<string>();

  for (const col of columns) {
    const def = allowedMap.get(col.key);
    if (!def) {
      rejectedKeys.push(col.key);
      continue;
    }
    if (seen.has(col.key)) continue;
    seen.add(col.key);
    valid.push({
      key: def.key,
      label: col.label?.trim() || def.label,
      width: def.defaultWidth || 16,
    });
  }

  return {valid, rejectedKeys};
}

/** 内置开箱即用预设导出模板（按角色自动过滤越权列） */
export function getDefaultExportPresets(
  module: ExportModule,
  user: Pick<AuthUser, 'side' | 'canViewInternalPrice'>,
): ExportTemplateRecord[] {
  const allowedKeys = new Set(getAllowedExportFields(module, user).map((f) => f.key));
  const filterCols = (keys: string[]): ExportColumnConfig[] =>
    keys.filter((k) => allowedKeys.has(k)).map((k) => ({key: k}));

  const presets: Array<{id: string; name: string; sides: Side[]; keys: string[]}> =
    module === 'rfq'
      ? [
          {
            id: 'preset-rfq-standard',
            name: '标准询价明细（默认）',
            sides: ['buyer', 'desk', 'issuer'],
            keys: [
              'code',
              'createdAt',
              'statusLabel',
              'buyerOrgName',
              'endClientName',
              'productName',
              'underlying',
              'tenor',
              'notional',
              'currency',
              'solveTitle',
              'quoteCount',
              'bestIssuer',
              'bestClientPrice',
              'bestNakedPrice',
              'bestUf',
              'allQuotesSummary',
            ],
          },
          {
            id: 'preset-rfq-client-brief',
            name: '对客报价汇总简表',
            sides: ['buyer', 'desk'],
            keys: [
              'code',
              'endClientName',
              'productName',
              'underlying',
              'tenor',
              'notional',
              'currency',
              'strike',
              'ko',
              'ki',
              'solveTitle',
              'bestIssuer',
              'bestClientPrice',
            ],
          },
        ]
      : [
          {
            id: 'preset-order-standard',
            name: '标准交易订单台账（默认）',
            sides: ['buyer', 'desk', 'issuer'],
            keys: [
              'code',
              'createdAt',
              'statusLabel',
              'placedByModeLabel',
              'buyerOrgName',
              'endClientName',
              'issuerName',
              'contractModeLabel',
              'productName',
              'underlying',
              'tenor',
              'orderTypeLabel',
              'notional',
              'currency',
              'clientPrice',
              'nakedPrice',
              'uf',
              'isin',
              'custodianName',
              'custodianStatusLabel',
              'tradeDate',
              'issueDate',
              'maturityDate',
            ],
          },
          {
            id: 'preset-order-settlement',
            name: '托管交割与 ISIN 定盘清单',
            sides: ['buyer', 'desk', 'issuer'],
            keys: [
              'code',
              'statusLabel',
              'endClientName',
              'custodianName',
              'custodianStatusLabel',
              'issuerName',
              'productName',
              'underlying',
              'notional',
              'currency',
              'isin',
              'valoren',
              'fixingPricesText',
              'tradeDate',
              'issueDate',
              'finalValuationDate',
              'maturityDate',
            ],
          },
          {
            id: 'preset-order-finance',
            name: '分销台毛利与 IB 返佣台账',
            sides: ['desk'],
            keys: [
              'code',
              'createdAt',
              'statusLabel',
              'buyerOrgName',
              'endClientName',
              'issuerName',
              'contractName',
              'productName',
              'notional',
              'currency',
              'nakedPrice',
              'uf',
              'clientPrice',
              'grossMargin',
              'ufAmount',
              'ibRebateBps',
            ],
          },
          {
            id: 'preset-order-compliance',
            name: '合规 Best Execution 与适当性留档',
            sides: ['buyer', 'desk'],
            keys: [
              'code',
              'createdAt',
              'placedByModeLabel',
              'buyerOrgName',
              'advisorName',
              'endClientName',
              'suitabilityLabel',
              'productName',
              'underlying',
              'notional',
              'currency',
              'issuerName',
              'clientPrice',
              'bestExecutionSummary',
              'modCount',
            ],
          },
        ];

  return presets
    .filter((p) => p.sides.includes(user.side))
    .map((p, idx) => ({
      id: p.id,
      module,
      name: p.name,
      scope: 'org' as const,
      orgId: 'system',
      ownerUserId: 'system',
      ownerName: '系统内置',
      columns: filterCols(p.keys),
      isDefault: idx === 0,
      isPreset: true,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    }));
}
