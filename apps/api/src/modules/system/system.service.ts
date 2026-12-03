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
    return {ok: true, db: 'postgresql', redis: redisOk ? 'connected' : 'degraded'};
  }

  async getBootstrap(session: AuthenticatedSession) {
    const user = session.user;
    await this.redis.incrCounter(`ec:bootstrap:${user.side}`);

    const [orgs, contracts, endClients, params, products, rfqs, dailyQuotes, listings, orders, positions] =
      await Promise.all([
        this.prisma.organization.findMany(),
        this.prisma.orgContract.findMany({orderBy: {seq: 'desc'}}),
        this.prisma.endClient.findMany(),
        this.prisma.paramAtom.findMany({orderBy: {sortOrder: 'asc'}}),
        this.prisma.productDef.findMany({orderBy: {sortOrder: 'asc'}}),
        this.prisma.rfqRequest.findMany({include: {issuerQuotes: true}, orderBy: {seq: 'desc'}}),
        this.prisma.dailyQuote.findMany(),
        this.prisma.marketplaceListing.findMany({include: {joins: true}, orderBy: {seq: 'desc'}}),
        this.prisma.tradeOrder.findMany({orderBy: {seq: 'desc'}}),
        this.prisma.lifecyclePosition.findMany({include: {events: true}, orderBy: {seq: 'desc'}}),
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

    // 2. RFQ 行级 + 字段级两档价格隔离
    const projectedRfqs = !hasPermission(user, 'rfq:read')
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

    // 5. 订单行级 + 字段级隔离
    const projectedOrders = !hasPermission(user, 'order:read')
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

    // 6. 存续持仓行级隔离
    const projectedPositions = !hasPermission(user, 'lifecycle:read')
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

  async resetAll(session: AuthenticatedSession) {
    await this.seed.resetDatabase();
    return this.getBootstrap(session);
  }
}
