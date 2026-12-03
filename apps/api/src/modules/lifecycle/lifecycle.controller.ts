import {Body, Controller, Get, Inject, Param, Post, Query} from '@nestjs/common';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {LifecycleService} from './lifecycle.service';

@Controller('positions')
export class LifecycleController {
  constructor(@Inject(LifecycleService) private readonly lifecycle: LifecycleService) {}

  @Get(':id/schedule')
  getSchedule(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Query('asOfDate') asOfDate?: string,
  ) {
    return this.lifecycle.getPositionSchedule(session, id, asOfDate);
  }

  @Post('run-batch')
  @RequirePermissions('lifecycle:observe')
  runBatch(
    @SessionCtx() session: AuthenticatedSession,
    @Body() body?: {asOfDate?: string},
  ) {
    return this.lifecycle.runBatchMarketEvaluation(session, body?.asOfDate);
  }

  @Post(':id/evaluate-market')
  @RequirePermissions('lifecycle:observe')
  evaluateMarket(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body?: {asOfDate?: string; forceNextPeriod?: boolean; spotOverrides?: Record<string, number>},
  ) {
    return this.lifecycle.evaluatePositionWithMarket(session, id, body);
  }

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
