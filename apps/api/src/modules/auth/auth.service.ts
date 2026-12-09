import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type {AuthUser, DataScope, LoginResponse, Permission, RoleCode, Side, TotpSetupResponse} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {nowLabel} from '../../common/mappers';
import {PrismaService} from '../../infra/prisma.service';
import {RedisService} from '../../infra/redis.service';
import {
  buildOtpAuthUri,
  generateOpaqueToken,
  generateTotpSecret,
  hashPassword,
  hashToken,
  signJwt,
  validatePasswordStrength,
  verifyJwt,
  verifyPassword,
  verifyTotpCode,
} from './crypto.util';

const ACCESS_TTL_SEC = 15 * 60; // 15 分钟
const CHALLENGE_TTL_SEC = 5 * 60; // 2FA 挑战 5 分钟
const REFRESH_TTL_SEC = 7 * 24 * 3600; // 7 天
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export const REFRESH_COOKIE_NAME = 'ec_refresh_token';

@Injectable()
export class AuthService {
  private readonly jwtSecret =
    process.env.JWT_SECRET || 'ec-desk-dev-jwt-secret-change-in-production-2026';

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async toAuthUser(userId: string): Promise<AuthUser | null> {
    const row = await this.prisma.user.findUnique({
      where: {id: userId},
      include: {role: true},
    });
    if (!row) return null;
    const org = await this.prisma.organization.findUnique({where: {id: row.orgId}});
    const linkedClient = row.linkedEndClientId
      ? await this.prisma.endClient.findUnique({where: {id: row.linkedEndClientId}})
      : null;
    return {
      id: row.id,
      email: row.email,
      displayName: row.displayName,
      orgId: row.orgId,
      orgName: org?.name || row.orgId,
      side: row.side as Side,
      roleCode: row.roleCode as RoleCode,
      roleName: row.role.name,
      permissions: (row.role.permissions as Permission[]) || [],
      canViewInternalPrice: row.role.canViewInternalPrice,
      dataScope: row.dataScope as DataScope,
      coveredOrgIds: Array.isArray(row.coveredOrgIds) ? (row.coveredOrgIds as string[]) : [],
      linkedEndClientId: row.linkedEndClientId ?? undefined,
      linkedEndClientName: linkedClient?.name ?? undefined,
      mustChangePassword: row.mustChangePassword,
      totpEnabled: row.totpEnabled,
      status: row.status as AuthUser['status'],
    };
  }

  private async issueSession(
    user: AuthUser,
    meta: {userAgent?: string; ip?: string},
  ): Promise<{accessToken: string; refreshToken: string}> {
    const sessionId = `sid-${Date.now()}-${generateOpaqueToken(8)}`;
    const refreshToken = generateOpaqueToken(36);
    const expiresAt = new Date(Date.now() + REFRESH_TTL_SEC * 1000);

    await this.prisma.refreshSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        userAgent: meta.userAgent ?? null,
        ip: meta.ip ?? null,
        expiresAt,
        createdAt: nowLabel(),
      },
    });

    await this.redis.setEx(`ec:session:${sessionId}`, REFRESH_TTL_SEC, user.id);

    const accessToken = signJwt(
      {
        sub: user.id,
        sid: sessionId,
        typ: 'access',
        orgId: user.orgId,
        side: user.side,
        roleCode: user.roleCode,
      },
      this.jwtSecret,
      ACCESS_TTL_SEC,
    );

    return {accessToken, refreshToken};
  }

  async login(
    input: {email: string; password?: string; totpCode?: string; challengeToken?: string},
    meta: {userAgent?: string; ip?: string},
  ): Promise<{response: LoginResponse; refreshToken?: string}> {
    // 路径 A：已完成密码校验，正在提交 2FA 验证码
    if (input.challengeToken) {
      const claims = verifyJwt(input.challengeToken, this.jwtSecret);
      if (!claims || claims.typ !== 'totp_challenge') {
        throw new UnauthorizedException('二次验证会话已过期，请重新输入账号密码');
      }
      const row = await this.prisma.user.findUnique({where: {id: claims.sub}});
      if (!row || row.status !== 'active' || !row.totpEnabled || !row.totpSecret) {
        throw new UnauthorizedException('账号状态异常，请重新登录');
      }
      if (!input.totpCode || !verifyTotpCode(row.totpSecret, input.totpCode)) {
        await this.audit.logAuthEvent(
          {id: row.id, email: row.email, roleCode: row.roleCode as RoleCode, side: row.side as Side, orgId: row.orgId},
          'AUTH_TOTP_FAIL',
          row.id,
          '2FA 验证码校验失败',
          meta.ip,
        );
        throw new UnauthorizedException('动态验证码错误或已过期');
      }

      const authUser = (await this.toAuthUser(row.id))!;
      await this.prisma.user.update({
        where: {id: row.id},
        data: {failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: nowLabel()},
      });
      const tokens = await this.issueSession(authUser, meta);
      await this.audit.logAuthEvent(authUser, 'AUTH_LOGIN_2FA', authUser.id, '通过密码 + TOTP 2FA 登录', meta.ip);
      return {
        response: {status: 'authenticated', accessToken: tokens.accessToken, user: authUser},
        refreshToken: tokens.refreshToken,
      };
    }

    // 路径 B：邮箱 + 密码登录
    const email = (input.email || '').trim().toLowerCase();
    const password = input.password || '';
    if (!email || !password) {
      throw new BadRequestException('请输入邮箱和密码');
    }

    const row = await this.prisma.user.findUnique({where: {email}});
    if (!row) {
      await this.audit.logAuthEvent({email}, 'AUTH_LOGIN_FAIL', email, '账号不存在', meta.ip);
      throw new UnauthorizedException('邮箱或密码错误');
    }

    if (row.status !== 'active') {
      await this.audit.logAuthEvent(
        {id: row.id, email: row.email, roleCode: row.roleCode as RoleCode, side: row.side as Side, orgId: row.orgId},
        'AUTH_LOGIN_BLOCKED',
        row.id,
        '账号已被停用',
        meta.ip,
      );
      throw new ForbiddenException('该账号已被管理员停用');
    }

    if (row.lockedUntil && row.lockedUntil.getTime() > Date.now()) {
      const remainMin = Math.ceil((row.lockedUntil.getTime() - Date.now()) / 60000);
      throw new ForbiddenException(`密码错误次数过多，账号已锁定，请 ${remainMin} 分钟后重试`);
    }

    const ok = verifyPassword(password, row.passwordHash);
    if (!ok) {
      const nextAttempts = row.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      const lockedUntil = shouldLock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
      await this.prisma.user.update({
        where: {id: row.id},
        data: {failedLoginAttempts: nextAttempts, lockedUntil},
      });
      await this.audit.logAuthEvent(
        {id: row.id, email: row.email, roleCode: row.roleCode as RoleCode, side: row.side as Side, orgId: row.orgId},
        'AUTH_LOGIN_FAIL',
        row.id,
        shouldLock ? `密码错误第 ${nextAttempts} 次，已锁定 ${LOCK_MINUTES} 分钟` : `密码错误第 ${nextAttempts} 次`,
        meta.ip,
      );
      if (shouldLock) {
        throw new ForbiddenException(`连续输错密码 ${MAX_FAILED_ATTEMPTS} 次，账号已锁定 ${LOCK_MINUTES} 分钟`);
      }
      throw new UnauthorizedException(`邮箱或密码错误（剩余 ${MAX_FAILED_ATTEMPTS - nextAttempts} 次机会）`);
    }

    // 密码正确：检查是否启用了 TOTP 2FA
    if (row.totpEnabled && row.totpSecret) {
      if (!input.totpCode) {
        const challengeToken = signJwt(
          {
            sub: row.id,
            sid: 'totp-challenge',
            typ: 'totp_challenge',
            orgId: row.orgId,
            side: row.side,
            roleCode: row.roleCode,
          },
          this.jwtSecret,
          CHALLENGE_TTL_SEC,
        );
        return {
          response: {status: 'totp_required', challengeToken},
        };
      }
      if (!verifyTotpCode(row.totpSecret, input.totpCode)) {
        throw new UnauthorizedException('动态验证码错误或已过期');
      }
    }

    const authUser = (await this.toAuthUser(row.id))!;
    await this.prisma.user.update({
      where: {id: row.id},
      data: {failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: nowLabel()},
    });
    const tokens = await this.issueSession(authUser, meta);
    await this.audit.logAuthEvent(authUser, 'AUTH_LOGIN', authUser.id, '邮箱密码登录成功', meta.ip);
    return {
      response: {status: 'authenticated', accessToken: tokens.accessToken, user: authUser},
      refreshToken: tokens.refreshToken,
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: {userAgent?: string; ip?: string},
  ): Promise<{accessToken: string; refreshToken: string; user: AuthUser}> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('登录凭证缺失，请重新登录');
    }
    const tokenHash = hashToken(rawRefreshToken);
    const existing = await this.prisma.refreshSession.findUnique({where: {tokenHash}});
    if (!existing) {
      throw new UnauthorizedException('刷新凭证无效');
    }
    if (existing.revokedAt) {
      // 检测到已吊销 Token 重放：强制吊销该用户所有会话
      await this.revokeAllUserSessions(existing.userId);
      throw new UnauthorizedException('检测到异常会话重放，已强制登出，请重新登录');
    }
    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('登录会话已过期，请重新登录');
    }

    const authUser = await this.toAuthUser(existing.userId);
    if (!authUser || authUser.status !== 'active') {
      await this.revokeAllUserSessions(existing.userId);
      throw new UnauthorizedException('账号已停用或不存在');
    }

    // Refresh Token Rotation：吊销旧凭证并签发新会话
    await this.prisma.refreshSession.update({
      where: {id: existing.id},
      data: {revokedAt: new Date()},
    });
    await this.redis.del(`ec:session:${existing.id}`);

    const next = await this.issueSession(authUser, meta);
    return {accessToken: next.accessToken, refreshToken: next.refreshToken, user: authUser};
  }

  async logout(rawRefreshToken: string | undefined, user?: AuthUser, ip?: string) {
    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      const existing = await this.prisma.refreshSession.findUnique({where: {tokenHash}});
      if (existing && !existing.revokedAt) {
        await this.prisma.refreshSession.update({
          where: {id: existing.id},
          data: {revokedAt: new Date()},
        });
        await this.redis.del(`ec:session:${existing.id}`);
      }
    }
    if (user) {
      await this.audit.logAuthEvent(user, 'AUTH_LOGOUT', user.id, '主动登出', ip);
    }
    return {ok: true};
  }

  async resolveAccessSession(token: string) {
    const claims = verifyJwt(token, this.jwtSecret);
    if (!claims || claims.typ !== 'access') return null;
    const user = await this.resolveSessionUser(claims.sid);
    return user?.id === claims.sub ? {user, sessionId: claims.sid} : null;
  }

  async resolveSessionUser(sessionId: string): Promise<AuthUser | null> {
    // 按精确 sessionId 核验会话未吊销、未过期（新老会话按 sid 隔离，避免同秒时钟截断误杀）
    const sessionRow = await this.prisma.refreshSession.findUnique({
      where: {id: sessionId}, select: {userId: true, revokedAt: true, expiresAt: true},
    });
    if (!sessionRow || sessionRow.revokedAt || sessionRow.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    const authUser = await this.toAuthUser(sessionRow.userId);
    if (!authUser || authUser.status !== 'active') return null;
    return authUser;
  }

  async revokeAllUserSessions(userId: string) {
    const active = await this.prisma.refreshSession.findMany({
      where: {userId, revokedAt: null},
      select: {id: true},
    });
    await this.prisma.refreshSession.updateMany({
      where: {userId, revokedAt: null},
      data: {revokedAt: new Date()},
    });
    for (const s of active) {
      await this.redis.del(`ec:session:${s.id}`);
    }
  }

  async changePassword(user: AuthUser, oldPassword: string, newPassword: string, ip?: string) {
    const row = await this.prisma.user.findUnique({where: {id: user.id}});
    if (!row) throw new UnauthorizedException('用户不存在');
    if (!verifyPassword(oldPassword, row.passwordHash)) {
      throw new BadRequestException('当前密码不正确');
    }
    if (oldPassword === newPassword) {
      throw new BadRequestException('新密码不能与原密码相同');
    }
    const err = validatePasswordStrength(newPassword);
    if (err) throw new BadRequestException(err);

    await this.prisma.user.update({
      where: {id: user.id},
      data: {
        passwordHash: hashPassword(newPassword),
        mustChangePassword: false,
      },
    });
    await this.audit.logAuthEvent(user, 'AUTH_CHANGE_PASSWORD', user.id, '修改登录密码', ip);
    return {ok: true, user: await this.toAuthUser(user.id)};
  }

  async setupTotp(user: AuthUser): Promise<TotpSetupResponse> {
    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: {id: user.id},
      data: {totpSecret: secret},
    });
    return {
      secret,
      otpauthUrl: buildOtpAuthUri(user.email, secret, 'S&P'),
    };
  }

  async enableTotp(user: AuthUser, code: string, ip?: string) {
    const row = await this.prisma.user.findUnique({where: {id: user.id}});
    if (!row || !row.totpSecret) {
      throw new BadRequestException('请先生成 2FA 密钥再绑定');
    }
    if (!verifyTotpCode(row.totpSecret, code)) {
      throw new BadRequestException('6 位动态验证码不正确，请确认手机时间已同步');
    }
    await this.prisma.user.update({
      where: {id: user.id},
      data: {totpEnabled: true},
    });
    await this.audit.logAuthEvent(user, 'AUTH_TOTP_ENABLE', user.id, '开启 TOTP 2FA 双因素认证', ip);
    return {ok: true, user: await this.toAuthUser(user.id)};
  }

  async disableTotp(user: AuthUser, password: string, code: string, ip?: string) {
    const row = await this.prisma.user.findUnique({where: {id: user.id}});
    if (!row || !row.totpEnabled || !row.totpSecret) {
      throw new BadRequestException('当前未启用 2FA');
    }
    if (!verifyPassword(password, row.passwordHash)) {
      throw new BadRequestException('登录密码不正确');
    }
    if (!verifyTotpCode(row.totpSecret, code)) {
      throw new BadRequestException('6 位动态验证码不正确');
    }
    await this.prisma.user.update({
      where: {id: user.id},
      data: {totpEnabled: false, totpSecret: null},
    });
    await this.audit.logAuthEvent(user, 'AUTH_TOTP_DISABLE', user.id, '关闭 TOTP 2FA 双因素认证', ip);
    return {ok: true, user: await this.toAuthUser(user.id)};
  }
}
