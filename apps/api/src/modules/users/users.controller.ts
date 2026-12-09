import {Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query} from '@nestjs/common';
import type {AuthUser, DataScope, Permission, RoleCode, Side} from '@ec-desk/shared';
import {CurrentUser, RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {UsersService} from './users.service';

@Controller()
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Get('roles')
  @RequirePermissions('user:read', 'user:manage')
  listRoles(@CurrentUser() user: AuthUser) {
    return this.users.listRoles(user);
  }

  @Post('roles')
  @RequirePermissions('user:manage')
  createRole(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      code: string;
      side: Side;
      name: string;
      description?: string;
      permissions: Permission[];
      canViewInternalPrice: boolean;
      defaultDataScope: DataScope;
    },
  ) {
    return this.users.createRole(session, body);
  }

  @Patch('roles/:code')
  @RequirePermissions('user:manage')
  updateRole(
    @SessionCtx() session: AuthenticatedSession,
    @Param('code') code: string,
    @Body()
    body: {
      name: string;
      description?: string;
      permissions: Permission[];
      canViewInternalPrice: boolean;
      defaultDataScope: DataScope;
    },
  ) {
    return this.users.updateRole(session, code, body);
  }

  @Post('roles/:code/reset')
  @RequirePermissions('user:manage')
  resetRole(@SessionCtx() session: AuthenticatedSession, @Param('code') code: string) {
    return this.users.resetRole(session, code);
  }

  @Delete('roles/:code')
  @RequirePermissions('user:manage')
  deleteRole(@SessionCtx() session: AuthenticatedSession, @Param('code') code: string) {
    return this.users.deleteRole(session, code);
  }

  @Get('users')
  @RequirePermissions('user:read', 'user:manage')
  listUsers(@CurrentUser() user: AuthUser) {
    return this.users.listUsers(user);
  }

  @Post('users')
  @RequirePermissions('user:manage')
  createUser(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      email: string;
      displayName: string;
      orgId?: string;
      roleCode: RoleCode;
      dataScope?: DataScope;
      coveredOrgIds?: string[];
      linkedEndClientId?: string;
    },
  ) {
    return this.users.createUser(session, body);
  }

  @Patch('users/:id')
  @RequirePermissions('user:manage')
  updateUser(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body()
    body: {
      displayName?: string;
      roleCode?: RoleCode;
      dataScope?: DataScope;
      coveredOrgIds?: string[];
      linkedEndClientId?: string | null;
      status?: 'active' | 'disabled';
    },
  ) {
    return this.users.updateUser(session, id, body);
  }

  @Post('users/:id/reset-password')
  @RequirePermissions('user:manage')
  resetPassword(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.users.resetUserPassword(session, id);
  }

  @Post('users/:id/reset-2fa')
  @RequirePermissions('user:manage')
  resetTotp(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.users.resetUserTotp(session, id);
  }

  @Get('audit-logs')
  @RequirePermissions('audit:read')
  listAuditLogs(
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('keyword') keyword?: string,
    @Query('action') action?: string,
    @Query('targetType') targetType?: string,
    @Query('actorSide') actorSide?: string,
  ) {
    return this.users.listAuditLogs({
      limit: limit ? Number(limit) : undefined,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      keyword,
      action,
      targetType,
      actorSide,
    });
  }
}
