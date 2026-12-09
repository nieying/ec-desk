import {Controller, Get, Inject, Query} from '@nestjs/common';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {FinanceService} from './finance.service';

@Controller('finance')
export class FinanceController {
  constructor(@Inject(FinanceService) private readonly finance: FinanceService) {}

  @Get('revenue')
  @RequirePermissions('finance:read')
  revenue(@SessionCtx() session: AuthenticatedSession, @Query() query: Record<string, unknown>) {
    return this.finance.revenue(session, query);
  }
}
