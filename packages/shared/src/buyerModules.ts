import type {Organization} from './types';

/** 买方机构可开通的业务模块 */
export type BuyerBusinessModuleKey = 'rfq' | 'daily' | 'marketplace' | 'order' | 'lifecycle';

export type BuyerRfqFeature = 'create' | 'export' | 'share' | 'place_order';
export type BuyerDailyFeature = 'view' | 'place_order';
export type BuyerMarketplaceFeature = 'create' | 'join';
export type BuyerOrderFeature = 'approve' | 'amend' | 'export' | 'split';
export type BuyerLifecycleFeature = 'unwind' | 'export';

export type BuyerModuleFeatureKey =
  | BuyerRfqFeature
  | BuyerDailyFeature
  | BuyerMarketplaceFeature
  | BuyerOrderFeature
  | BuyerLifecycleFeature;

export interface BuyerModuleFeatureDef {
  key: string;
  label: string;
  description: string;
}

export interface BuyerBusinessModuleDef {
  key: BuyerBusinessModuleKey;
  label: string;
  description: string;
  /** 对应买方侧栏路由；询价与每日共用 /buyer/rfq */
  routes: string[];
  features: BuyerModuleFeatureDef[];
}

export interface BuyerModuleConfig {
  enabled: boolean;
  features: Record<string, boolean>;
}

/** 机构级业务模块配置：模块开关 + 子功能开关 */
export type BuyerBusinessModules = Record<BuyerBusinessModuleKey, BuyerModuleConfig>;

export const BUYER_BUSINESS_MODULE_CATALOG: BuyerBusinessModuleDef[] = [
  {
    key: 'rfq',
    label: '询价',
    description: '逐笔询价列表、发起询价、比价与对客报价图',
    routes: ['/buyer/rfq'],
    features: [
      {key: 'create', label: '发起询价', description: '新建询价单及重询过期报价'},
      {key: 'export', label: '询价导出', description: '自定义模板导出询价台账'},
      {key: 'share', label: '询价分享', description: '生成对客报价图片分享'},
      {key: 'place_order', label: '询价下单', description: '从已释放对客价提交订单（另需开通交易订单模块）'},
    ],
  },
  {
    key: 'daily',
    label: '每日报价',
    description: '晨间标准报价板查看与认购',
    routes: ['/buyer/rfq'],
    features: [
      {key: 'view', label: '查看报价板', description: '浏览已发布的每日标准报价'},
      {key: 'place_order', label: '每日板认购', description: '从每日报价板下单（另需开通交易订单模块）'},
    ],
  },
  {
    key: 'marketplace',
    label: 'Tap-on 拼单',
    description: '拼单市场：发起跟单与参团',
    routes: ['/buyer/marketplace'],
    features: [
      {key: 'create', label: '发起跟单', description: '从已释放询价或订单挂出 Tap-on 募集'},
      {key: 'join', label: '参团拼单', description: '向进行中的跟单提交参团金额'},
    ],
  },
  {
    key: 'order',
    label: '交易订单',
    description: '订单台账、内部审批、改单与拆账',
    routes: ['/buyer/orders'],
    features: [
      {key: 'approve', label: '内部审批', description: '审批通过或否决待审订单'},
      {key: 'amend', label: '改单 / 撤单', description: '按阶段修改执行参数或撤回未成交订单'},
      {key: 'export', label: '订单导出', description: '自定义模板导出订单台账'},
      {key: 'split', label: '母单拆账', description: '已成交母单按金额拆分至多位终端客户'},
    ],
  },
  {
    key: 'lifecycle',
    label: '存续',
    description: '已起息持仓、事件与提前平仓',
    routes: ['/buyer/positions'],
    features: [
      {key: 'unwind', label: '提前平仓', description: '对存续持仓发起二级回购平仓'},
      {key: 'export', label: '存续导出', description: '导出自有持仓台账'},
    ],
  },
];

const CATALOG_MAP = new Map(BUYER_BUSINESS_MODULE_CATALOG.map((m) => [m.key, m]));

export function getBuyerModuleDef(key: BuyerBusinessModuleKey): BuyerBusinessModuleDef | undefined {
  return CATALOG_MAP.get(key);
}

/** 生成「全模块 + 全子功能开通」的默认配置 */
export function defaultBuyerBusinessModules(): BuyerBusinessModules {
  const out = {} as BuyerBusinessModules;
  for (const mod of BUYER_BUSINESS_MODULE_CATALOG) {
    const features: Record<string, boolean> = {};
    for (const f of mod.features) features[f.key] = true;
    out[mod.key] = {enabled: true, features};
  }
  return out;
}

/**
 * 规范化机构配置：null/残缺 → 补齐缺省 true；未知 key 忽略。
 */
export function normalizeBuyerBusinessModules(raw: unknown): BuyerBusinessModules {
  const defaults = defaultBuyerBusinessModules();
  if (!raw || typeof raw !== 'object') return defaults;

  const input = raw as Record<string, unknown>;
  const out = {} as BuyerBusinessModules;

  for (const mod of BUYER_BUSINESS_MODULE_CATALOG) {
    const chunk = input[mod.key];
    if (!chunk || typeof chunk !== 'object') {
      out[mod.key] = defaults[mod.key];
      continue;
    }
    const row = chunk as {enabled?: unknown; features?: Record<string, unknown>};
    const features: Record<string, boolean> = {};
    for (const f of mod.features) {
      const v = row.features?.[f.key];
      features[f.key] = v === undefined ? true : Boolean(v);
    }
    out[mod.key] = {
      enabled: row.enabled === undefined ? true : Boolean(row.enabled),
      features,
    };
  }
  return out;
}

export function orgHasBuyerModule(
  org: Pick<Organization, 'buyerBusinessModules' | 'roleType'> | null | undefined,
  module: BuyerBusinessModuleKey,
): boolean {
  if (!org || org.roleType !== 'buyer') return true; // 非买方不套这套限制
  const cfg = normalizeBuyerBusinessModules(org.buyerBusinessModules);
  return cfg[module]?.enabled !== false;
}

export function orgHasBuyerFeature(
  org: Pick<Organization, 'buyerBusinessModules' | 'roleType'> | null | undefined,
  module: BuyerBusinessModuleKey,
  feature: string,
): boolean {
  if (!orgHasBuyerModule(org, module)) return false;
  if (!org || org.roleType !== 'buyer') return true;
  const cfg = normalizeBuyerBusinessModules(org.buyerBusinessModules);
  const v = cfg[module]?.features?.[feature];
  return v !== false;
}

/** 买方路由需要哪些模块至少开一个（询价页 = rfq 或 daily） */
export function buyerRouteRequiredModules(path: string): BuyerBusinessModuleKey[] | null {
  const p = path.split('?')[0];
  if (p === '/buyer/rfq') return ['rfq', 'daily'];
  if (p === '/buyer/marketplace') return ['marketplace'];
  if (p === '/buyer/orders') return ['order'];
  if (p === '/buyer/positions') return ['lifecycle'];
  return null; // 治理类页面不卡模块
}

export function orgCanAccessBuyerRoute(
  org: Pick<Organization, 'buyerBusinessModules' | 'roleType'> | null | undefined,
  path: string,
): boolean {
  const required = buyerRouteRequiredModules(path);
  if (!required) return true;
  // 业务路由在机构尚未解析时先拒绝，避免直链在 bootstrap 前误放行
  if (!org) return false;
  return required.some((m) => orgHasBuyerModule(org, m));
}

/** 已开通模块的中文缩略，用于机构卡片 */
export function summarizeBuyerModules(
  org: Pick<Organization, 'buyerBusinessModules' | 'roleType'> | null | undefined,
): string {
  if (!org || org.roleType !== 'buyer') return '';
  const cfg = normalizeBuyerBusinessModules(org.buyerBusinessModules);
  const labels = BUYER_BUSINESS_MODULE_CATALOG.filter((m) => cfg[m.key]?.enabled).map((m) => m.label);
  return labels.length ? labels.join(' · ') : '无业务模块';
}

export type BuyerApprovalDisableReason =
  | 'order_approval_switch'
  | 'order_module'
  | 'order_approve_feature';

/**
 * 检测本次机构更新是否在「关掉审批相关能力」。
 * 有待审单时应阻断这些变更，避免在途单无法扭转。
 */
export function detectDisablingBuyerApprovalCapability(input: {
  existingOrderApprovalEnabled?: boolean | null;
  nextOrderApprovalEnabled?: boolean;
  existingModules?: unknown;
  /** undefined = 本次不改模块配置 */
  nextModules?: unknown;
}): {disabling: boolean; reasons: BuyerApprovalDisableReason[]} {
  const reasons: BuyerApprovalDisableReason[] = [];

  const existingSwitchOn = input.existingOrderApprovalEnabled !== false;
  if (input.nextOrderApprovalEnabled !== undefined && existingSwitchOn && input.nextOrderApprovalEnabled === false) {
    reasons.push('order_approval_switch');
  }

  if (input.nextModules !== undefined) {
    const prev = normalizeBuyerBusinessModules(input.existingModules);
    const next = normalizeBuyerBusinessModules(input.nextModules);
    if (prev.order.enabled && !next.order.enabled) {
      reasons.push('order_module');
    } else if (prev.order.features.approve !== false && next.order.features.approve === false) {
      reasons.push('order_approve_feature');
    }
  }

  return {disabling: reasons.length > 0, reasons};
}

export function formatBuyerApprovalDisableBlockMessage(
  pendingCount: number,
  reasons: BuyerApprovalDisableReason[],
): string {
  const reasonLabels: Record<BuyerApprovalDisableReason, string> = {
    order_approval_switch: '交易订单审批开关',
    order_module: '交易订单模块',
    order_approve_feature: '内部审批子功能',
  };
  const what = reasons.map((r) => reasonLabels[r]).join('、');
  return `该机构仍有 ${pendingCount} 笔待内部审批订单，须全部审批通过或否决后，才能关闭：${what}。`;
}
