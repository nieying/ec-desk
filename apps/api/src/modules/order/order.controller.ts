import {Body, Controller, Inject, Param, Patch, Post} from '@nestjs/common';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {OrderService} from './order.service';

@Controller('orders')
export class OrderController {
  constructor(@Inject(OrderService) private readonly order: OrderService) {}

  @Post('from-rfq')
  @RequirePermissions('order:create')
  orderFromRfq(@SessionCtx() session: AuthenticatedSession, @Body() body: {rfqId: string; notional?: number}) {
    return this.order.placeOrderFromRfq(session, body.rfqId, body.notional);
  }

  @Post('from-daily')
  @RequirePermissions('order:create')
  orderFromDaily(
    @SessionCtx() session: AuthenticatedSession,
    @Body() body: {dailyQuoteId: string; endClientId: string; notional: number},
  ) {
    return this.order.placeOrderFromDaily(session, body.dailyQuoteId, body.endClientId, body.notional);
  }

  @Post('offline')
  @RequirePermissions('order:offline_create')
  createOfflineOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      source: 'external' | 'secondary';
      buyerOrgId: string;
      endClientId: string;
      issuerOrgId: string;
      productCode: string;
      productName: string;
      underlying: string;
      tenor?: string;
      currency: string;
      notional: number;
      clientPrice: number;
      nakedPrice: number;
      uf: number;
      isin?: string;
    },
  ) {
    return this.order.createOfflineOrder(session, body);
  }

  @Post(':id/approve')
  @RequirePermissions('order:approve')
  approveOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {approved: boolean},
  ) {
    return this.order.approveOrder(session, id, body.approved);
  }

  @Post(':id/last-look')
  @RequirePermissions('order:last_look')
  lastLook(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {action: 'confirm' | 'reprice' | 'decline'; newClientPrice?: number},
  ) {
    return this.order.issuerLastLook(session, id, body.action, body.newClientPrice);
  }

  @Post(':id/reprice-reply')
  @RequirePermissions('order:create')
  replyReprice(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {accept: boolean},
  ) {
    return this.order.respondReprice(session, id, body.accept);
  }

  @Patch(':id/issuance')
  @RequirePermissions('order:settle')
  assignIssuance(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {isin: string; valoren: string},
  ) {
    return this.order.assignIssuanceIds(session, id, body.isin, body.valoren);
  }

  @Post(':id/settle')
  @RequirePermissions('order:settle')
  settleOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body?: {isin?: string; valoren?: string},
  ) {
    return this.order.settleOrderToLifecycle(session, id, body?.isin, body?.valoren);
  }
}
