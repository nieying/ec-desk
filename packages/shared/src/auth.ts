import type {OrgRoleType, Side} from './types';
import {orgCanAccessBuyerRoute, type BuyerBusinessModules} from './buyerModules';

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
  | 'order:amend'
  | 'order:approve'
  | 'order:last_look'
  | 'order:confirm_ts'
  | 'order:custodian'
  | 'order:split'
  | 'order:settle'
  | 'order:unwind'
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
  | 'contract:read'
  | 'contract:manage'
  | 'user:read'
  | 'user:manage'
  | 'audit:read'
  | 'system:reset';

export type DataScope = 'self' | 'covered_orgs' | 'org' | 'all';

export type SystemRoleCode =
  | 'buyer_admin'
  | 'buyer_advisor'
  | 'buyer_end_client'
  | 'desk_trader'
  | 'desk_admin'
  | 'issuer_quoter';

export type RoleCode = SystemRoleCode | (string & {});

export type PermissionGroupKey =
  | 'rfq'
  | 'marketplace'
  | 'order'
  | 'lifecycle'
  | 'client'
  | 'governance';

export interface PermissionMeta {
  key: Permission;
  group: PermissionGroupKey;
  groupLabel: string;
  label: string;
  description: string;
  allowedSides: Side[];
}

export const PERMISSION_GROUPS: Array<{key: PermissionGroupKey; label: string}> = [
  {key: 'rfq', label: '询价与每日报价'},
  {key: 'marketplace', label: 'Tap-on / Marketplace 拼单'},
  {key: 'order', label: '订单与成交执行'},
  {key: 'lifecycle', label: '存续与观察事件'},
  {key: 'client', label: '终端客户与交易合约'},
  {key: 'governance', label: '财务、产品与平台治理'},
];

export const PERMISSION_CATALOG: PermissionMeta[] = [
  // 询价与每日报价
  {key: 'rfq:read', group: 'rfq', groupLabel: '询价与每日报价', label: '查看询价', description: '浏览可见范围内的询价列表与详情', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'rfq:create', group: 'rfq', groupLabel: '询价与每日报价', label: '发起询价', description: '新建询价单及重询过期报价', allowedSides: ['buyer']},
  {key: 'rfq:dispatch', group: 'rfq', groupLabel: '询价与每日报价', label: '拆单派发', description: '认领买方询价并拆发给多家发行商', allowedSides: ['desk']},
  {key: 'rfq:reply', group: 'rfq', groupLabel: '询价与每日报价', label: '回传报价', description: '回传发行商裸价、拒报或模拟自动报价', allowedSides: ['desk', 'issuer']},
  {key: 'rfq:release', group: 'rfq', groupLabel: '询价与每日报价', label: '加 UF 释放', description: '在裸价上加 UF 并释放/撤回对客报价', allowedSides: ['desk']},
  {key: 'daily:read', group: 'rfq', groupLabel: '询价与每日报价', label: '看每日报价', description: '查看每日批量标准报价板', allowedSides: ['buyer', 'desk']},
  {key: 'daily:manage', group: 'rfq', groupLabel: '询价与每日报价', label: '管每日报价', description: '调整每日报价 UF 及上/下架发布状态', allowedSides: ['desk']},

  // Tap-on / Marketplace
  {key: 'marketplace:read', group: 'marketplace', groupLabel: 'Tap-on / Marketplace 拼单', label: '查看拼单池', description: '查看 Marketplace 跟单募集与拼单进度', allowedSides: ['buyer', 'desk']},
  {key: 'marketplace:create', group: 'marketplace', groupLabel: 'Tap-on / Marketplace 拼单', label: '发起跟单', description: '从已释放询价或成交订单发起 Tap-on 募集', allowedSides: ['buyer', 'desk']},
  {key: 'marketplace:join', group: 'marketplace', groupLabel: 'Tap-on / Marketplace 拼单', label: '提交拼单', description: '向进行中的跟单提交参团金额', allowedSides: ['buyer']},
  {key: 'marketplace:manage', group: 'marketplace', groupLabel: 'Tap-on / Marketplace 拼单', label: '管理拼单', description: '审核参团、改价/面额、成团确认与下架', allowedSides: ['desk']},

  // 订单与成交执行
  {key: 'order:read', group: 'order', groupLabel: '订单与成交执行', label: '查看订单', description: '查看可见范围内的订单、进度条、TS 文档与变更记录', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'order:create', group: 'order', groupLabel: '订单与成交执行', label: '提交订单', description: '接受对客报价下单及回应发行商重报', allowedSides: ['buyer']},
  {key: 'order:amend', group: 'order', groupLabel: '订单与成交执行', label: '修改/撤回订单', description: '按阶段边界修改执行参数/客户托管或撤回未成交订单并留痕', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'order:approve', group: 'order', groupLabel: '订单与成交执行', label: '审批订单', description: '审批通过或否决超额/高风险待审订单', allowedSides: ['buyer', 'desk']},
  {key: 'order:last_look', group: 'order', groupLabel: '订单与成交执行', label: '成交确认 / 代录回执', description: '发行商/分销台确认成交、重报或拒单；买方仅限对自有直签合约 (own) 代录发行商回执', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'order:confirm_ts', group: 'order', groupLabel: '订单与成交执行', label: '定盘与确认 TS', description: '录入期初定盘价、上传 Final TS、分配 ISIN 并核对官方观察日历（买方仅限自有直签合约）', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'order:custodian', group: 'order', groupLabel: '订单与成交执行', label: '托管交割指令', description: '发送托管交割指令并推进托管行确认状态', allowedSides: ['buyer', 'desk']},
  {key: 'order:split', group: 'order', groupLabel: '订单与成交执行', label: '母单拆分子单', description: '将已成交母单按金额拆分分配至多位终端客户与托管行', allowedSides: ['buyer', 'desk']},
  {key: 'order:settle', group: 'order', groupLabel: '订单与成交执行', label: '起息赋码', description: '确认交割并将订单正式起息转入存续引擎（买方仅限自有直签合约）', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'order:unwind', group: 'order', groupLabel: '订单与成交执行', label: '提前平仓/赎回', description: '对存续中持仓发起二级回购提前平仓订单', allowedSides: ['buyer', 'desk']},
  {key: 'order:offline_create', group: 'order', groupLabel: '订单与成交执行', label: '线下/二级补录', description: '补录电话/邮件成交或存量票据二级转卖订单', allowedSides: ['desk']},

  // 存续与观察事件
  {key: 'lifecycle:read', group: 'lifecycle', groupLabel: '存续与观察事件', label: '查看存续', description: '查看已起息持仓、敲入标记与派息/交割事件', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'lifecycle:observe', group: 'lifecycle', groupLabel: '存续与观察事件', label: '录入观察', description: '提交观察日官方价格并触发敲出/敲入/到期结算', allowedSides: ['desk', 'issuer']},

  // 终端客户与交易合约
  {key: 'client:read', group: 'client', groupLabel: '终端客户与交易合约', label: '查看终端客户', description: '查看 End Client 资料、托管账号与风险等级', allowedSides: ['buyer', 'desk']},
  {key: 'client:manage', group: 'client', groupLabel: '终端客户与交易合约', label: '维护终端客户', description: '新增与维护终端客户及其托管信息', allowedSides: ['buyer', 'desk']},
  {key: 'contract:read', group: 'client', groupLabel: '终端客户与交易合约', label: '查看交易合约', description: '查看机构绑定的平台分销与自有直签合约', allowedSides: ['buyer', 'desk']},
  {key: 'contract:manage', group: 'client', groupLabel: '终端客户与交易合约', label: '配置交易合约', description: '新增或编辑机构交易合约（受平台白名单边界约束）', allowedSides: ['buyer', 'desk']},

  // 财务、产品与平台治理
  {key: 'finance:read', group: 'governance', groupLabel: '财务、产品与平台治理', label: '财务毛利台账', description: '查看 UF、毛利与外部介绍人 IB 返佣台账', allowedSides: ['desk']},
  {key: 'catalog:read', group: 'governance', groupLabel: '财务、产品与平台治理', label: '查看产品字典', description: '只读查看参数原子字典与产品定义', allowedSides: ['desk']},
  {key: 'catalog:manage', group: 'governance', groupLabel: '财务、产品与平台治理', label: '编辑产品字典', description: '新增/修改参数原子与产品条款模板', allowedSides: ['desk']},
  {key: 'org:read', group: 'governance', groupLabel: '财务、产品与平台治理', label: '查看机构准入', description: '查看签约机构清单、白名单与风控额度', allowedSides: ['desk']},
  {key: 'org:manage', group: 'governance', groupLabel: '财务、产品与平台治理', label: '管理机构准入', description: '开户建机构、调整产品/发行商白名单与额度', allowedSides: ['desk']},
  {key: 'user:read', group: 'governance', groupLabel: '财务、产品与平台治理', label: '查看用户岗位', description: '查看管辖范围内的用户账号与岗位权限矩阵', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'user:manage', group: 'governance', groupLabel: '财务、产品与平台治理', label: '管理用户权限', description: '开通/停用账号、分配岗位、重置密码/2FA 及配置权限组', allowedSides: ['buyer', 'desk', 'issuer']},
  {key: 'audit:read', group: 'governance', groupLabel: '财务、产品与平台治理', label: '查看审计日志', description: '追溯登录与全链路业务操作留痕', allowedSides: ['desk']},
  {key: 'system:reset', group: 'governance', groupLabel: '财务、产品与平台治理', label: '重置演示库', description: '一键恢复演示数据库初始种子状态', allowedSides: ['desk']},
];

export const ALLOWED_SCOPES_BY_SIDE: Record<Side, DataScope[]> = {
  buyer: ['self', 'org'],
  desk: ['org', 'covered_orgs', 'all'],
  issuer: ['org'],
};

export const DESK_ADMIN_LOCKED_PERMISSIONS: Permission[] = [
  'user:read',
  'user:manage',
  'org:read',
  'org:manage',
  'audit:read',
];

export interface RoleDef {
  code: RoleCode;
  side: Side;
  name: string;
  description: string;
  permissions: Permission[];
  canViewInternalPrice: boolean;
  defaultDataScope: DataScope;
  isSystem: boolean;
  userCount?: number;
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
  /** 终端客户自主下单账号强制绑定的 EndClient ID（非空时数据硬隔离至本人账户） */
  linkedEndClientId?: string;
  linkedEndClientName?: string;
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
  // ======================== 买方（3 个角色：机构管理员 + 机构投顾 + 终端客户自主下单） ========================
  {
    code: 'buyer_admin',
    side: 'buyer',
    name: '买方 · 机构管理员',
    description:
      '管理本机构用户账号与岗位、配置本机构交易合约、审批本机构超额订单，并可查看与操作本机构全量询价、代客下单、改单/撤单、母单拆账、托管跟踪、提前平仓与存续；对于本机构自有直签合约（own）订单支持代录发行商成交回执、定盘与 Final TS 及确认起息；仅见对客价，不可对平台分销合约越权代录成交。',
    permissions: [
      'rfq:read',
      'rfq:create',
      'daily:read',
      'marketplace:read',
      'marketplace:create',
      'marketplace:join',
      'order:read',
      'order:create',
      'order:amend',
      'order:approve',
      'order:last_look',
      'order:confirm_ts',
      'order:settle',
      'order:custodian',
      'order:split',
      'order:unwind',
      'lifecycle:read',
      'client:read',
      'client:manage',
      'contract:read',
      'contract:manage',
      'user:read',
      'user:manage',
    ],
    canViewInternalPrice: false,
    defaultDataScope: 'org',
    isSystem: true,
  },
  {
    code: 'buyer_advisor',
    side: 'buyer',
    name: '买方 · 投顾',
    description:
      '对名下终端客户发起询价、浏览每日报价、Tap-on 拼单、代客下单、成交前改单/撤单、母单分账、发送托管指令与发起提前平仓；仅见本人名下客户及对客价。',
    permissions: [
      'rfq:read',
      'rfq:create',
      'daily:read',
      'marketplace:read',
      'marketplace:create',
      'marketplace:join',
      'order:read',
      'order:create',
      'order:amend',
      'order:custodian',
      'order:split',
      'order:unwind',
      'lifecycle:read',
      'client:read',
      'client:manage',
      'contract:read',
    ],
    canViewInternalPrice: false,
    defaultDataScope: 'self',
    isSystem: true,
  },
  {
    code: 'buyer_end_client',
    side: 'buyer',
    name: '买方 · 终端客户（自主下单）',
    description:
      '获授权的高净值/专业投资人自主入口：强制绑定本人 End Client 档案，可自主询价、接受已释放对客价下单、成交前改限价/撤单、查看 Final TS 与本人存续持仓；不可替他人下单、不可审批、不可见机构其他客户及内部价。',
    permissions: [
      'rfq:read',
      'rfq:create',
      'daily:read',
      'marketplace:read',
      'marketplace:join',
      'order:read',
      'order:create',
      'order:amend',
      'order:unwind',
      'lifecycle:read',
      'client:read',
    ],
    canViewInternalPrice: false,
    defaultDataScope: 'self',
    isSystem: true,
  },

  // ======================== 分销台（2 个角色） ========================
  {
    code: 'desk_trader',
    side: 'desk',
    name: '分销台 · 交易台',
    description:
      '向多家发行商拆单询价、查看内部裸价、加 UF 释放对客价、管理每日报价与 Tap-on 拼单，处理线下补单、定盘与 Final TS 核对、托管跟踪、母单分账及存续跟进。',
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
      'order:amend',
      'order:last_look',
      'order:confirm_ts',
      'order:custodian',
      'order:split',
      'order:settle',
      'order:unwind',
      'order:offline_create',
      'lifecycle:read',
      'lifecycle:observe',
      'client:read',
      'catalog:read',
      'org:read',
      'contract:read',
    ],
    canViewInternalPrice: true,
    defaultDataScope: 'all',
    isSystem: true,
  },
  {
    code: 'desk_admin',
    side: 'desk',
    name: '分销台 · 平台管理员',
    description:
      '平台全局管理与兜底：创建与管理三边机构、分配首任机构管理员、配置白名单与合约监管、用户开户授权、订单全流程运营、产品目录、收入毛利台账与审计日志。',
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
      'order:amend',
      'order:approve',
      'order:last_look',
      'order:confirm_ts',
      'order:custodian',
      'order:split',
      'order:settle',
      'order:unwind',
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
      'contract:read',
      'contract:manage',
      'user:read',
      'user:manage',
      'audit:read',
      'system:reset',
    ],
    canViewInternalPrice: true,
    defaultDataScope: 'all',
    isSystem: true,
  },

  // ======================== 发行商（1 个角色） ========================
  {
    code: 'issuer_quoter',
    side: 'issuer',
    name: '发行商',
    description:
      '处理发给本行的询价收件箱与 Last Look，录入本行订单期初定盘价、出具 Final TS 并配发 ISIN/Valoren，完成起息及担任计算代理人时的存续观察确认。',
    permissions: [
      'rfq:read',
      'rfq:reply',
      'order:read',
      'order:amend',
      'order:last_look',
      'order:confirm_ts',
      'order:settle',
      'lifecycle:read',
      'lifecycle:observe',
    ],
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

export function defaultHomeRouteForUser(
  user: Pick<AuthUser, 'side' | 'permissions'> & Partial<Pick<AuthUser, 'canViewInternalPrice'>>,
  orgModules?: {roleType?: OrgRoleType; buyerBusinessModules?: BuyerBusinessModules} | null,
): string {
  if (user.side === 'buyer') {
    const org = {
      roleType: 'buyer' as const,
      buyerBusinessModules: orgModules?.roleType === 'buyer' ? orgModules.buyerBusinessModules : orgModules?.buyerBusinessModules,
    };
    if (hasPermission(user, 'rfq:read') && orgCanAccessBuyerRoute(org, '/buyer/rfq')) return '/buyer/rfq';
    if (hasPermission(user, 'order:read') && orgCanAccessBuyerRoute(org, '/buyer/orders')) return '/buyer/orders';
    if (hasPermission(user, 'lifecycle:read') && orgCanAccessBuyerRoute(org, '/buyer/positions')) return '/buyer/positions';
    if (hasPermission(user, 'marketplace:read') && orgCanAccessBuyerRoute(org, '/buyer/marketplace')) return '/buyer/marketplace';
    if (hasPermission(user, 'user:read')) return '/admin/users';
    return '/buyer/clients';
  }
  if (user.side === 'desk') {
    if (hasPermission(user, 'rfq:read')) return '/desk/rfq';
    if (hasPermission(user, 'order:read')) return '/desk/orders';
    if (hasPermission(user, 'lifecycle:read')) return '/desk/lifecycle';
    if (user.canViewInternalPrice && hasPermission(user, 'finance:read')) return '/desk/revenue';
    if (hasPermission(user, 'catalog:read')) return '/params';
    if (hasPermission(user, 'user:read')) return '/admin/users';
    if (hasAnyPermission(user, ['org:read', 'org:manage'])) return '/desk/orgs';
    return '/security';
  }
  // issuer
  if (hasPermission(user, 'rfq:read')) return '/issuer/rfq';
  if (hasPermission(user, 'order:read')) return '/issuer/orders';
  if (hasPermission(user, 'lifecycle:read')) return '/issuer/lifecycle';
  return '/admin/users';
}

const PERMISSION_META_MAP = new Map<Permission, PermissionMeta>(
  PERMISSION_CATALOG.map((item) => [item.key, item]),
);

export function getPermissionMeta(perm: Permission): PermissionMeta | undefined {
  return PERMISSION_META_MAP.get(perm);
}

export function getPermissionsForSide(side: Side): PermissionMeta[] {
  return PERMISSION_CATALOG.filter((item) => item.allowedSides.includes(side));
}

export function getSystemRoleDefault(code: string): RoleDef | undefined {
  return SYSTEM_ROLES.find((r) => r.code === code);
}

export interface RoleConfigInput {
  code?: string;
  side: Side;
  name: string;
  description?: string;
  permissions: Permission[];
  canViewInternalPrice: boolean;
  defaultDataScope: DataScope;
}

/**
 * 校验并标准化岗位权限配置，强制执行三边隔离、两档价格红线与防自锁规则。
 * 返回标准化后的去重权限数组，或抛出描述性 Error。
 */
export function validateRoleConfig(input: RoleConfigInput): {
  name: string;
  description: string;
  permissions: Permission[];
  canViewInternalPrice: boolean;
  defaultDataScope: DataScope;
} {
  const name = (input.name || '').trim();
  if (!name || name.length > 40) {
    throw new Error('岗位名称不能为空且不超过 40 个字符');
  }
  const description = (input.description || '').trim();

  if (!['buyer', 'desk', 'issuer'].includes(input.side)) {
    throw new Error('无效的所属业务边');
  }

  const allowedScopes = ALLOWED_SCOPES_BY_SIDE[input.side];
  if (!allowedScopes.includes(input.defaultDataScope)) {
    throw new Error(`业务边 ${input.side} 不支持默认数据范围 ${input.defaultDataScope}`);
  }

  // 铁律：买方岗位严禁开启内部价/裸价/UF 可见性
  if (input.side === 'buyer' && input.canViewInternalPrice) {
    throw new Error('安全红线：买方岗位严禁开启内部价（裸价/UF/毛利）可见权限');
  }

  const rawPerms = Array.isArray(input.permissions) ? input.permissions : [];
  const uniquePerms: Permission[] = [];
  for (const p of rawPerms) {
    const meta = PERMISSION_META_MAP.get(p);
    if (!meta) {
      throw new Error(`包含未知权限点：${String(p)}`);
    }
    if (!meta.allowedSides.includes(input.side)) {
      throw new Error(`业务边 ${input.side} 不可授予权限点：${meta.label} (${meta.key})`);
    }
    if (!uniquePerms.includes(p)) {
      uniquePerms.push(p);
    }
  }

  if (uniquePerms.length === 0) {
    throw new Error('至少需要勾选 1 项业务权限');
  }

  // 防自锁：平台管理员必须保留核心治理权限
  if (input.code === 'desk_admin') {
    const missing = DESK_ADMIN_LOCKED_PERMISSIONS.filter((p) => !uniquePerms.includes(p));
    if (missing.length > 0) {
      throw new Error(`平台管理员必须保留核心治理权限：${missing.join(', ')}`);
    }
  }

  return {
    name,
    description,
    permissions: uniquePerms,
    canViewInternalPrice: input.side === 'buyer' ? false : Boolean(input.canViewInternalPrice),
    defaultDataScope: input.defaultDataScope,
  };
}
