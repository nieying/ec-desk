import {Body, Controller, Inject, Param, Patch, Post} from '@nestjs/common';
import type {DelistReason} from '@ec-desk/shared';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {MarketplaceService} from './marketplace.service';

@Controller('listings')
export class MarketplaceController {
  constructor(@Inject(MarketplaceService) private readonly marketplace: MarketplaceService) {}

  @Post()
  @RequirePermissions('marketplace:create')
  createListing(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      rfqId?: string;
      orderId?: string;
      quoteId?: string;
      denomination: number;
      minSize: number;
      maxSize: number;
      deadline: string;
      clientNotePrice: number;
    },
  ) {
    if (body.orderId) {
      return this.marketplace.createListingFromOrder(session, body.orderId, body);
    }
    return this.marketplace.createListingFromRfq(session, body.rfqId || '', body);
  }

  @Post(':id/join')
  @RequirePermissions('marketplace:join')
  joinListing(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {amount: number; endClientId?: string},
  ) {
    return this.marketplace.joinListing(session, id, body.amount, body.endClientId);
  }

  @Post(':id/joins/:joinId/review')
  @RequirePermissions('marketplace:manage')
  reviewJoin(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Param('joinId') joinId: string,
    @Body()
    body: {
      decision: 'accept' | 'reject';
      reasonType?: 'price_changed' | 'other';
      note?: string;
    },
  ) {
    return this.marketplace.reviewJoin(
      session,
      id,
      joinId,
      body.decision,
      body.decision === 'reject'
        ? {reasonType: body.reasonType ?? 'other', note: body.note}
        : undefined,
    );
  }

  @Post(':id/confirm')
  @RequirePermissions('marketplace:manage')
  confirmListing(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.marketplace.confirmListing(session, id);
  }

  @Patch(':id/terms')
  @RequirePermissions('marketplace:manage')
  updateListingTerms(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {clientNotePrice: number; denomination: number},
  ) {
    return this.marketplace.updateListingTerms(session, id, body.clientNotePrice, body.denomination);
  }

  @Post(':id/delist')
  @RequirePermissions('marketplace:manage')
  delistListing(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {reason: DelistReason; note?: string},
  ) {
    return this.marketplace.delistListing(session, id, body.reason, body.note || '');
  }
}
