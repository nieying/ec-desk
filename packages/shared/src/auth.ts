import type {Side} from './types';

export type Permission =
  | 'rfq:read'
  | 'rfq:create'
  | 'rfq:dispatch'
  | 'rfq:reply'
  | 'rfq:release'
  | 'daily:read'
  | 'daily:manage'
  | 'marketplace:read'
  | 'marketplace:create'
  | 'marketplace:join'
  | 'marketplace:manage'
  | 'order:read'
  | 'order:create'
  | 'order:approve'
  | 'order:last_look'
  | 'order:settle'
  | 'order:offline_create'
  | 'lifecycle:read'
  | 'lifecycle:observe'
  | 'client:read'
  | 'client:manage'
  | 'finance:read'
  | 'catalog:read'
  | 'catalog:manage'
  | 'org:read'
  | 'org:manage'
  | 'user:read'
  | 'user:manage'
  | 'audit:read'
  | 'system:reset';

export type DataScope = 'self' | 'covered_orgs' | 'org' | 'all';

export type RoleCode =
  | 'buyer_advisor'
  | 'buyer_cio'
  | 'buyer_compliance'
  | 'buyer_ops'
  | 'buyer_admin'
  | 'desk_sales'
  | 'desk_trader'
  | 'desk_ops'
  | 'desk_control'
  | 'desk_finance'
  | 'desk_product'
  | 'desk_admin'
  | 'issuer_quoter'
  | 'issuer_ops'
  | 'issuer_calc_agent'
  | 'issuer_admin';

export interface RoleDef {
  code: RoleCode;
  side: Side;
  name: string;
  description: string;
  permissions: Permission[];
  canViewInternalPrice: boolean;
  defaultDataScope: DataScope;
  isSystem: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  orgId: string;
  orgName: string;
  side: Side;
  roleCode: RoleCode;
  roleName: string;
  permissions: Permission[];
  canViewInternalPrice: boolean;
  dataScope: DataScope;
  coveredOrgIds: string[];
  mustChangePassword: boolean;
  totpEnabled: boolean;
  status: 'active' | 'disabled';
}

export interface UserRecord extends AuthUser {
  lastLoginAt?: string;
  createdAt: string;
  lockedUntil?: string;
}

export interface AuditLogRecord {
  id: string;
  actorUserId?: string;
  actorEmail?: string;
  actorRole?: string;
  actorSide: string;
  actorOrgId: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  ip?: string;
  createdAt: string;
}

export interface LoginResponse {
  status: 'authenticated' | 'totp_required';
  accessToken?: string;
  challengeToken?: string;
  user?: AuthUser;
}

export interface TotpSetupResponse {
  secret: string;
  otpauthUrl: string;
}

export const SYSTEM_ROLES: RoleDef[] = [
  // ======================== 买方岗位 ========================
  {
    code: 'buyer_advisor',
    side: 'buyer',
    name: '投资顾问 / PM / RM',
    description: '对名下终端客户发起询价、拼单和接受对客价下单；默认仅看自己负责的客户。',
    permissions: [
      'rfq:read',
      'rfq:create',
      'daily:read',
      'marketplace:read',
      'marketplace:create',
      'marketplace:join',
      'order:read',
      'order:create',
      'lifecycle:read',
      'client:read',
      'client:manage',
    ],
    canViewInternalPrice: false,
    defaultDataScope: 'self',
    isSystem: true,
  },
  {
    code: 'buyer_cio',
    side: 'buyer',
    name: '投资总监 / CIO / 审批人',
    description: '查看全机构询价、订单与持仓，审批大额、高杠杆或复杂产品订单。',
    permissions: [
      'rfq:read',
      'rfq:create',
      'daily:read',
      'marketplace:read',
      'marketplace:create',
      'marketplace:join',
      'order:read',
      'order:create',
      'order:approve',
      'lifecycle:read',
      'client:read',
    ],
    canViewInternalPrice: false,
    defaultDataScope: 'org',
    isSystem: true,
  },
  {
    code: 'buyer_compliance',
    side: 'buyer',
    name: '买方合规 / 适当性',
    description: '核对专业投资者身份与适当性，可否决不合规订单，不可修改价格或新建询价。',
    permissions: ['rfq:read', 'order:read', 'order:approve', 'lifecycle:read', 'client:read', 'client:manage'],
    canViewInternalPrice: false,
    defaultDataScope: 'org',
    isSystem: true,
  },
  {
    code: 'buyer_ops',
    side: 'buyer',
    name: '买方运营',
    description: '核对已成交订单、托管账户与存续事件，不发起询价与下单。',
    permissions: ['order:read', 'lifecycle:read', 'client:read'],
    canViewInternalPrice: false,
    defaultDataScope: 'org',
    isSystem: true,
  },
  {
    code: 'buyer_admin',
    side: 'buyer',
    name: '买方机构管理员',
    description: '管理本机构用户、岗位与客户归属；不能越权开启分销台未开通的产品或发行商。',
    permissions: ['rfq:read', 'order:read', 'lifecycle:read', 'client:read', 'client:manage', 'user:read', 'user:manage'],
    canViewInternalPrice: false,
    defaultDataScope: 'org',
    isSystem: true,
  },

  // ======================== 分销台岗位 ========================
  {
    code: 'desk_sales',
    side: 'desk',
    name: '覆盖销售',
    description: '服务指定覆盖的买方机构，跟进询价、改条款、拼单与订单进度。',
    permissions: [
      'rfq:read',
      'daily:read',
      'marketplace:read',
      'marketplace:create',
      'order:read',
      'lifecycle:read',
      'client:read',
      'org:read',
    ],
    canViewInternalPrice: false,
    defaultDataScope: 'covered_orgs',
    isSystem: true,
  },
  {
    code: 'desk_trader',
    side: 'desk',
    name: '交易台 / 询价台',
    description: '向多家发行商拆单询价、查看内部裸价、加 UF 释放对客价、管理 Marketplace 与线下/二级补单。',
    permissions: [
      'rfq:read',
      'rfq:dispatch',
      'rfq:reply',
      'rfq:release',
      'daily:read',
      'daily:manage',
      'marketplace:read',
      'marketplace:create',
      'marketplace:manage',
      'order:read',
      'order:last_look',
      'order:offline_create',
      'lifecycle:read',
      'client:read',
      'catalog:read',
      'org:read',
    ],
    canViewInternalPrice: true,
    defaultDataScope: 'all',
    isSystem: true,
  },
  {
    code: 'desk_ops',
    side: 'desk',
    name: '运营 / 存续运营',
    description: '核对成交、分配或复核 ISIN 并起息、跟踪存续观察与票息交割；不修改询价价格与 UF。',
    permissions: ['order:read', 'order:settle', 'lifecycle:read', 'lifecycle:observe', 'client:read', 'org:read'],
    canViewInternalPrice: false,
    defaultDataScope: 'all',
    isSystem: true,
  },
  {
    code: 'desk_control',
    side: 'desk',
    name: '合规 / 信用限额',
    description: '审查授信、集中度与销售适当性，可拦截或否决不合规订单，不改价格也不代发询价。',
    permissions: ['rfq:read', 'order:read', 'order:approve', 'lifecycle:read', 'client:read', 'org:read', 'audit:read'],
    canViewInternalPrice: false,
    defaultDataScope: 'all',
    isSystem: true,
  },
  {
    code: 'desk_finance',
    side: 'desk',
    name: '收入 / 财务',
    description: '查看内部价、UF、毛利与 IB 返佣台账用于月结对账，不参与报价与下单。',
    permissions: ['order:read', 'finance:read', 'org:read'],
    canViewInternalPrice: true,
    defaultDataScope: 'all',
    isSystem: true,
  },
  {
    code: 'desk_product',
    side: 'desk',
    name: '结构 / 产品经理',
    description: '维护产品参数原子字典与产品定义规则，不逐笔接单。',
    permissions: ['catalog:read', 'catalog:manage', 'org:read'],
    canViewInternalPrice: false,
    defaultDataScope: 'all',
    isSystem: true,
  },
  {
    code: 'desk_admin',
    side: 'desk',
    name: '平台管理员',
    description: '管理三边机构准入、白名单、全平台用户与岗位授权及操作审计日志。',
    permissions: [
      'rfq:read',
      'rfq:dispatch',
      'rfq:reply',
      'rfq:release',
      'daily:read',
      'daily:manage',
      'marketplace:read',
      'marketplace:create',
      'marketplace:manage',
      'order:read',
      'order:approve',
      'order:last_look',
      'order:settle',
      'order:offline_create',
      'lifecycle:read',
      'lifecycle:observe',
      'client:read',
      'client:manage',
      'finance:read',
      'catalog:read',
      'catalog:manage',
      'org:read',
      'org:manage',
      'user:read',
      'user:manage',
      'audit:read',
      'system:reset',
    ],
    canViewInternalPrice: true,
    defaultDataScope: 'all',
    isSystem: true,
  },

  // ======================== 发行商岗位 ========================
  {
    code: 'issuer_quoter',
    side: 'issuer',
    name: '报价员 / 定价交易员',
    description: '处理发给本行的询价收件箱，回传内部裸价或拒单，并处理本行订单 Last Look。',
    permissions: ['rfq:read', 'rfq:reply', 'order:read', 'order:last_look'],
    canViewInternalPrice: true,
    defaultDataScope: 'org',
    isSystem: true,
  },
  {
    code: 'issuer_ops',
    side: 'issuer',
    name: '发行运营',
    description: '为本行已确认成交订单分配 ISIN / Valoren 并起息，确认交割路径。',
    permissions: ['order:read', 'order:settle'],
    canViewInternalPrice: false,
    defaultDataScope: 'org',
    isSystem: true,
  },
  {
    code: 'issuer_calc_agent',
    side: 'issuer',
    name: '计算代理人',
    description: '仅查看本行担任计算代理人的存续票据，提交官方观察水平与敲出/票息确认。',
    permissions: ['lifecycle:read', 'lifecycle:observe'],
    canViewInternalPrice: false,
    defaultDataScope: 'org',
    isSystem: true,
  },
  {
    code: 'issuer_admin',
    side: 'issuer',
    name: '发行商管理员',
    description: '管理本行用户、岗位授权与报价配置。',
    permissions: ['rfq:read', 'order:read', 'lifecycle:read', 'user:read', 'user:manage'],
    canViewInternalPrice: true,
    defaultDataScope: 'org',
    isSystem: true,
  },
];

export function hasPermission(user: Pick<AuthUser, 'permissions'> | null | undefined, perm: Permission): boolean {
  if (!user) return false;
  return user.permissions.includes(perm);
}

export function hasAnyPermission(
  user: Pick<AuthUser, 'permissions'> | null | undefined,
  perms: Permission[],
): boolean {
  if (!user) return false;
  if (!perms.length) return true;
  return perms.some((p) => user.permissions.includes(p));
}

export function defaultHomeRouteForUser(user: Pick<AuthUser, 'side' | 'permissions'>): string {
  if (user.side === 'buyer') {
    if (hasPermission(user, 'rfq:read')) return '/buyer/rfq';
    if (hasPermission(user, 'order:read')) return '/buyer/orders';
    if (hasPermission(user, 'lifecycle:read')) return '/buyer/positions';
    if (hasPermission(user, 'user:read')) return '/admin/users';
    return '/buyer/clients';
  }
  if (user.side === 'desk') {
    if (hasPermission(user, 'rfq:read')) return '/desk/rfq';
    if (hasPermission(user, 'order:read')) return '/desk/orders';
    if (hasPermission(user, 'lifecycle:read')) return '/desk/lifecycle';
    if (hasPermission(user, 'finance:read')) return '/desk/revenue';
    if (hasPermission(user, 'catalog:read')) return '/params';
    if (hasPermission(user, 'user:read')) return '/admin/users';
    return '/desk/orgs';
  }
  // issuer
  if (hasPermission(user, 'rfq:read')) return '/issuer/rfq';
  if (hasPermission(user, 'order:read')) return '/issuer/orders';
  if (hasPermission(user, 'lifecycle:read')) return '/issuer/lifecycle';
  return '/admin/users';
}
