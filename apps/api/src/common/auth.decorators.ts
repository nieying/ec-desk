import {createParamDecorator, ExecutionContext, SetMetadata} from '@nestjs/common';
import type {AuthUser, Permission} from '@ec-desk/shared';

export const IS_PUBLIC_KEY = 'ec:isPublic';
export const PERMISSIONS_KEY = 'ec:permissions';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * 声明访问当前接口所需的权限点（满足任一即可，适合如“买方合规/分销台合规均可审单”的跨边共享接口）
 */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest();
  return req.user as AuthUser;
});
