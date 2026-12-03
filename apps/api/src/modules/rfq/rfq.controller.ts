import {Body, Controller, Inject, Param, Patch, Post} from '@nestjs/common';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {RfqService} from './rfq.service';

@Controller()
export class RfqController {
  constructor(@Inject(RfqService) private readonly rfq: RfqService) {}

  @Post('rfqs')
  @RequirePermissions('rfq:create')
  submitRfq(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      endClientId?: string;
      discloseEndClient?: boolean;
      contractId?: string;
      contractIds?: string[];
      /** 默认 true：模拟 FIX/API 自动直连发行商并按合约 UF 实时回价；传 false 时仅提交待人工拆发 */
      autoQuote?: boolean;
      productId: string;
      productCode: string;
      productName: string;
      solveKey: string;
      solveTitle: string;
      solveSuffix: string;
      notional: number;
      currency: string;
      terms: Record<string, string>;
    },
  ) {
    return this.rfq.submitBuyerRfq(session, body);
  }

  @Post('rfqs/:id/dispatch')
  @RequirePermissions('rfq:dispatch')
  dispatchRfq(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {issuerOrgIds: string[]; discloseEndClient: boolean},
  ) {
    return this.rfq.dispatchRfq(session, id, body.issuerOrgIds, body.discloseEndClient);
  }

  @Post('rfqs/:id/reply')
  @RequirePermissions('rfq:reply')
  replyRfq(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body()
    body: {
      issuerOrgId: string;
      quoteId?: string;
      action: 'quote' | 'reject';
      nakedValue?: number;
      validUntil?: string;
      reason?: string;
    },
  ) {
    return this.rfq.replyIssuerQuote(
      session,
      id,
      body.issuerOrgId,
      body.action === 'reject'
        ? {action: 'reject', reason: body.reason || '无法报价', quoteId: body.quoteId}
        : {
            action: 'quote',
            nakedValue: body.nakedValue ?? 0,
            validUntil: body.validUntil || '18:00',
            quoteId: body.quoteId,
          },
    );
  }

  @Post('rfqs/:id/release')
  @RequirePermissions('rfq:release')
  releaseRfq(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {quoteId: string; ufPercent: number},
  ) {
    return this.rfq.releaseQuoteToBuyer(session, id, body.quoteId, body.ufPercent);
  }

  @Post('rfqs/:id/unrelease')
  @RequirePermissions('rfq:release')
  unreleaseRfq(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {quoteId: string},
  ) {
    return this.rfq.unreleaseQuote(session, id, body.quoteId);
  }

  @Post('rfqs/:id/simulate-quotes')
  @RequirePermissions('rfq:reply')
  simulateQuotes(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.rfq.simulateIssuerQuotes(session, id);
  }

  @Post('rfqs/:id/reask')
  @RequirePermissions('rfq:create', 'rfq:dispatch')
  reaskRfq(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.rfq.reaskExpiredRfq(session, id);
  }

  @Post('daily-quotes/:id/toggle')
  @RequirePermissions('daily:manage')
  toggleDaily(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.rfq.toggleDailyQuotePublish(session, id);
  }

  @Patch('daily-quotes/:id/uf')
  @RequirePermissions('daily:manage')
  updateDailyUf(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {uf: number},
  ) {
    return this.rfq.updateDailyQuoteUf(session, id, body.uf);
  }
}
