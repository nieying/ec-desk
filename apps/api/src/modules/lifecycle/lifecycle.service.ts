import {ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {type ActiveSession, projectPositionForSession, simulateNextObservation} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {mapPosition} from '../../common/mappers';
import {requireSide} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';

@Injectable()
export class LifecycleService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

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
    const existingIds = new Set(row.events.map((e) => e.id));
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

    await this.audit.log(session, 'LIFECYCLE_OBS', 'position', posId, `obs=${observedPricePct}% -> ${next.status}`);
    const updated = await this.prisma.lifecyclePosition.findUnique({
      where: {id: posId},
      include: {events: true},
    });
    return projectPositionForSession(mapPosition(updated!), session);
  }
}
