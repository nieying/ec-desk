import {Body, Controller, Inject, Param, Patch, Post} from '@nestjs/common';
import type {
  CustodianStatus,
  OrderDocumentType,
  OrderExecutionType,
  OrderScheduleOverride,
  SettlementType,
  SplitAllocationItem,
} from '@ec-desk/shared';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {OrderService} from './order.service';

@Controller('orders')
export class OrderController {
  constructor(@Inject(OrderService) private readonly order: OrderService) {}

  @Post('from-rfq')
  @RequirePermissions('order:create')
  orderFromRfq(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      rfqId: string;
      quoteId?: string;
      endClientId?: string;
      currency?: string;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      settlementType?: SettlementType;
      notional?: number;
      sharesPerDay?: number;
      totalShares?: number;
      referenceSpotPrice?: number;
      denomination?: number;
    },
  ) {
    return this.order.placeOrderFromRfq(session, body.rfqId, {
      quoteId: body.quoteId,
      endClientId: body.endClientId,
      currency: body.currency,
      orderType: body.orderType,
      limitUnderlying: body.limitUnderlying,
      limitPrice: body.limitPrice,
      settlementType: body.settlementType,
      notional: body.notional,
      sharesPerDay: body.sharesPerDay,
      totalShares: body.totalShares,
      referenceSpotPrice: body.referenceSpotPrice,
      denomination: body.denomination,
    });
  }

  @Post('from-daily')
  @RequirePermissions('order:create')
  orderFromDaily(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      dailyQuoteId: string;
      endClientId?: string;
      notional?: number;
      currency?: string;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      settlementType?: SettlementType;
      sharesPerDay?: number;
      totalShares?: number;
      referenceSpotPrice?: number;
      denomination?: number;
    },
  ) {
    return this.order.placeOrderFromDaily(session, body.dailyQuoteId, body.endClientId, body.notional, {
      currency: body.currency,
      orderType: body.orderType,
      limitUnderlying: body.limitUnderlying,
      limitPrice: body.limitPrice,
      settlementType: body.settlementType,
      sharesPerDay: body.sharesPerDay,
      totalShares: body.totalShares,
      referenceSpotPrice: body.referenceSpotPrice,
      denomination: body.denomination,
    });
  }

  @Post('offline')
  @RequirePermissions('order:offline_create')
  createOfflineOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      source: 'external' | 'secondary';
      buyerOrgId: string;
      endClientId?: string;
      custodianOrgId?: string;
      contractId?: string;
      issuerOrgId: string;
      productCode: string;
      productName: string;
      solveKey?: string;
      underlying: string;
      tenor?: string;
      currency: string;
      notional: number;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      settlementType?: SettlementType;
      sharesPerDay?: number;
      totalShares?: number;
      referenceSpotPrice?: number;
      denomination?: number;
      clientPrice: number;
      nakedPrice: number;
      uf: number;
      isin?: string;
      valoren?: string;
      terms?: Record<string, string>;
    },
  ) {
    return this.order.createOfflineOrder(session, body);
  }

  @Post('unwind')
  @RequirePermissions('order:unwind')
  createUnwindOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      positionId: string;
      notional: number;
      unwindPrice: number;
      reason?: string;
    },
  ) {
    return this.order.createUnwindOrder(session, body);
  }

  @Patch(':id/amend')
  @RequirePermissions('order:amend')
  amendOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body()
    body: {
      reason: string;
      notional?: number;
      sharesPerDay?: number;
      totalShares?: number;
      denomination?: number | null;
      currency?: string;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      endClientId?: string;
      custodianOrgId?: string;
      isin?: string;
      valoren?: string;
      fixingPrices?: Record<string, number>;
      tradeDate?: string;
      issueDate?: string;
      finalValuationDate?: string;
      maturityDate?: string;
    },
  ) {
    return this.order.amendOrder(session, id, body);
  }

  @Post(':id/cancel')
  @RequirePermissions('order:amend')
  cancelOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {reason: string},
  ) {
    return this.order.cancelOrder(session, id, body.reason);
  }

  @Post(':id/approve')
  @RequirePermissions('order:approve')
  approveOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {approved: boolean; reason?: string},
  ) {
    return this.order.approveOrder(session, id, body.approved, body.reason);
  }

  @Post(':id/last-look')
  @RequirePermissions('order:last_look')
  lastLook(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {action: 'confirm' | 'reprice' | 'decline'; newClientPrice?: number; reason?: string; externalRef?: string},
  ) {
    return this.order.issuerLastLook(session, id, body.action, body.newClientPrice, body.reason, body.externalRef);
  }

  @Post(':id/simulate-issuer-api')
  @RequirePermissions('order:read')
  simulateIssuerApi(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body?: {step?: 'fill' | 'confirm_ts'},
  ) {
    return this.order.simulateIssuerApiCallback(session, id, body?.step);
  }

  @Post(':id/reprice-reply')
  @RequirePermissions('order:create')
  replyReprice(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {accept: boolean; reason?: string},
  ) {
    return this.order.respondReprice(session, id, body.accept, body.reason);
  }

  @Post(':id/confirm-ts')
  @RequirePermissions('order:confirm_ts')
  confirmTs(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body()
    body: {
      isin?: string;
      valoren?: string;
      fixingPrices?: Record<string, number>;
      autoFetchMarketFixing?: boolean;
      tradeDate?: string;
      issueDate?: string;
      finalValuationDate?: string;
      maturityDate?: string;
      officialSchedule?: OrderScheduleOverride[];
      finalTsDocument?: {
        name: string;
        mimeType?: string;
        sizeBytes?: number;
        contentBase64?: string;
        url?: string;
        note?: string;
      };
      reason?: string;
    },
  ) {
    return this.order.confirmOrderTs(session, id, body);
  }

  @Post(':id/documents')
  @RequirePermissions('order:read')
  addDocument(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body()
    body: {
      type: OrderDocumentType;
      name: string;
      mimeType?: string;
      sizeBytes?: number;
      contentBase64?: string;
      url?: string;
      note?: string;
    },
  ) {
    return this.order.addOrderDocument(session, id, body);
  }

  @Patch(':id/custodian')
  @RequirePermissions('order:custodian')
  updateCustodian(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {status: CustodianStatus; note?: string},
  ) {
    return this.order.updateCustodianStatus(session, id, body.status, body.note);
  }

  @Post(':id/split')
  @RequirePermissions('order:split')
  splitOrder(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {allocations: SplitAllocationItem[]; reason?: string},
  ) {
    return this.order.splitOrder(session, id, body.allocations, body.reason);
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
