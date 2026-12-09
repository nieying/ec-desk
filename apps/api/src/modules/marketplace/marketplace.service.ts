import {BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {
  type ActiveSession,
  confirmMarketplaceListing,
  createMarketplaceListing,
  delistMarketplaceListing,
  type DelistReason,
  orgShortLabel,
  placeJoinOrderOnListing,
  reviewJoinOrderOnListing,
  round2,
  updateListingDenomination,
} from '@ec-desk/shared';
import {assertBuyerModule} from '../../common/buyer-modules.guard';
import {AuditService} from '../../common/audit.service';
import {mapListing, mapOrg, mapRfq, nowLabel} from '../../common/mappers';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';

@Injectable()
export class MarketplaceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async assertBuyerMarketplace(
    session: ActiveSession,
    feature: 'create' | 'join',
  ) {
    if (session.side !== 'buyer') return;
    const buyer = await this.prisma.organization.findUnique({where: {id: session.buyerOrgId}});
    assertBuyerModule(session as AuthenticatedSession, buyer ? mapOrg(buyer) : null, 'marketplace', feature);
  }

  async createListingFromRfq(
    session: ActiveSession,
    rfqId: string,
    config: {quoteId?: string; denomination: number; minSize: number; maxSize: number; deadline: string; clientNotePrice: number},
  ) {
    requireSide(session, 'buyer', 'desk');
    await this.assertBuyerMarketplace(session, 'create');
    const rfqRow = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!rfqRow) throw new NotFoundException('询价单不存在');
    if (session.side === 'buyer' && rfqRow.buyerOrgId !== session.buyerOrgId) {
      throw new ForbiddenException('无权操作其他机构询价');
    }
    const rfq = mapRfq(rfqRow);
    const iq =
      (config.quoteId ? rfq.issuerQuotes.find((q) => q.id === config.quoteId && q.status === 'released') : undefined) ??
      rfq.issuerQuotes.find((q) => q.id === rfq.releasedQuoteId) ??
      rfq.issuerQuotes.find((q) => q.status === 'released') ??
      rfq.issuerQuotes[0];
    if (!iq) throw new BadRequestException('询价单需先有已选发行商报价');

    const existingRows = await this.prisma.marketplaceListing.findMany({include: {joins: true}});
    const existing = existingRows.map((r) => mapListing(r));
    const listing = createMarketplaceListing({
      id: `lst-${Date.now()}`,
      code: `MKT-2612-${String(existing.length + 1).padStart(2, '0')}`,
      sourceType: 'rfq',
      sourceId: rfq.id,
      initiatorName: session.side === 'buyer' ? rfq.buyerOrgName : 'S&P 分销台',
      productCode: rfq.productCode,
      productName: rfq.productName,
      underlying: rfq.terms.underlying || 'NVDA',
      currency: rfq.currency,
      issuerOrgId: iq.issuerOrgId,
      issuerName: iq.issuerName,
      clientNotePrice: iq.clientPrice ?? config.clientNotePrice,
      denomination: config.denomination,
      minSize: config.minSize,
      maxSize: config.maxSize,
      deadline: config.deadline,
      terms: {...rfq.terms},
      existingListings: existing,
      createdAt: nowLabel(),
    });

    const created = await this.prisma.marketplaceListing.create({
      data: {
        id: listing.id,
        code: listing.code,
        sourceType: listing.sourceType,
        sourceId: listing.sourceId,
        initiatorName: listing.initiatorName,
        productCode: listing.productCode,
        productName: listing.productName,
        underlying: listing.underlying,
        currency: listing.currency,
        issuerOrgId: listing.issuerOrgId,
        issuerName: listing.issuerName,
        clientNotePrice: listing.clientNotePrice,
        denomination: listing.denomination,
        minSize: listing.minSize,
        maxSize: listing.maxSize,
        deadline: listing.deadline,
        terms: listing.terms as unknown as object,
        status: listing.status,
        createdAt: listing.createdAt,
      },
      include: {joins: true},
    });
    return mapListing(created);
  }

  async createListingFromOrder(
    session: ActiveSession,
    orderId: string,
    config: {denomination: number; minSize: number; maxSize: number; deadline: string; clientNotePrice: number},
  ) {
    await this.assertBuyerMarketplace(session, 'create');
    requireSide(session, 'buyer', 'desk');
    const ordRow = await this.prisma.tradeOrder.findUnique({where: {id: orderId}});
    if (!ordRow) throw new NotFoundException('订单不存在');
    if (session.side === 'buyer' && ordRow.buyerOrgId !== session.buyerOrgId) {
      throw new ForbiddenException('无权操作其他机构订单');
    }

    const existingRows = await this.prisma.marketplaceListing.findMany({include: {joins: true}});
    const existing = existingRows.map((r) => mapListing(r));
    const terms = (ordRow.terms as Record<string, string>) || {};
    const listing = createMarketplaceListing({
      id: `lst-${Date.now()}`,
      code: `MKT-2612-${String(existing.length + 1).padStart(2, '0')}`,
      sourceType: 'order',
      sourceId: ordRow.id,
      initiatorName: session.side === 'buyer' ? ordRow.buyerOrgName : 'S&P 分销台',
      productCode: ordRow.productCode,
      productName: ordRow.productName,
      underlying: terms.underlying || 'NVDA.US',
      currency: ordRow.currency,
      issuerOrgId: ordRow.issuerOrgId,
      issuerName: ordRow.issuerName,
      clientNotePrice: config.clientNotePrice || Number(terms.notePrice || 99),
      denomination: config.denomination,
      minSize: config.minSize,
      maxSize: config.maxSize,
      deadline: config.deadline,
      terms: {...terms},
      existingListings: existing,
      createdAt: nowLabel(),
    });

    const created = await this.prisma.marketplaceListing.create({
      data: {
        id: listing.id,
        code: listing.code,
        sourceType: listing.sourceType,
        sourceId: listing.sourceId,
        initiatorName: listing.initiatorName,
        productCode: listing.productCode,
        productName: listing.productName,
        underlying: listing.underlying,
        currency: listing.currency,
        issuerOrgId: listing.issuerOrgId,
        issuerName: listing.issuerName,
        clientNotePrice: listing.clientNotePrice,
        denomination: listing.denomination,
        minSize: listing.minSize,
        maxSize: listing.maxSize,
        deadline: listing.deadline,
        terms: listing.terms as unknown as object,
        status: listing.status,
        createdAt: listing.createdAt,
      },
      include: {joins: true},
    });
    return mapListing(created);
  }

  async joinListing(session: ActiveSession, listingId: string, amount: number, endClientId?: string) {
    requireSide(session, 'buyer');
    await this.assertBuyerMarketplace(session, 'join');
    const row = await this.prisma.marketplaceListing.findUnique({
      where: {id: listingId},
      include: {joins: true},
    });
    if (!row) throw new NotFoundException('跟单不存在');
    const buyer = await this.prisma.organization.findUnique({where: {id: session.buyerOrgId}});
    if (!buyer) throw new NotFoundException('买方机构不存在');
    const client = endClientId ? await this.prisma.endClient.findUnique({where: {id: endClientId}}) : null;

    let result;
    try {
      result = placeJoinOrderOnListing(mapListing(row), {
        id: `join-${Date.now()}`,
        buyerOrgId: buyer.id,
        buyerOrgName: buyer.name,
        endClientId: client?.id,
        endClientName: client?.name,
        amount,
        createdAt: nowLabel(),
      });
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : '拼单参数不合法');
    }

    await this.prisma.$transaction([
      this.prisma.joinOrder.create({
        data: {
          id: result.join.id,
          listingId: result.join.listingId,
          buyerOrgId: result.join.buyerOrgId,
          buyerOrgName: result.join.buyerOrgName,
          endClientId: result.join.endClientId ?? null,
          endClientName: result.join.endClientName ?? null,
          amount: result.join.amount,
          units: result.join.units,
          lockedNotePrice: result.join.lockedNotePrice,
          status: result.join.status,
          createdAt: result.join.createdAt,
        },
      }),
      this.prisma.marketplaceListing.update({
        where: {id: listingId},
        data: {status: result.listing.status},
      }),
    ]);

    const updated = await this.prisma.marketplaceListing.findUnique({where: {id: listingId}, include: {joins: true}});
    return mapListing(updated!);
  }

  async reviewJoin(
    session: ActiveSession,
    listingId: string,
    joinId: string,
    decision: 'accept' | 'reject',
    rejectDetail?: {reasonType: 'price_changed' | 'other'; note?: string},
  ) {
    requireSide(session, 'desk');
    const row = await this.prisma.marketplaceListing.findUnique({
      where: {id: listingId},
      include: {joins: true},
    });
    if (!row) throw new NotFoundException('跟单不存在');

    let result;
    try {
      result = reviewJoinOrderOnListing(mapListing(row), joinId, decision, rejectDetail);
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : '审核失败');
    }

    await this.prisma.$transaction(async (tx) => {
      const targetJoin = result.listing.joins.find((j) => j.id === joinId)!;
      const claimed = await tx.joinOrder.updateMany({
        where: {id: joinId, listingId, status: 'pending'},
        data: {
          status: targetJoin.status,
          rejectReasonType: targetJoin.rejectReasonType ?? null,
          rejectNote: targetJoin.rejectNote ?? null,
        },
      });
      if (claimed.count !== 1) throw new ConflictException('跟单申请已处理');
      let createdOrderId: string | null = null;
      if (result.acceptedJoin) {
        const aj = result.acceptedJoin;
        const client =
          (aj.endClientId ? await tx.endClient.findFirst({where: {id: aj.endClientId, buyerOrgId: aj.buyerOrgId}}) : null) ??
          (await tx.endClient.findFirst({where: {buyerOrgId: aj.buyerOrgId}}));
        const custodian =
          (client ? await tx.organization.findUnique({where: {id: client.custodianOrgId}}) : null) ??
          (await tx.organization.findFirst({where: {roleType: 'custodian'}}));
        const issuerOrg = await tx.organization.findUnique({where: {id: row.issuerOrgId}});
        const listingTerms = (row.terms && typeof row.terms === 'object' ? row.terms : {}) as Record<string, string>;

        const [{seq}] = await tx.$queryRaw<{seq: number}[]>`
          SELECT nextval(pg_get_serial_sequence('"TradeOrder"', 'seq'))::integer AS seq`;
        const ord = await tx.tradeOrder.create({
          data: {
            id: `ord-${randomUUID()}`,
            code: `ORD-MKT-${seq}`,
            seq,
            source: 'marketplace',
            listingId: row.id,
            buyerOrgId: aj.buyerOrgId,
            buyerOrgName: aj.buyerOrgName,
            endClientId: client?.id ?? '',
            endClientName: aj.endClientName || client?.name || '待指定',
            custodianOrgId: custodian?.id ?? '',
            custodianName: orgShortLabel(custodian, '默认托管行'),
            issuerOrgId: row.issuerOrgId,
            issuerName: orgShortLabel(issuerOrg, row.issuerName),
            productCode: row.productCode,
            productName: row.productName,
            currency: row.currency,
            notional: aj.amount,
            orderType: 'MARKET_PRICE',
            quantityMode: 'notional',
            denomination: row.denomination,
            solveKey: 'notePrice',
            clientPrice: aj.lockedNotePrice,
            nakedPrice: round2(aj.lockedNotePrice - 1.2),
            uf: 1.2,
            grossMargin: 1.2,
            ibOrgId: client?.ibOrgId ?? null,
            ibRebateBps: client?.ibRebateBps ?? 0,
            terms: {
              ...listingTerms,
              underlying: row.underlying,
              currency: row.currency,
              denomination: String(row.denomination),
              notePrice: String(aj.lockedNotePrice),
            },
            approvalRequired: false,
            status: 'confirmed',
            createdAt: nowLabel(),
          },
        });
        createdOrderId = ord.id;
        await this.audit.record(tx, session, 'ORDER_CREATE_MARKETPLACE', 'order', ord.id, `${ord.code} from ${row.code}`);
      }

      if (createdOrderId) await tx.joinOrder.update({
        where: {id: joinId},
        data: {orderId: createdOrderId},
      });
      await tx.marketplaceListing.update({
        where: {id: listingId},
        data: {status: result.listing.status},
      });
    });

    const updated = await this.prisma.marketplaceListing.findUnique({where: {id: listingId}, include: {joins: true}});
    return mapListing(updated!);
  }

  async confirmListing(session: ActiveSession, listingId: string) {
    requireSide(session, 'desk');
    const row = await this.prisma.marketplaceListing.findUnique({
      where: {id: listingId},
      include: {joins: true},
    });
    if (!row) throw new NotFoundException('跟单不存在');
    let next;
    try {
      next = confirmMarketplaceListing(mapListing(row));
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : '无法确认成单');
    }
    const updated = await this.prisma.marketplaceListing.update({
      where: {id: listingId},
      data: {status: next.status},
      include: {joins: true},
    });
    return mapListing(updated);
  }

  async updateListingTerms(session: ActiveSession, listingId: string, newPrice: number, newDenom: number) {
    requireSide(session, 'desk');
    const row = await this.prisma.marketplaceListing.findUnique({
      where: {id: listingId},
      include: {joins: true},
    });
    if (!row) throw new NotFoundException('跟单不存在');
    let mapped = {...mapListing(row), clientNotePrice: round2(newPrice)};
    try {
      if (newDenom !== mapped.denomination) {
        mapped = updateListingDenomination(mapped, newDenom);
      }
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : '面额调整不合法');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.marketplaceListing.update({
        where: {id: listingId},
        data: {clientNotePrice: mapped.clientNotePrice, denomination: mapped.denomination},
      });
      for (const j of mapped.joins) {
        await tx.joinOrder.update({where: {id: j.id}, data: {units: j.units}});
      }
    });
    const updated = await this.prisma.marketplaceListing.findUnique({where: {id: listingId}, include: {joins: true}});
    return mapListing(updated!);
  }

  async delistListing(session: ActiveSession, listingId: string, reason: DelistReason, note = '') {
    requireSide(session, 'desk');
    const row = await this.prisma.marketplaceListing.findUnique({
      where: {id: listingId},
      include: {joins: true},
    });
    if (!row) throw new NotFoundException('跟单不存在');
    const next = delistMarketplaceListing(mapListing(row), reason, note);

    await this.prisma.$transaction(async (tx) => {
      await tx.marketplaceListing.update({
        where: {id: listingId},
        data: {
          status: next.status,
          delistReason: next.delistReason ?? null,
          delistNote: next.delistNote ?? null,
        },
      });
      for (const j of next.joins) {
        await tx.joinOrder.update({where: {id: j.id}, data: {status: j.status}});
      }
    });
    const updated = await this.prisma.marketplaceListing.findUnique({where: {id: listingId}, include: {joins: true}});
    return mapListing(updated!);
  }
}
