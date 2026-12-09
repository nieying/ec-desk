import {Controller, Get, Inject, Post, Query} from '@nestjs/common';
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

  /**
   * mode=workspace（前端默认）：不拉全量询价/订单/持仓，仅返回机构、合约、客户、产品目录、
   * 每日报价板与拼单市场等「壳层」数据，列表域改走分页 API。
   * mode=full 或缺省：兼容 E2E / 运维全量快照。
   */
  @Get('bootstrap')
  bootstrap(
    @SessionCtx() session: AuthenticatedSession,
    @Query('mode') mode?: string,
  ) {
    const resolved = mode === 'workspace' ? 'workspace' : 'full';
    return this.system.getBootstrap(session, resolved);
  }

  /** 导航角标与待办计数（轻量，可高频轮询 / 事件后刷新） */
  @Get('workspace/summary')
  workspaceSummary(@SessionCtx() session: AuthenticatedSession) {
    return this.system.getWorkspaceSummary(session);
  }

  @Post('system/reset')
  @RequirePermissions('system:reset')
  resetAll(@SessionCtx() session: AuthenticatedSession) {
    return this.system.resetAll(session);
  }
}
