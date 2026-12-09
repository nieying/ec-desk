import {Inject, Injectable} from '@nestjs/common';
import {
  hasPermission,
  type LifecyclePosition,
  projectOrderForSession,
  projectPositionForSession,
  projectRfqForSession,
  type RfqRequest,
  type TradeOrder,
} from '@ec-desk/shared';
import {
  mapClient,
  mapContract,
  mapDaily,
  mapListing,
  mapOrder,
  mapOrg,
  mapParam,
  mapPosition,
  mapProduct,
  mapRfq,
} from '../../common/mappers';
import {isDemoFeaturesEnabled, isProductionEnv} from '../../common/runtime-config';
import type {AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';
import {RedisService} from '../../infra/redis.service';
import {SeedService} from './seed.service';

@Injectable()
export class SystemService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(SeedService) private readonly seed: SeedService,
  ) {}

  async getHealth() {
    await this.prisma.$queryRaw`SELECT 1`;
    const redisOk = await this.redis.ping();
    return {
      ok: true,
      db: 'postgresql',
      redis: redisOk ? 'connected' : 'degraded',
      demoFeatures: isDemoFeaturesEnabled(),
      env: isProductionEnv() ? 'production' : process.env.NODE_ENV || 'development',
    };
  }

  async getBootstrap(session: AuthenticatedSession, mode: 'full' | 'workspace' = 'full') {
    const user = session.user;
    await this.redis.incrCounter(`ec:bootstrap:${user.side}:${mode}`);
    const lite = mode === 'workspace';

    type RfqWithQuotes = Parameters<typeof mapRfq>[0];
    type PosWithEvents = Parameters<typeof mapPosition>[0];

    const [orgs, contracts, endClients, params, products, rfqs, dailyQuotes, listings, orders, positions] =
      await Promise.all([
        this.prisma.organization.findMany(),
        this.prisma.orgContract.findMany({orderBy: {seq: 'desc'}}),
        this.prisma.endClient.findMany(),
        this.prisma.paramAtom.findMany({orderBy: {sortOrder: 'asc'}}),
        this.prisma.productDef.findMany({orderBy: {sortOrder: 'asc'}}),
        lite
          ? Promise.resolve([] as RfqWithQuotes[])
          : this.prisma.rfqRequest.findMany({include: {issuerQuotes: true}, orderBy: {seq: 'desc'}}),
        this.prisma.dailyQuote.findMany(),
        this.prisma.marketplaceListing.findMany({include: {joins: true}, orderBy: {seq: 'desc'}}),
        lite
          ? Promise.resolve([] as Awaited<ReturnType<PrismaService['tradeOrder']['findMany']>>)
          : this.prisma.tradeOrder.findMany({orderBy: {seq: 'desc'}}),
        lite
          ? Promise.resolve([] as PosWithEvents[])
          : this.prisma.lifecyclePosition.findMany({include: {events: true}, orderBy: {seq: 'desc'}}),
      ]);

    const coveredSet = new Set(user.coveredOrgIds || []);

    // 1. 终端客户行级隔离（终端客户自助账号硬隔离至本人档案）
    const linkedEcId = user.linkedEndClientId || '';
    const mappedClients = endClients
      .map((c) => mapClient(c))
      .filter((c) => {
        if (!hasPermission(user, 'client:read')) return false;
        if (user.side === 'buyer') {
          if (c.buyerOrgId !== user.orgId) return false;
          if (linkedEcId) return c.id === linkedEcId;
          if (user.dataScope === 'self') return c.advisorUserId === user.id;
          return true;
        }
        if (user.side === 'desk') {
          if (user.dataScope === 'covered_orgs') return coveredSet.has(c.buyerOrgId);
          return true;
        }
        return false;
      });

    const allowedClientIds = new Set(mappedClients.map((c) => c.id));

    // 2. RFQ 行级 + 字段级两档价格隔离（workspace 模式跳过，改走 /api/rfqs 分页）
    const projectedRfqs =
      lite || !hasPermission(user, 'rfq:read')
        ? []
        : rfqs
            .map((r) => projectRfqForSession(mapRfq(r), session))
            .filter((r): r is RfqRequest => r !== null)
            .filter((r) => {
              if (user.side === 'buyer' && linkedEcId) {
                return r.endClientId === linkedEcId;
              }
              if (user.side === 'buyer' && user.dataScope === 'self') {
                if (!r.endClientId) {
                  return !r.createdByUserId || r.createdByUserId === user.id;
                }
                return allowedClientIds.has(r.endClientId);
              }
              if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
                return coveredSet.has(r.buyerOrgId);
              }
              return true;
            })
            .map((r) => {
              // 分销台无内部价权限岗位（如覆盖销售、合规、运营）同样看不到裸价/UF/毛利
              if (user.side === 'desk' && !user.canViewInternalPrice) {
                return {
                  ...r,
                  issuerQuotes: r.issuerQuotes.map((q) => ({
                    ...q,
                    nakedValue: undefined,
                    uf: undefined,
                    grossMargin: undefined,
                  })),
                };
              }
              return r;
            });

    // 3. 每日报价板
    const projectedDaily = !hasPermission(user, 'daily:read')
      ? []
      : dailyQuotes
          .map((d) => mapDaily(d))
          .filter((d) => (user.side === 'buyer' ? d.published : user.side === 'desk'))
          .map((d) => (!user.canViewInternalPrice ? {...d, nakedValue: 0, uf: 0} : d));

    // 4. Marketplace
    const projectedListings = !hasPermission(user, 'marketplace:read')
      ? []
      : listings.map((l) => {
          const mapped = mapListing(l);
          if (user.side === 'buyer') {
            return {
              ...mapped,
              joins: mapped.joins.map((j) =>
                j.buyerOrgId === user.orgId
                  ? j
                  : {...j, endClientName: undefined, endClientId: undefined},
              ),
            };
          }
          return mapped;
        });

    // 5. 订单行级 + 字段级隔离（workspace 模式跳过，改走 /api/orders 分页）
    const projectedOrders =
      lite || !hasPermission(user, 'order:read')
        ? []
        : orders
            .map((o) => projectOrderForSession(mapOrder(o), session))
            .filter((o): o is TradeOrder => o !== null)
            .filter((o) => {
              if (user.side === 'buyer' && linkedEcId) {
                return o.endClientId === linkedEcId;
              }
              if (user.side === 'buyer' && user.dataScope === 'self') {
                if (!o.endClientId) {
                  return !o.createdByUserId || o.createdByUserId === user.id;
                }
                return allowedClientIds.has(o.endClientId);
              }
              if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
                return coveredSet.has(o.buyerOrgId);
              }
              return true;
            })
            .map((o) => {
              if (user.side === 'desk' && !user.canViewInternalPrice) {
                return {...o, nakedPrice: 0, uf: 0, grossMargin: 0, ibRebateBps: 0};
              }
              return o;
            });

    // 6. 存续持仓行级隔离（workspace 模式跳过，改走 /api/positions 分页）
    const projectedPositions =
      lite || !hasPermission(user, 'lifecycle:read')
        ? []
        : positions
            .map((p) => projectPositionForSession(mapPosition(p), session))
            .filter((p): p is LifecyclePosition => p !== null)
            .filter((p) => {
              if (user.side === 'buyer' && linkedEcId) {
                return p.endClientId === linkedEcId;
              }
              if (user.side === 'buyer' && user.dataScope === 'self') {
                if (!p.endClientId) {
                  return !p.createdByUserId || p.createdByUserId === user.id;
                }
                return allowedClientIds.has(p.endClientId);
              }
              if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
                return coveredSet.has(p.buyerOrgId);
              }
              return true;
            });

    // 7. 机构列表裁剪（买方看本机构、托管行、IB 以及脱敏的活跃发行商目录用于配置合约；发行商看本机构/托管行/IB；分销台看全量）
    const visibleOrgs = orgs
      .map((o) => mapOrg(o))
      .filter((o) => {
        if (user.side === 'desk') return true;
        if (o.id === user.orgId) return true;
        if (o.roleType === 'custodian' || o.roleType === 'ib') return true;
        if (user.side === 'buyer' && o.roleType === 'issuer' && o.status === 'active') return true;
        return false;
      })
      .map((o) => {
        if (user.side === 'buyer' && o.roleType === 'issuer') {
          return {
            ...o,
            creditLimitUsd: undefined,
            usedCreditUsd: undefined,
            contactEmail: '',
          };
        }
        return o;
      });

    // 8. 机构合约隔离（买方仅见本机构合约；分销台见全量；发行商不可见）
    const visibleContracts = !hasPermission(user, 'contract:read') && !hasPermission(user, 'contract:manage')
      ? []
      : contracts
          .map((c) => mapContract(c))
          .filter((c) => (user.side === 'desk' ? true : user.side === 'buyer' ? c.orgId === user.orgId : false));

    return {
      user,
      orgs: visibleOrgs,
      contracts: visibleContracts,
      endClients: mappedClients,
      catalog: {
        params: params.map((p) => mapParam(p)),
        products: products.map((p) => mapProduct(p)),
      },
      rfqs: projectedRfqs,
      dailyQuotes: projectedDaily,
      listings: projectedListings,
      orders: projectedOrders,
      positions: projectedPositions,
    };
  }

  /**
   * 导航角标 / 待办计数：只做聚合查询，不返回行数据。
   * 前端 workspace bootstrap 后以及关键写操作后调用即可。
   */
  async getWorkspaceSummary(session: AuthenticatedSession) {
    const user = session.user;
    const coveredSet = new Set(user.coveredOrgIds || []);
    const linkedEcId = user.linkedEndClientId || '';

    const [rfqRows, orderRows, posRows] = await Promise.all([
      hasPermission(user, 'rfq:read')
        ? this.prisma.rfqRequest.findMany({
            select: {
              id: true,
              status: true,
              buyerOrgId: true,
              endClientId: true,
              createdByUserId: true,
              issuerQuotes: {select: {status: true, issuerOrgId: true}},
            },
            take: 5000,
            orderBy: {seq: 'desc'},
          })
        : Promise.resolve([]),
      hasPermission(user, 'order:read')
        ? this.prisma.tradeOrder.findMany({
            select: {
              id: true,
              status: true,
              buyerOrgId: true,
              issuerOrgId: true,
              endClientId: true,
              createdByUserId: true,
            },
            take: 5000,
            orderBy: {seq: 'desc'},
          })
        : Promise.resolve([]),
      hasPermission(user, 'lifecycle:read')
        ? this.prisma.lifecyclePosition.findMany({
            select: {
              id: true,
              status: true,
              buyerOrgId: true,
              calcAgentOrgId: true,
              endClientId: true,
              createdByUserId: true,
              kiTriggered: true,
            },
            take: 5000,
            orderBy: {seq: 'desc'},
          })
        : Promise.resolve([]),
    ]);

    let allowedClientIds: Set<string> | null = null;
    if (user.side === 'buyer' && user.dataScope === 'self' && !linkedEcId) {
      const clients = await this.prisma.endClient.findMany({
        where: {buyerOrgId: user.orgId},
        select: {id: true, advisorUserId: true},
      });
      allowedClientIds = new Set(
        clients.filter((c) => !c.advisorUserId || c.advisorUserId === user.id).map((c) => c.id),
      );
    }

    const rfqVisible = rfqRows.filter((r) => {
      if (user.side === 'buyer') {
        if (r.buyerOrgId !== user.orgId) return false;
        if (linkedEcId) return r.endClientId === linkedEcId;
        if (user.dataScope === 'self') {
          if (!r.endClientId) return !r.createdByUserId || r.createdByUserId === user.id;
          return allowedClientIds?.has(r.endClientId) ?? false;
        }
        return true;
      }
      if (user.side === 'issuer') {
        return r.issuerQuotes.some((q) => q.issuerOrgId === user.orgId);
      }
      if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
        return coveredSet.has(r.buyerOrgId);
      }
      return user.side === 'desk';
    });

    const orderVisible = orderRows.filter((o) => {
      if (user.side === 'buyer') {
        if (o.buyerOrgId !== user.orgId) return false;
        if (linkedEcId) return o.endClientId === linkedEcId;
        if (user.dataScope === 'self') {
          if (!o.endClientId) return !o.createdByUserId || o.createdByUserId === user.id;
          return allowedClientIds?.has(o.endClientId) ?? false;
        }
        return true;
      }
      if (user.side === 'issuer') return o.issuerOrgId === user.orgId;
      if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
        return coveredSet.has(o.buyerOrgId);
      }
      return user.side === 'desk';
    });

    const posVisible = posRows.filter((p) => {
      if (user.side === 'buyer') {
        if (p.buyerOrgId !== user.orgId) return false;
        if (linkedEcId) return p.endClientId === linkedEcId;
        if (user.dataScope === 'self') {
          if (!p.endClientId) return !p.createdByUserId || p.createdByUserId === user.id;
          return allowedClientIds?.has(p.endClientId) ?? false;
        }
        return true;
      }
      if (user.side === 'issuer') return p.calcAgentOrgId === user.orgId;
      if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
        return coveredSet.has(p.buyerOrgId);
      }
      return user.side === 'desk';
    });

    return {
      badges: {
        pendingBuyerOrders: orderVisible.filter(
          (o) => o.status === 'pending_approval' || o.status === 'repriced',
        ).length,
        pendingDeskRfqs: rfqVisible.filter(
          (r) => r.status === 'submitted' || r.status === 'inquiring',
        ).length,
        pendingDeskOrders: orderVisible.filter(
          (o) => o.status === 'confirmed' || o.status === 'pending_approval',
        ).length,
        pendingIssuerRfqs: rfqVisible.filter((r) =>
          r.issuerQuotes.some((q) => q.issuerOrgId === user.orgId && q.status === 'pending'),
        ).length,
        pendingIssuerOrders: orderVisible.filter(
          (o) => o.status === 'pending_last_look' || o.status === 'confirmed',
        ).length,
      },
      counts: {
        rfqs: rfqVisible.length,
        orders: orderVisible.length,
        positions: posVisible.length,
        positionsActive: posVisible.filter((p) => p.status === 'active').length,
        positionsKi: posVisible.filter((p) => p.kiTriggered).length,
      },
    };
  }

  async resetAll(session: AuthenticatedSession) {
    await this.seed.resetDatabase();
    return this.getBootstrap(session, 'full');
  }
}
