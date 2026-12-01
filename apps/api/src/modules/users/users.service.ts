import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuditLogRecord,
  AuthUser,
  DataScope,
  Permission,
  RoleCode,
  RoleDef,
  Side,
  UserRecord,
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
    const rows = await this.prisma.role.findMany({where});
    return rows.map((r) => ({
      code: r.code as RoleCode,
      side: r.side as Side,
      name: r.name,
      description: r.description,
      permissions: (r.permissions as Permission[]) || [],
      canViewInternalPrice: r.canViewInternalPrice,
      defaultDataScope: r.defaultDataScope as DataScope,
      isSystem: r.isSystem,
    }));
  }

  async listUsers(actor: AuthUser): Promise<UserRecord[]> {
    const where = actor.side === 'desk' ? {} : {orgId: actor.orgId};
    const [rows, orgs] = await Promise.all([
      this.prisma.user.findMany({
        where,
        include: {role: true},
        orderBy: {createdAt: 'desc'},
      }),
      this.prisma.organization.findMany(),
    ]);
    const orgMap = new Map(orgs.map((o) => [o.id, o.name]));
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
      throw new BadRequestException('终端客户、托管行或 IB 不允许开通登录账号');
    }

    const role = await this.prisma.role.findUnique({where: {code: input.roleCode}});
    if (!role) throw new BadRequestException('岗位不存在');
    if (role.side !== org.roleType) {
      throw new ForbiddenException(`岗位（${role.name}）与机构业务边（${org.roleType}）不匹配`);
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
        dataScope: input.dataScope || role.defaultDataScope,
        coveredOrgIds: (input.coveredOrgIds ?? []) as unknown as object,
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
      `创建账号 ${created.email} (${org.name} / ${role.name})`,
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

    await this.prisma.user.update({
      where: {id: target.id},
      data: {
        displayName: input.displayName?.trim() || target.displayName,
        roleCode: nextRoleCode,
        dataScope: nextDataScope,
        coveredOrgIds: (input.coveredOrgIds ?? (target.coveredOrgIds as string[] | null) ?? []) as unknown as object,
        status: input.status ?? target.status,
      },
    });

    // 停用或修改岗位时立刻吊销该用户所有会话，防止旧权限残存
    if (input.status === 'disabled' || (input.roleCode && input.roleCode !== target.roleCode)) {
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

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    const rows = await this.prisma.auditLog.findMany({
      orderBy: {id: 'desc'},
      take: Math.min(Math.max(limit, 1), 300),
    });
    return rows.map((r) => ({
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
  }
}
