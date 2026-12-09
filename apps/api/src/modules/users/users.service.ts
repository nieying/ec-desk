import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  getSystemRoleDefault,
  validateRoleConfig,
  type AuditLogRecord,
  type AuthUser,
  type DataScope,
  type Permission,
  type RoleCode,
  type RoleDef,
  type Side,
  type UserRecord,
} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {nowLabel} from '../../common/mappers';
import type {AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';
import {AuthService} from '../auth/auth.service';
import {generateTempPassword, hashPassword} from '../auth/crypto.util';

@Injectable()
export class UsersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listRoles(actor: AuthUser): Promise<RoleDef[]> {
    const where = actor.side === 'desk' ? {} : {side: actor.side};
    const rows = await this.prisma.role.findMany({
      where,
      include: {_count: {select: {users: true}}},
      orderBy: [{side: 'asc'}, {isSystem: 'desc'}, {code: 'asc'}],
    });
    return rows.map((r) => ({
      code: r.code as RoleCode,
      side: r.side as Side,
      name: r.name,
      description: r.description,
      permissions: (r.permissions as Permission[]) || [],
      canViewInternalPrice: r.canViewInternalPrice,
      defaultDataScope: r.defaultDataScope as DataScope,
      isSystem: r.isSystem,
      userCount: r._count.users,
    }));
  }

  private assertDeskRoleAdmin(actor: AuthUser) {
    if (actor.side !== 'desk') {
      throw new ForbiddenException('仅分销台平台管理员可配置或创建权限组');
    }
  }

  private async revokeRoleUsersSessions(roleCode: string, excludeUserId?: string) {
    const users = await this.prisma.user.findMany({
      where: {roleCode, ...(excludeUserId ? {id: {not: excludeUserId}} : {})},
      select: {id: true},
    });
    for (const u of users) {
      await this.auth.revokeAllUserSessions(u.id);
    }
  }

  async createRole(
    session: AuthenticatedSession,
    input: {
      code: string;
      side: Side;
      name: string;
      description?: string;
      permissions: Permission[];
      canViewInternalPrice: boolean;
      defaultDataScope: DataScope;
    },
  ): Promise<RoleDef> {
    this.assertDeskRoleAdmin(session.user);
    const code = (input.code || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{2,39}$/.test(code)) {
      throw new BadRequestException('岗位编码须以小写字母开头，3-40 位字母、数字或下划线');
    }
    const exists = await this.prisma.role.findUnique({where: {code}});
    if (exists) {
      throw new BadRequestException(`岗位编码 ${code} 已存在`);
    }

    let validated: ReturnType<typeof validateRoleConfig>;
    try {
      validated = validateRoleConfig({
        code,
        side: input.side,
        name: input.name,
        description: input.description,
        permissions: input.permissions,
        canViewInternalPrice: input.canViewInternalPrice,
        defaultDataScope: input.defaultDataScope,
      });
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : '岗位权限配置不合法');
    }

    const created = await this.prisma.role.create({
      data: {
        code,
        side: input.side,
        name: validated.name,
        description: validated.description,
        permissions: validated.permissions as unknown as object,
        canViewInternalPrice: validated.canViewInternalPrice,
        defaultDataScope: validated.defaultDataScope,
        isSystem: false,
      },
    });

    await this.audit.log(
      session,
      'ROLE_CREATE',
      'role',
      created.code,
      `创建自定义岗位 ${created.name} (${created.code}, side=${created.side}, perms=${validated.permissions.length}, internalPrice=${validated.canViewInternalPrice})`,
    );

    return {
      code: created.code as RoleCode,
      side: created.side as Side,
      name: created.name,
      description: created.description,
      permissions: validated.permissions,
      canViewInternalPrice: created.canViewInternalPrice,
      defaultDataScope: created.defaultDataScope as DataScope,
      isSystem: created.isSystem,
      userCount: 0,
    };
  }

  async updateRole(
    session: AuthenticatedSession,
    code: string,
    input: {
      name: string;
      description?: string;
      permissions: Permission[];
      canViewInternalPrice: boolean;
      defaultDataScope: DataScope;
    },
  ): Promise<RoleDef> {
    this.assertDeskRoleAdmin(session.user);
    const existing = await this.prisma.role.findUnique({
      where: {code},
      include: {_count: {select: {users: true}}},
    });
    if (!existing) throw new NotFoundException('岗位不存在');

    let validated: ReturnType<typeof validateRoleConfig>;
    try {
      validated = validateRoleConfig({
        code: existing.code,
        side: existing.side as Side,
        name: input.name,
        description: input.description,
        permissions: input.permissions,
        canViewInternalPrice: input.canViewInternalPrice,
        defaultDataScope: input.defaultDataScope,
      });
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : '岗位权限配置不合法');
    }

    const updated = await this.prisma.role.update({
      where: {code: existing.code},
      data: {
        name: validated.name,
        description: validated.description,
        permissions: validated.permissions as unknown as object,
        canViewInternalPrice: validated.canViewInternalPrice,
        defaultDataScope: validated.defaultDataScope,
      },
    });

    await this.revokeRoleUsersSessions(existing.code, session.user.id);

    await this.audit.log(
      session,
      'ROLE_UPDATE',
      'role',
      updated.code,
      `更新岗位权限 ${updated.name} (${updated.code}): perms=${validated.permissions.length}, scope=${validated.defaultDataScope}, internalPrice=${validated.canViewInternalPrice}`,
    );

    return {
      code: updated.code as RoleCode,
      side: updated.side as Side,
      name: updated.name,
      description: updated.description,
      permissions: validated.permissions,
      canViewInternalPrice: updated.canViewInternalPrice,
      defaultDataScope: updated.defaultDataScope as DataScope,
      isSystem: updated.isSystem,
      userCount: existing._count.users,
    };
  }

  async resetRole(session: AuthenticatedSession, code: string): Promise<RoleDef> {
    this.assertDeskRoleAdmin(session.user);
    const def = getSystemRoleDefault(code);
    if (!def) {
      throw new BadRequestException('仅内置系统岗位支持恢复默认权限');
    }
    const existing = await this.prisma.role.findUnique({
      where: {code},
      include: {_count: {select: {users: true}}},
    });
    if (!existing) throw new NotFoundException('岗位不存在');

    const updated = await this.prisma.role.update({
      where: {code},
      data: {
        name: def.name,
        description: def.description,
        permissions: def.permissions as unknown as object,
        canViewInternalPrice: def.canViewInternalPrice,
        defaultDataScope: def.defaultDataScope,
      },
    });

    await this.revokeRoleUsersSessions(code, session.user.id);
    await this.audit.log(session, 'ROLE_RESET', 'role', code, `恢复内置岗位 ${def.name} (${code}) 默认权限`);

    return {
      code: updated.code as RoleCode,
      side: updated.side as Side,
      name: updated.name,
      description: updated.description,
      permissions: def.permissions,
      canViewInternalPrice: updated.canViewInternalPrice,
      defaultDataScope: updated.defaultDataScope as DataScope,
      isSystem: updated.isSystem,
      userCount: existing._count.users,
    };
  }

  async deleteRole(session: AuthenticatedSession, code: string) {
    this.assertDeskRoleAdmin(session.user);
    const existing = await this.prisma.role.findUnique({
      where: {code},
      include: {_count: {select: {users: true}}},
    });
    if (!existing) throw new NotFoundException('岗位不存在');
    if (existing.isSystem) {
      throw new BadRequestException('内置系统岗位不可删除');
    }
    if (existing._count.users > 0) {
      throw new BadRequestException(`该岗位下仍有 ${existing._count.users} 名用户，请先迁移其岗位后再删除`);
    }

    await this.prisma.role.delete({where: {code}});
    await this.audit.log(session, 'ROLE_DELETE', 'role', code, `删除自定义岗位 ${existing.name} (${code})`);
    return {ok: true};
  }

  async listUsers(actor: AuthUser): Promise<UserRecord[]> {
    const where = actor.side === 'desk' ? {} : {orgId: actor.orgId};
    const [rows, orgs, clients] = await Promise.all([
      this.prisma.user.findMany({
        where,
        include: {role: true},
        orderBy: {createdAt: 'desc'},
      }),
      this.prisma.organization.findMany(),
      this.prisma.endClient.findMany(),
    ]);
    const orgMap = new Map(orgs.map((o) => [o.id, o.name]));
    const clientMap = new Map(clients.map((c) => [c.id, c.name]));
    return rows.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      orgId: u.orgId,
      orgName: orgMap.get(u.orgId) || u.orgId,
      side: u.side as Side,
      roleCode: u.roleCode as RoleCode,
      roleName: u.role.name,
      permissions: (u.role.permissions as Permission[]) || [],
      canViewInternalPrice: u.role.canViewInternalPrice,
      dataScope: u.dataScope as DataScope,
      coveredOrgIds: Array.isArray(u.coveredOrgIds) ? (u.coveredOrgIds as string[]) : [],
      linkedEndClientId: u.linkedEndClientId ?? undefined,
      linkedEndClientName: u.linkedEndClientId ? clientMap.get(u.linkedEndClientId) : undefined,
      mustChangePassword: u.mustChangePassword,
      totpEnabled: u.totpEnabled,
      status: u.status as UserRecord['status'],
      lastLoginAt: u.lastLoginAt ?? undefined,
      createdAt: u.createdAt,
      lockedUntil: u.lockedUntil ? u.lockedUntil.toISOString() : undefined,
    }));
  }

  async createUser(
    session: AuthenticatedSession,
    input: {
      email: string;
      displayName: string;
      orgId?: string;
      roleCode: RoleCode;
      dataScope?: DataScope;
      coveredOrgIds?: string[];
      linkedEndClientId?: string;
    },
  ): Promise<{user: UserRecord; tempPassword: string}> {
    const actor = session.user;
    const email = (input.email || '').trim().toLowerCase();
    const displayName = (input.displayName || '').trim();
    if (!email || !email.includes('@') || !displayName) {
      throw new BadRequestException('请提供有效的邮箱与姓名');
    }

    const exists = await this.prisma.user.findUnique({where: {email}});
    if (exists) throw new BadRequestException('该邮箱已存在账号');

    // 机构边界强制校验：买方/发行商管理员只能为本机构建号
    const targetOrgId = actor.side === 'desk' ? input.orgId || actor.orgId : actor.orgId;
    if (actor.side !== 'desk' && input.orgId && input.orgId !== actor.orgId) {
      throw new ForbiddenException('机构管理员不可跨机构创建用户');
    }

    const org = await this.prisma.organization.findUnique({where: {id: targetOrgId}});
    if (!org) throw new BadRequestException('目标机构不存在');
    if (!['buyer', 'desk', 'issuer'].includes(org.roleType)) {
      throw new BadRequestException('托管行或 IB 不允许开通登录账号');
    }

    const role = await this.prisma.role.findUnique({where: {code: input.roleCode}});
    if (!role) throw new BadRequestException('岗位不存在');
    if (role.side !== org.roleType) {
      throw new ForbiddenException(`岗位（${role.name}）与机构业务边（${org.roleType}）不匹配`);
    }

    let linkedEndClientId: string | null = null;
    let linkedEndClientName: string | undefined;
    if (role.code === 'buyer_end_client' || input.linkedEndClientId) {
      const targetEcId = (input.linkedEndClientId || '').trim();
      if (!targetEcId) {
        throw new BadRequestException('终端客户自主下单账号必须绑定本机构下的一位终端客户');
      }
      const ec = await this.prisma.endClient.findUnique({where: {id: targetEcId}});
      if (!ec || ec.buyerOrgId !== org.id) {
        throw new BadRequestException('所绑定的终端客户不存在或不属于目标买方机构');
      }
      linkedEndClientId = ec.id;
      linkedEndClientName = ec.name;
    }

    const tempPassword = generateTempPassword();
    const created = await this.prisma.user.create({
      data: {
        id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        email,
        passwordHash: hashPassword(tempPassword),
        displayName,
        orgId: org.id,
        side: org.roleType,
        roleCode: role.code,
        dataScope: linkedEndClientId ? 'self' : (input.dataScope || role.defaultDataScope),
        coveredOrgIds: (input.coveredOrgIds ?? []) as unknown as object,
        linkedEndClientId,
        status: 'active',
        mustChangePassword: true,
        totpEnabled: false,
        failedLoginAttempts: 0,
        createdAt: nowLabel(),
      },
      include: {role: true},
    });

    await this.audit.log(
      session,
      'USER_CREATE',
      'user',
      created.id,
      `创建账号 ${created.email} (${org.name} / ${role.name}${linkedEndClientName ? ` / 绑定客户 ${linkedEndClientName}` : ''})`,
    );

    return {
      tempPassword,
      user: {
        id: created.id,
        email: created.email,
        displayName: created.displayName,
        orgId: created.orgId,
        orgName: org.name,
        side: created.side as Side,
        roleCode: created.roleCode as RoleCode,
        roleName: created.role.name,
        permissions: (created.role.permissions as Permission[]) || [],
        canViewInternalPrice: created.role.canViewInternalPrice,
        dataScope: created.dataScope as DataScope,
        coveredOrgIds: Array.isArray(created.coveredOrgIds) ? (created.coveredOrgIds as string[]) : [],
        linkedEndClientId: created.linkedEndClientId ?? undefined,
        linkedEndClientName,
        mustChangePassword: created.mustChangePassword,
        totpEnabled: created.totpEnabled,
        status: created.status as UserRecord['status'],
        createdAt: created.createdAt,
      },
    };
  }

  private async loadManageableTarget(actor: AuthUser, targetUserId: string) {
    const target = await this.prisma.user.findUnique({where: {id: targetUserId}, include: {role: true}});
    if (!target) throw new NotFoundException('用户不存在');
    if (actor.side !== 'desk' && target.orgId !== actor.orgId) {
      throw new ForbiddenException('无权操作其他机构的用户');
    }
    return target;
  }

  async updateUser(
    session: AuthenticatedSession,
    targetUserId: string,
    input: {
      displayName?: string;
      roleCode?: RoleCode;
      dataScope?: DataScope;
      coveredOrgIds?: string[];
      linkedEndClientId?: string | null;
      status?: 'active' | 'disabled';
    },
  ) {
    const actor = session.user;
    const target = await this.loadManageableTarget(actor, targetUserId);
    if (target.id === actor.id && input.status === 'disabled') {
      throw new BadRequestException('不能停用当前登录的自己');
    }

    let nextRoleCode = target.roleCode;
    let nextDataScope = input.dataScope ?? target.dataScope;
    if (input.roleCode && input.roleCode !== target.roleCode) {
      const role = await this.prisma.role.findUnique({where: {code: input.roleCode}});
      if (!role || role.side !== target.side) {
        throw new ForbiddenException('岗位不存在或与该用户机构业务边不匹配');
      }
      nextRoleCode = role.code;
      if (!input.dataScope) nextDataScope = role.defaultDataScope;
    }

    let nextLinkedEcId =
      input.linkedEndClientId !== undefined ? (input.linkedEndClientId || null) : target.linkedEndClientId;
    if (nextRoleCode === 'buyer_end_client') {
      if (!nextLinkedEcId) {
        throw new BadRequestException('终端客户自主下单岗位必须绑定本机构下的一位终端客户');
      }
      const ec = await this.prisma.endClient.findUnique({where: {id: nextLinkedEcId}});
      if (!ec || ec.buyerOrgId !== target.orgId) {
        throw new BadRequestException('所绑定的终端客户不属于该用户所在机构');
      }
      nextDataScope = 'self';
    } else if (input.roleCode && input.roleCode !== 'buyer_end_client' && input.linkedEndClientId === undefined) {
      nextLinkedEcId = null;
    }

    await this.prisma.user.update({
      where: {id: target.id},
      data: {
        displayName: input.displayName?.trim() || target.displayName,
        roleCode: nextRoleCode,
        dataScope: nextDataScope,
        coveredOrgIds: (input.coveredOrgIds ?? (target.coveredOrgIds as string[] | null) ?? []) as unknown as object,
        linkedEndClientId: nextLinkedEcId,
        status: input.status ?? target.status,
      },
    });

    // 停用、修改岗位或切换绑定客户时立刻吊销该用户所有会话，防止旧权限残存
    if (
      input.status === 'disabled' ||
      (input.roleCode && input.roleCode !== target.roleCode) ||
      nextLinkedEcId !== target.linkedEndClientId
    ) {
      await this.auth.revokeAllUserSessions(target.id);
    }

    await this.audit.log(
      session,
      'USER_UPDATE',
      'user',
      target.id,
      `更新账号 ${target.email}: role=${nextRoleCode}, status=${input.status ?? target.status}`,
    );

    const updatedList = await this.listUsers(actor);
    return updatedList.find((u) => u.id === target.id)!;
  }

  async resetUserPassword(session: AuthenticatedSession, targetUserId: string) {
    const target = await this.loadManageableTarget(session.user, targetUserId);
    const tempPassword = generateTempPassword();
    await this.prisma.user.update({
      where: {id: target.id},
      data: {
        passwordHash: hashPassword(tempPassword),
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await this.auth.revokeAllUserSessions(target.id);
    await this.audit.log(session, 'USER_RESET_PASSWORD', 'user', target.id, `重置 ${target.email} 密码并强制下线`);
    return {ok: true, tempPassword};
  }

  async resetUserTotp(session: AuthenticatedSession, targetUserId: string) {
    const target = await this.loadManageableTarget(session.user, targetUserId);
    await this.prisma.user.update({
      where: {id: target.id},
      data: {totpEnabled: false, totpSecret: null},
    });
    await this.auth.revokeAllUserSessions(target.id);
    await this.audit.log(session, 'USER_RESET_2FA', 'user', target.id, `重置 ${target.email} 的 2FA 并强制下线`);
    return {ok: true};
  }

  async listAuditLogs(
    filters: {
      limit?: number;
      page?: number;
      pageSize?: number;
      keyword?: string;
      action?: string;
      targetType?: string;
      actorSide?: string;
    } = {},
  ) {
    const where: Record<string, unknown> = {};
    if (filters.action?.trim()) where.action = {contains: filters.action.trim(), mode: 'insensitive'};
    if (filters.targetType?.trim()) where.targetType = filters.targetType.trim();
    if (filters.actorSide?.trim()) where.actorSide = filters.actorSide.trim();
    const kw = (filters.keyword || '').trim();
    if (kw) {
      where.OR = [
        {actorEmail: {contains: kw, mode: 'insensitive'}},
        {detail: {contains: kw, mode: 'insensitive'}},
        {targetId: {contains: kw, mode: 'insensitive'}},
        {action: {contains: kw, mode: 'insensitive'}},
      ];
    }

    const pageSize = Math.min(
      300,
      Math.max(1, filters.pageSize || filters.limit || 100),
    );
    const page = Math.max(1, filters.page || 1);

    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: {id: 'desc'},
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditLog.count({where}),
    ]);

    const items: AuditLogRecord[] = rows.map((r) => ({
      id: r.id,
      actorUserId: r.actorUserId ?? undefined,
      actorEmail: r.actorEmail ?? undefined,
      actorRole: r.actorRole ?? undefined,
      actorSide: r.actorSide,
      actorOrgId: r.actorOrgId,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      detail: r.detail,
      ip: r.ip ?? undefined,
      createdAt: r.createdAt,
    }));

    return {
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }
}
