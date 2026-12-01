import {Body, Controller, Inject, Param, Post} from '@nestjs/common';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {LifecycleService} from './lifecycle.service';

@Controller('positions')
export class LifecycleController {
  constructor(@Inject(LifecycleService) private readonly lifecycle: LifecycleService) {}

  @Post(':id/observe')
  @RequirePermissions('lifecycle:observe')
  observePosition(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {observedPricePct: number; date: string},
  ) {
    return this.lifecycle.recordObservation(session, id, body.observedPricePct, body.date);
  }
}
