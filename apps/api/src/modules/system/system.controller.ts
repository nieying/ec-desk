import {Controller, Get, Inject, Post} from '@nestjs/common';
import {Public, RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {SystemService} from './system.service';

@Controller()
export class SystemController {
  constructor(@Inject(SystemService) private readonly system: SystemService) {}

  @Public()
  @Get('health')
  health() {
    return this.system.getHealth();
  }

  @Get('bootstrap')
  bootstrap(@SessionCtx() session: AuthenticatedSession) {
    return this.system.getBootstrap(session);
  }

  @Post('system/reset')
  @RequirePermissions('system:reset')
  resetAll(@SessionCtx() session: AuthenticatedSession) {
    return this.system.resetAll(session);
  }
}
