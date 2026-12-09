import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  evaluateLifecycleObservation,
  extractPositionMarkets,
  generateObservationSchedule,
  type LifecyclePosition,
  parseUnderlyings,
  type PositionScheduleOverview,
  projectPositionForSession,
  round2,
  simulateNextObservation,
  type UnderlyingPerformance,
} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {mapPosition} from '../../common/mappers';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';
import {MarketService} from '../market/market.service';
import {isIsoDate, useDemoSettlement} from '../order/settlement-evidence';

@Injectable()
export class LifecycleService {

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MarketService) private readonly market: MarketService,
  ) {}

  /** 服务端分页检索存续持仓（含事件），替代 bootstrap 全量拉取 */
  async listPositions(
    session: AuthenticatedSession,
    filters: {
      page?: number;
      pageSize?: number;
      keyword?: string;
      status?: string;
      endClientId?: string;
    } = {},
  ) {
    const {user} = session;
    if (!user || !['buyer', 'desk', 'issuer'].includes(user.side)) {
      throw new ForbiddenException('无权查看存续持仓');
    }

    const where: Record<string, unknown> = {};
    if (user.side === 'buyer') where.buyerOrgId = user.orgId;
    if (user.side === 'issuer') where.calcAgentOrgId = user.orgId;
    if (filters.endClientId) where.endClientId = filters.endClientId;
    if (filters.status && filters.status !== 'all') {
      if (filters.status === 'active') where.status = 'active';
      else if (filters.status === 'closed') where.status = {not: 'active'};
      else if (filters.status === 'knocked_out') where.status = 'knocked_out';
      else if (filters.status === 'ki') where.kiTriggered = true;
      else where.status = filters.status;
    }

    const [rows, clientRows] = await Promise.all([
      this.prisma.lifecyclePosition.findMany({
        where,
        include: {events: true},
        orderBy: {seq: 'desc'},
        take: 5000,
      }),
      user.side === 'buyer'
        ? this.prisma.endClient.findMany({
            where: {buyerOrgId: user.orgId},
            select: {id: true, advisorUserId: true},
          })
        : Promise.resolve([] as Array<{id: string; advisorUserId: string | null}>),
    ]);

    const coveredSet = new Set(user.coveredOrgIds || []);
    const linkedEcId = user.linkedEndClientId || '';
    const allowedClientIds = new Set(
      user.dataScope === 'self'
        ? clientRows.filter((c) => !c.advisorUserId || c.advisorUserId === user.id).map((c) => c.id)
        : clientRows.map((c) => c.id),
    );
    const kw = (filters.keyword || '').trim().toLowerCase();

    let items = rows
      .map((p) => projectPositionForSession(mapPosition(p), session))
      .filter((p): p is LifecyclePosition => p !== null)
      .filter((p) => {
        if (user.side === 'buyer' && linkedEcId) return p.endClientId === linkedEcId;
        if (user.side === 'buyer' && user.dataScope === 'self') {
          if (!p.endClientId) return !p.createdByUserId || p.createdByUserId === user.id;
          return allowedClientIds.has(p.endClientId);
        }
        if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
          return coveredSet.has(p.buyerOrgId);
        }
        return true;
      });

    if (kw) {
      items = items.filter((p) => {
        const hay = [
          p.code,
          p.isin,
          p.valoren,
          p.productName,
          p.productCode,
          p.underlying,
          p.buyerOrgName,
          p.endClientName,
          p.custodianName,
          p.calcAgentName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(kw);
      });
    }

    const stats = {
      total: items.length,
      active: items.filter((p) => p.status === 'active').length,
      closed: items.filter((p) => p.status !== 'active').length,
      knockedOut: items.filter((p) => p.status === 'knocked_out').length,
      ki: items.filter((p) => p.kiTriggered).length,
      notional: items.reduce((sum, p) => sum + (p.notional || 0), 0),
    };

    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(filters.pageSize) || 20));
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;

    return {
      items: items.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      totalPages,
      stats,
    };
  }

  private parseInitialPrices(pos: LifecyclePosition): Record<string, number> {
    const map: Record<string, number> = {};
    const raw = pos.terms?.initialPrices;
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Record<string, number>;
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'number' && v > 0) {
            map[this.market.toStandardSymbol(k)] = v;
          }
        }
      } catch {
        // ignore malformed json
      }
    }
    return map;
  }

  private async computeUnderlyingPerformances(
    pos: LifecyclePosition,
    spotOverrides?: Record<string, number>,
  ): Promise<{underlyings: UnderlyingPerformance[]; worstOf?: UnderlyingPerformance}> {
    const parsed = parseUnderlyings(pos.underlying);
    const symbols = parsed.map((u) => this.market.toStandardSymbol(u.code));
    const quotes = await this.market.getQuotes(symbols);
    const savedInitials = this.parseInitialPrices(pos);

    const list: UnderlyingPerformance[] = parsed.map((u, idx) => {
      const std = this.market.toStandardSymbol(u.code);
      const q = quotes[std];
      const spot =
        spotOverrides?.[std] != null && spotOverrides[std] > 0
          ? round2(spotOverrides[std])
          : q?.price ?? u.defaultSpotPrice ?? 100;
      const initial =
        savedInitials[std] ??
        (idx === 0 && pos.initialPrice && pos.initialPrice !== 100 ? pos.initialPrice : u.defaultSpotPrice || spot);
      const perf = initial > 0 ? round2((spot / initial) * 100) : 100;
      return {
        symbol: std,
        name: q?.zhName ? `${q.zhName} (${q.name})` : q?.name || std,
        market: q?.market ?? u.market,
        currency: q?.currency ?? u.quoteCurrency,
        initialPrice: round2(initial),
        spotPrice: round2(spot),
        performancePct: perf,
        changePct: q?.changePct ?? 0,
        isWorstOf: false,
        source: q?.source ?? 'fallback',
      };
    });

    if (list.length) {
      let worstIdx = 0;
      for (let i = 1; i < list.length; i++) {
        if (list[i].performancePct < list[worstIdx].performancePct) {
          worstIdx = i;
        }
      }
      list[worstIdx].isWorstOf = true;
      return {underlyings: list, worstOf: list[worstIdx]};
    }
    return {underlyings: list, worstOf: undefined};
  }

  async getPositionSchedule(
    session: AuthenticatedSession,
    posId: string,
    asOfDate?: string,
  ): Promise<PositionScheduleOverview> {
    const row = await this.prisma.lifecyclePosition.findUnique({
      where: {id: posId},
      include: {events: true},
    });
    if (!row) throw new NotFoundException('持仓不存在');
    const pos = mapPosition(row);
    const projected = projectPositionForSession(pos, session);
    if (!projected) throw new ForbiddenException('无权查看该持仓存续信息');
    if (session.side === 'buyer') {
      const linkedEcId = (session.user.linkedEndClientId || '').trim();
      if (linkedEcId) {
        if (pos.endClientId !== linkedEcId) {
          throw new ForbiddenException('终端客户自主账号仅可查看本人的存续持仓');
        }
      } else if (session.user.dataScope === 'self') {
        const client = pos.endClientId
          ? await this.prisma.endClient.findUnique({where: {id: pos.endClientId}})
          : null;
        if (client?.advisorUserId && client.advisorUserId !== session.user.id && pos.createdByUserId !== session.user.id) {
          throw new ForbiddenException('无权查看同事名下客户的存续持仓');
        }
      }
    }

    const today = asOfDate || new Date().toISOString().slice(0, 10);
    const markets = extractPositionMarkets(pos.underlying);
    const schedule = generateObservationSchedule(pos, today);
    const {underlyings, worstOf} = await this.computeUnderlyingPerformances(pos);

    return {
      positionId: pos.id,
      markets,
      asOfDate: today,
      underlyings,
      worstOf,
      schedule,
      nextDuePeriod: schedule.find((s) => s.status === 'due') ?? schedule.find((s) => s.status === 'upcoming'),
      holidaysSkippedCount: schedule.filter((s) => s.shiftedDays > 0).length,
    };
  }

  private async evaluateSinglePositionInternal(
    pos: LifecyclePosition,
    options: {asOfDate: string; forceNextPeriod: boolean; spotOverrides?: Record<string, number>},
  ): Promise<{updatedPos: LifecyclePosition; generatedCount: number; missingDate?: string; worstOf?: UnderlyingPerformance}> {
    if (pos.status !== 'active') {
      return {updatedPos: pos, generatedCount: 0};
    }
    const schedule = generateObservationSchedule(pos, options.asOfDate);
    let targetPeriods = schedule.filter((s) => s.status === 'due');
    if (!targetPeriods.length && options.forceNextPeriod) {
      const nextUpcoming = schedule.find((s) => s.status === 'upcoming');
      if (nextUpcoming) targetPeriods = [nextUpcoming];
    }
    if (!targetPeriods.length) {
      return {updatedPos: pos, generatedCount: 0};
    }

    const savedInitials = this.parseInitialPrices(pos);
    const parsedUnderlyings = parseUnderlyings(pos.underlying);
    let working = pos;
    let totalGenerated = 0;
    let worstOf: UnderlyingPerformance | undefined;

    for (const slot of targetPeriods) {
      if (working.status !== 'active') break;
      const inputs = await Promise.all(parsedUnderlyings.map(async (u, index) => {
        const symbol = this.market.toStandardSymbol(u.code);
        const initialPrice = savedInitials[symbol] ?? (index === 0 ? pos.initialPrice : undefined);
        const override = options.spotOverrides?.[symbol];
        const bar = options.spotOverrides ? null : await this.market.getHistoricalBar(symbol, slot.adjustedDate);
        const spotPrice = override ?? bar?.close;
        if (initialPrice == null || !Number.isFinite(initialPrice) || initialPrice <= 0 ||
            spotPrice == null || !Number.isFinite(spotPrice) || spotPrice < 0) return null;
        const performancePct = round2((spotPrice / initialPrice) * 100);
        return {symbol, name: symbol, market: u.market, currency: u.quoteCurrency,
          changePct: 0, initialPrice, spotPrice, performancePct,
          highPerf: bar ? round2((bar.periodHigh / initialPrice) * 100) : performancePct};
      }));
      if (!inputs.length || inputs.some((item) => item == null)) {
        return {updatedPos: working, generatedCount: totalGenerated, missingDate: slot.adjustedDate, worstOf};
      }
      const perfs = inputs.filter((item) => item !== null).sort((a, b) => a.performancePct - b.performancePct);
      const worst = perfs[0];
      worstOf = {...worst, isWorstOf: true, source: options.spotOverrides ? 'manual' : 'yahoo'};
      const next = evaluateLifecycleObservation(working, {
        observedPricePct: worst.performancePct,
        date: slot.adjustedDate,
        worstUnderlyingSymbol: worst.symbol,
        worstUnderlyingSpot: worst.spotPrice,
        periodHighPct: Math.min(...perfs.map((p) => p.highPerf)),
        officialSlot: slot,
        verifiedByCalcAgent: false,
      });
      totalGenerated += next.events.length - working.events.length;
      working = next;
    }

    return {updatedPos: working, generatedCount: totalGenerated, worstOf};
  }

  async evaluatePositionWithMarket(
    session: AuthenticatedSession,
    posId: string,
    options?: {asOfDate?: string; forceNextPeriod?: boolean; spotOverrides?: Record<string, number>},
  ) {
    requireSide(session, 'desk', 'issuer');
    const row = await this.prisma.lifecyclePosition.findUnique({
      where: {id: posId},
      include: {events: true},
    });
    if (!row) throw new NotFoundException('持仓不存在');
    const pos = mapPosition(row);
    this.assertObservationAccess(session, pos);
    if (pos.status !== 'active') {
      throw new BadRequestException('该持仓已结束存续，无需继续评估');
    }

    const asOfDate = options?.asOfDate || new Date().toISOString().slice(0, 10);
    if (!isIsoDate(asOfDate)) throw new BadRequestException('试算日期无效');
    const result = await this.evaluateSinglePositionInternal(pos, {
      asOfDate,
      forceNextPeriod: options?.forceNextPeriod ?? true,
      spotOverrides: options?.spotOverrides,
    });

    return {
      position: projectPositionForSession(result.updatedPos, session),
      generatedEventsCount: result.generatedCount,
      missingDate: result.missingDate,
      worstOf: result.worstOf,
    };
  }

  async runBatchMarketEvaluation(session: AuthenticatedSession, asOfDate?: string) {
    requireSide(session, 'desk');
    const today = asOfDate || new Date().toISOString().slice(0, 10);
    if (!isIsoDate(today)) throw new BadRequestException('试算日期无效');
    const rows = await this.prisma.lifecyclePosition.findMany({
      where: {status: 'active', ...(session.user.dataScope === 'covered_orgs' ? {buyerOrgId: {in: session.user.coveredOrgIds || []}} : {})},
      include: {events: true},
    });

    let evaluatedPositions = 0;
    let generatedEventsCount = 0;
    let missingDataCount = 0;
    const details: Array<{positionId: string; code: string; generated: number; status: string}> = [];

    for (const row of rows) {
      const pos = mapPosition(row);
      const res = await this.evaluateSinglePositionInternal(pos, {
        asOfDate: today,
        forceNextPeriod: false,
      });
      if (res.missingDate) missingDataCount += 1;
      if (res.generatedCount > 0) {
        evaluatedPositions += 1;
        generatedEventsCount += res.generatedCount;
        details.push({
          positionId: pos.id,
          code: pos.code,
          generated: res.generatedCount,
          status: res.updatedPos.status,
        });
      }
    }

    return {
      asOfDate: today,
      scannedActiveCount: rows.length,
      evaluatedPositions,
      generatedEventsCount,
      missingDataCount,
      details,
    };
  }

  async recordObservation(session: AuthenticatedSession, posId: string, observedPricePct: number, date: string, reference?: string, periodHighPct?: number) {
    requireSide(session, 'desk', 'issuer');
    const demo = useDemoSettlement();
    const today = new Date().toISOString().slice(0, 10);
    if (!isIsoDate(date) || (!demo && date > today)) throw new BadRequestException('观察日期无效或尚未到期');
    if (!Number.isFinite(observedPricePct) || observedPricePct < 0 ||
        (periodHighPct != null && (!Number.isFinite(periodHighPct) || periodHighPct < observedPricePct))) {
      throw new BadRequestException('观察水平须为非负数，期内最高水平不能低于收盘水平');
    }
    const sourceRef = typeof reference === 'string' ? reference.trim() : '';
    if ((!demo && !sourceRef) || sourceRef.length > 500) throw new BadRequestException('请提供不超过 500 字的计算代理回执来源');
    const row = await this.prisma.lifecyclePosition.findUnique({
      where: {id: posId},
      include: {events: true},
    });
    if (!row) throw new NotFoundException('持仓不存在');
    const pos = mapPosition(row);
    this.assertObservationAccess(session, pos);
    const getReceipt = () => this.prisma.positionObservation.findUnique({where: {positionId_date: {positionId: posId, date}}});
    const assertSameReceipt = (receipt: {observedPricePct: number; sourceRef: string; periodHighPct: number | null}) => {
      if (receipt.observedPricePct !== observedPricePct || receipt.sourceRef !== sourceRef ||
          receipt.periodHighPct !== (periodHighPct ?? null)) {
        throw new ConflictException('该观察日已入账，不可覆盖原回执');
      }
    };
    const receipt = await getReceipt();
    if (receipt) {
      assertSameReceipt(receipt);
      const current = await this.prisma.lifecyclePosition.findUniqueOrThrow({where: {id: posId}, include: {events: true}});
      return projectPositionForSession(mapPosition(current), session);
    }
    if (pos.status !== 'active') throw new BadRequestException('该持仓已结束存续');
    const slot = generateObservationSchedule(pos, today).find((item) => item.period === pos.currentPeriod + 1);
    if (!demo && (!slot || slot.adjustedDate !== date || slot.status !== 'due')) {
      throw new BadRequestException('只可按下一期已到期的观察日录入');
    }
    if (!demo && String(pos.terms?.koType || '').includes('Memory') && periodHighPct == null) {
      throw new BadRequestException('该票据需要录入计算代理确认的期内最高水平');
    }
    const next = !demo || slot?.adjustedDate === date
      ? evaluateLifecycleObservation(pos, {observedPricePct, date, periodHighPct, officialSlot: slot, verifiedByCalcAgent: true})
      : simulateNextObservation(pos, observedPricePct, date);
    try {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.lifecyclePosition.updateMany({
          where: {id: posId, revision: row.revision, status: 'active'},
          data: {
            revision: {increment: 1},
            currentPeriod: next.currentPeriod,
            kiTriggered: next.kiTriggered,
            missedPeriods: next.missedPeriods,
            accruedCouponAmount: next.accruedCouponAmount,
            paidCouponAmount: next.paidCouponAmount,
            accumulatedShares: next.accumulatedShares,
            nextObservationDate: next.nextObservationDate,
            status: next.status,
          },
        });
        if (claimed.count !== 1) throw new ConflictException('持仓已更新，请刷新后重试');
        await tx.positionObservation.create({
          data: {positionId: posId, period: next.currentPeriod, date, observedPricePct, sourceRef, periodHighPct},
        });
        const oldIds = new Set(row.events.map((event) => event.id));
        const events = next.events.filter((event) => !oldIds.has(event.id));
        if (events.length) await tx.lifecycleEvent.createMany({
          data: events.map((event) => ({...event, positionId: posId})),
        });
        await this.audit.record(tx, session, 'LIFECYCLE_OBS', 'position', posId,
          `period=${next.currentPeriod} date=${date} obs=${observedPricePct}% status=${next.status} ref=${sourceRef || 'demo'}`);
      });
      return projectPositionForSession(next, session);
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      const concurrent = await getReceipt();
      if (!concurrent) throw error;
      assertSameReceipt(concurrent);
      const current = await this.prisma.lifecyclePosition.findUniqueOrThrow({where: {id: posId}, include: {events: true}});
      return projectPositionForSession(mapPosition(current), session);
    }
  }

  private assertObservationAccess(session: AuthenticatedSession, position: LifecyclePosition) {
    if ((session.side === 'issuer' && position.calcAgentOrgId !== session.issuerOrgId) ||
        (session.side === 'desk' && session.user.dataScope === 'covered_orgs' &&
          !session.user.coveredOrgIds?.includes(position.buyerOrgId))) {
      throw new ForbiddenException('无权操作该持仓的存续记录');
    }
  }
}
