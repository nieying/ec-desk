import {CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {hasAnyPermission, type AuthUser, type Permission} from '@ec-desk/shared';
import {PERMISSIONS_KEY} from './auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthUser | undefined;
    if (!user) throw new ForbiddenException('无访问权限');

    if (!hasAnyPermission(user, required)) {
      throw new ForbiddenException(`当前岗位（${user.roleName}）缺少操作权限：${required.join(' / ')}`);
    }
    return true;
  }
}
