import {Body, Controller, Get, Inject, Param, Post, Query} from '@nestjs/common';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {LifecycleService} from './lifecycle.service';

@Controller('positions')
export class LifecycleController {
  constructor(@Inject(LifecycleService) private readonly lifecycle: LifecycleService) {}

  /** 存续持仓分页列表（须放在 :id 路由之前） */
  @Get()
  @RequirePermissions('lifecycle:read')
  listPositions(
    @SessionCtx() session: AuthenticatedSession,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('keyword') keyword?: string,
    @Query('status') status?: string,
    @Query('endClientId') endClientId?: string,
  ) {
    return this.lifecycle.listPositions(session, {
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
      keyword,
      status,
      endClientId,
    });
  }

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
    @Body() body: {observedPricePct: number; date: string; sourceRef?: string; periodHighPct?: number},
  ) {
    return this.lifecycle.recordObservation(session, id, body.observedPricePct, body.date, body.sourceRef, body.periodHighPct);
  }
}
