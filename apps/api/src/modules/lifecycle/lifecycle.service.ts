import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  type ActiveSession,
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

@Injectable()
export class LifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LifecycleService.name);
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MarketService) private readonly market: MarketService,
  ) {}

  onModuleInit() {
    // 生产/开发环境下启动后台定时巡检（每 15 分钟巡检一次到期观察日；测试环境不启定时器）
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
    this.schedulerTimer = setInterval(() => {
      void this.autoEvaluateDuePositionsSilent();
    }, 15 * 60_000);
  }

  onModuleDestroy() {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private async autoEvaluateDuePositionsSilent() {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const rows = await this.prisma.lifecyclePosition.findMany({
        where: {status: 'active'},
        include: {events: true},
      });
      for (const row of rows) {
        const pos = mapPosition(row);
        const schedule = generateObservationSchedule(pos, today);
        const hasDue = schedule.some((s) => s.status === 'due');
        if (!hasDue) continue;
        await this.evaluateSinglePositionInternal(pos, {asOfDate: today, forceNextPeriod: false});
      }
    } catch (err) {
      this.logger.warn(`Auto lifecycle batch check skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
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
    // 若订单在 Final TS 环节确认了官方观察日历，覆盖对应期次的观察日
    if (pos.terms?.officialSchedule) {
      try {
        const overrides = JSON.parse(String(pos.terms.officialSchedule)) as Array<{
          period: number;
          adjustedDate: string;
          koPct?: number;
          note?: string;
        }>;
        if (Array.isArray(overrides)) {
          const map = new Map(overrides.map((o) => [Number(o.period), o]));
          for (const item of schedule) {
            const ov = map.get(item.period);
            if (ov?.adjustedDate) {
              item.adjustedDate = ov.adjustedDate;
              if (ov.koPct != null && Number.isFinite(Number(ov.koPct))) {
                item.effectiveKoPct = Number(ov.koPct);
              }
              if (ov.note) {
                item.shiftedReason = item.shiftedReason ? `${item.shiftedReason}；${ov.note}` : ov.note;
              }
            }
          }
        }
      } catch {
        // ignore malformed override
      }
    }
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

  private async persistUpdatedPosition(posId: string, prevEvents: Array<{id: string}>, next: LifecyclePosition) {
    const existingIds = new Set(prevEvents.map((e) => e.id));
    const newEvents = next.events.filter((e) => !existingIds.has(e.id));

    await this.prisma.$transaction(async (tx) => {
      await tx.lifecyclePosition.update({
        where: {id: posId},
        data: {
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
      for (const ev of newEvents) {
        await tx.lifecycleEvent.create({
          data: {
            id: ev.id,
            positionId: posId,
            date: ev.date,
            type: ev.type,
            observedPrice: ev.observedPrice,
            summary: ev.summary,
            cashAmount: ev.cashAmount,
            sharesCount: ev.sharesCount ?? null,
            verifiedByCalcAgent: ev.verifiedByCalcAgent,
          },
        });
      }
    });
    return newEvents;
  }

  private async evaluateSinglePositionInternal(
    pos: LifecyclePosition,
    options: {asOfDate: string; forceNextPeriod: boolean; spotOverrides?: Record<string, number>},
  ): Promise<{updatedPos: LifecyclePosition; generatedCount: number; worstOf?: UnderlyingPerformance}> {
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

    const {worstOf} = await this.computeUnderlyingPerformances(pos, options.spotOverrides);
    const savedInitials = this.parseInitialPrices(pos);
    const parsedUnderlyings = parseUnderlyings(pos.underlying);

    let working = pos;
    let totalGenerated = 0;

    for (const slot of targetPeriods) {
      if (working.status !== 'active') break;

      // 计算该观察日各标的相对表现，取 Worst-of（若传了 spotOverrides 直接使用，否则按历史/最新收盘）
      let worstPerf = worstOf?.performancePct ?? 100;
      let worstSym = worstOf?.symbol ?? parsedUnderlyings[0]?.code ?? 'NVDA.US';
      let worstSpot = worstOf?.spotPrice ?? working.initialPrice;
      let periodHighPerf: number | undefined;

      if (!options.spotOverrides && slot.adjustedDate <= options.asOfDate) {
        const perfs = await Promise.all(
          parsedUnderlyings.map(async (u, idx) => {
            const std = this.market.toStandardSymbol(u.code);
            const bar = await this.market.getHistoricalBar(std, slot.adjustedDate);
            const init =
              savedInitials[std] ??
              (idx === 0 && working.initialPrice && working.initialPrice !== 100
                ? working.initialPrice
                : u.defaultSpotPrice || bar.close);
            return {
              symbol: std,
              spot: bar.close,
              perf: init > 0 ? round2((bar.close / init) * 100) : 100,
              highPerf: init > 0 ? round2((bar.periodHigh / init) * 100) : 100,
            };
          }),
        );
        if (perfs.length) {
          perfs.sort((a, b) => a.perf - b.perf);
          worstPerf = perfs[0].perf;
          worstSym = perfs[0].symbol;
          worstSpot = perfs[0].spot;
          periodHighPerf = Math.min(...perfs.map((p) => p.highPerf));
        }
      }

      const prevEvents = working.events;
      const next = evaluateLifecycleObservation(working, {
        observedPricePct: worstPerf,
        date: slot.adjustedDate,
        worstUnderlyingSymbol: worstSym,
        worstUnderlyingSpot: worstSpot,
        periodHighPct: periodHighPerf,
        verifiedByCalcAgent: false,
      });
      const createdEvents = await this.persistUpdatedPosition(pos.id, prevEvents, next);
      totalGenerated += createdEvents.length;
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
    if (session.side === 'issuer' && row.calcAgentOrgId !== session.issuerOrgId) {
      throw new ForbiddenException('非本行担任计算代理人的票据，无权操作存续');
    }
    const pos = mapPosition(row);
    if (pos.status !== 'active') {
      throw new BadRequestException('该持仓已结束存续，无需继续评估');
    }

    const asOfDate = options?.asOfDate || new Date().toISOString().slice(0, 10);
    const result = await this.evaluateSinglePositionInternal(pos, {
      asOfDate,
      forceNextPeriod: options?.forceNextPeriod ?? true,
      spotOverrides: options?.spotOverrides,
    });

    await this.audit.log(
      session,
      'LIFECYCLE_MARKET_EVAL',
      'position',
      posId,
      `asOf=${asOfDate}, events=+${result.generatedCount}, status=${result.updatedPos.status}`,
    );

    const updated = await this.prisma.lifecyclePosition.findUnique({
      where: {id: posId},
      include: {events: true},
    });
    return {
      position: projectPositionForSession(mapPosition(updated!), session),
      generatedEventsCount: result.generatedCount,
      worstOf: result.worstOf,
    };
  }

  async runBatchMarketEvaluation(session: AuthenticatedSession, asOfDate?: string) {
    requireSide(session, 'desk');
    const today = asOfDate || new Date().toISOString().slice(0, 10);
    const rows = await this.prisma.lifecyclePosition.findMany({
      where: {status: 'active'},
      include: {events: true},
    });

    let evaluatedPositions = 0;
    let generatedEventsCount = 0;
    const details: Array<{positionId: string; code: string; generated: number; status: string}> = [];

    for (const row of rows) {
      const pos = mapPosition(row);
      const res = await this.evaluateSinglePositionInternal(pos, {
        asOfDate: today,
        forceNextPeriod: false,
      });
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

    await this.audit.log(
      session,
      'LIFECYCLE_BATCH_EVAL',
      'system',
      'lifecycle',
      `asOf=${today}, scanned=${rows.length}, evaluated=${evaluatedPositions}, events=+${generatedEventsCount}`,
    );

    return {
      asOfDate: today,
      scannedActiveCount: rows.length,
      evaluatedPositions,
      generatedEventsCount,
      details,
    };
  }

  async recordObservation(session: ActiveSession, posId: string, observedPricePct: number, date: string) {
    requireSide(session, 'desk', 'issuer');
    const row = await this.prisma.lifecyclePosition.findUnique({
      where: {id: posId},
      include: {events: true},
    });
    if (!row) throw new NotFoundException('持仓不存在');
    if (session.side === 'issuer' && row.calcAgentOrgId !== session.issuerOrgId) {
      throw new ForbiddenException('非本行担任计算代理人的票据，无权操作存续');
    }

    const next = simulateNextObservation(mapPosition(row), observedPricePct, date);
    await this.persistUpdatedPosition(posId, row.events, next);

    await this.audit.log(session, 'LIFECYCLE_OBS', 'position', posId, `obs=${observedPricePct}% -> ${next.status}`);
    const updated = await this.prisma.lifecyclePosition.findUnique({
      where: {id: posId},
      include: {events: true},
    });
    return projectPositionForSession(mapPosition(updated!), session);
  }
}
