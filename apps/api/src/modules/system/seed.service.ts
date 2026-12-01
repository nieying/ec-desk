import {Inject, Injectable, OnModuleInit} from '@nestjs/common';
import {createSaasSeed, createSeed, SYSTEM_ROLES, type DataScope, type RoleCode, type Side} from '@ec-desk/shared';
import {nowLabel} from '../../common/mappers';
import {PrismaService} from '../../infra/prisma.service';
import {hashPassword} from '../auth/crypto.util';

export const DEFAULT_SEED_PASSWORD = 'EasyConnect#2026';

interface SeedUserSpec {
  id: string;
  email: string;
  displayName: string;
  orgId: string;
  side: Side;
  roleCode: RoleCode;
  dataScope: DataScope;
  coveredOrgIds?: string[];
}

export const SEED_USERS: SeedUserSpec[] = [
  // ======================== 分销台 ========================
  {
    id: 'usr-desk-admin',
    email: 'admin@easyconnect.io',
    displayName: 'Grace Chen (平台管理员)',
    orgId: 'org-desk',
    side: 'desk',
    roleCode: 'desk_admin',
    dataScope: 'all',
  },
  {
    id: 'usr-desk-trader',
    email: 'trader@easyconnect.io',
    displayName: 'Leo Trader (交易台)',
    orgId: 'org-desk',
    side: 'desk',
    roleCode: 'desk_trader',
    dataScope: 'all',
  },
  {
    id: 'usr-desk-sales',
    email: 'sales@easyconnect.io',
    displayName: 'Chloe Sales (覆盖销售)',
    orgId: 'org-desk',
    side: 'desk',
    roleCode: 'desk_sales',
    dataScope: 'covered_orgs',
    coveredOrgIds: ['org-eam-1'],
  },
  {
    id: 'usr-desk-ops',
    email: 'ops@easyconnect.io',
    displayName: 'Kevin Ops (存续运营)',
    orgId: 'org-desk',
    side: 'desk',
    roleCode: 'desk_ops',
    dataScope: 'all',
  },
  {
    id: 'usr-desk-finance',
    email: 'finance@easyconnect.io',
    displayName: 'Sophie Finance (收入财务)',
    orgId: 'org-desk',
    side: 'desk',
    roleCode: 'desk_finance',
    dataScope: 'all',
  },
  {
    id: 'usr-desk-product',
    email: 'product@easyconnect.io',
    displayName: 'Derek Structuring (产品经理)',
    orgId: 'org-desk',
    side: 'desk',
    roleCode: 'desk_product',
    dataScope: 'all',
  },

  // ======================== 买方机构 ========================
  {
    id: 'usr-buyer-alice',
    email: 'alice.pm@helvetia-eam.ch',
    displayName: 'Alice PM',
    orgId: 'org-eam-1',
    side: 'buyer',
    roleCode: 'buyer_advisor',
    dataScope: 'self',
  },
  {
    id: 'usr-buyer-ben',
    email: 'ben.pm@helvetia-eam.ch',
    displayName: 'Ben PM',
    orgId: 'org-eam-1',
    side: 'buyer',
    roleCode: 'buyer_advisor',
    dataScope: 'self',
  },
  {
    id: 'usr-buyer-cio',
    email: 'cio@helvetia-eam.ch',
    displayName: 'Victor CIO',
    orgId: 'org-eam-1',
    side: 'buyer',
    roleCode: 'buyer_cio',
    dataScope: 'org',
  },
  {
    id: 'usr-buyer-comp',
    email: 'compliance@helvetia-eam.ch',
    displayName: 'Claire Compliance',
    orgId: 'org-eam-1',
    side: 'buyer',
    roleCode: 'buyer_compliance',
    dataScope: 'org',
  },
  {
    id: 'usr-buyer-admin',
    email: 'admin@helvetia-eam.ch',
    displayName: 'Helvetia Admin',
    orgId: 'org-eam-1',
    side: 'buyer',
    roleCode: 'buyer_admin',
    dataScope: 'org',
  },
  {
    id: 'usr-buyer-marcus',
    email: 'marcus@cathaypb.hk',
    displayName: 'Marcus RM',
    orgId: 'org-pb-2',
    side: 'buyer',
    roleCode: 'buyer_advisor',
    dataScope: 'self',
  },
  {
    id: 'usr-buyer-elena',
    email: 'elena@apexfo.sg',
    displayName: 'Elena CIO',
    orgId: 'org-fo-3',
    side: 'buyer',
    roleCode: 'buyer_cio',
    dataScope: 'org',
  },

  // ======================== 发行商 ========================
  {
    id: 'usr-iss-jpm-quoter',
    email: 'quoter@jpmorgan.com',
    displayName: 'JPM Equity Quoter',
    orgId: 'org-jpm',
    side: 'issuer',
    roleCode: 'issuer_quoter',
    dataScope: 'org',
  },
  {
    id: 'usr-iss-jpm-ops',
    email: 'ops@jpmorgan.com',
    displayName: 'JPM Issuance Ops',
    orgId: 'org-jpm',
    side: 'issuer',
    roleCode: 'issuer_ops',
    dataScope: 'org',
  },
  {
    id: 'usr-iss-jpm-calc',
    email: 'calc@jpmorgan.com',
    displayName: 'JPM Calc Agent',
    orgId: 'org-jpm',
    side: 'issuer',
    roleCode: 'issuer_calc_agent',
    dataScope: 'org',
  },
  {
    id: 'usr-iss-jpm-admin',
    email: 'admin@jpmorgan.com',
    displayName: 'JPM Admin',
    orgId: 'org-jpm',
    side: 'issuer',
    roleCode: 'issuer_admin',
    dataScope: 'org',
  },
  {
    id: 'usr-iss-gs-quoter',
    email: 'quoter@gs.com',
    displayName: 'GS Quoter',
    orgId: 'org-gs',
    side: 'issuer',
    roleCode: 'issuer_quoter',
    dataScope: 'org',
  },
];

@Injectable()
export class SeedService implements OnModuleInit {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const [orgCount, userCount] = await Promise.all([
      this.prisma.organization.count(),
      this.prisma.user.count(),
    ]);
    if (orgCount === 0) {
      await this.seedAll();
    } else if (userCount === 0) {
      await this.seedRolesAndUsersOnly();
    }
  }

  async resetDatabase() {
    await this.prisma.$transaction([
      this.prisma.auditLog.deleteMany(),
      this.prisma.refreshSession.deleteMany(),
      this.prisma.user.deleteMany(),
      this.prisma.role.deleteMany(),
      this.prisma.lifecycleEvent.deleteMany(),
      this.prisma.lifecyclePosition.deleteMany(),
      this.prisma.tradeOrder.deleteMany(),
      this.prisma.joinOrder.deleteMany(),
      this.prisma.marketplaceListing.deleteMany(),
      this.prisma.dailyQuote.deleteMany(),
      this.prisma.issuerQuote.deleteMany(),
      this.prisma.rfqRequest.deleteMany(),
      this.prisma.endClient.deleteMany(),
      this.prisma.organization.deleteMany(),
      this.prisma.productDef.deleteMany(),
      this.prisma.paramAtom.deleteMany(),
    ]);
    await this.seedAll();
  }

  async resetCatalogOnly() {
    const catalog = createSeed();
    await this.prisma.$transaction(async (tx) => {
      await tx.productDef.deleteMany();
      await tx.paramAtom.deleteMany();
      await this.insertCatalog(tx, catalog);
    });
    return catalog;
  }

  private async insertCatalog(
    tx: Pick<PrismaService, 'paramAtom' | 'productDef'>,
    catalog: ReturnType<typeof createSeed>,
  ) {
    for (let i = 0; i < catalog.params.length; i++) {
      const p = catalog.params[i];
      await tx.paramAtom.create({
        data: {
          id: p.id,
          key: p.key,
          backendKey: p.backendKey,
          title: p.title,
          group: p.group,
          valueType: p.valueType,
          options: p.options as unknown as object,
          suffix: p.suffix,
          pattern: p.pattern,
          defaultValue: p.defaultValue,
          custom: p.custom,
          sortOrder: i,
        },
      });
    }
    for (let i = 0; i < catalog.products.length; i++) {
      const prod = catalog.products[i];
      await tx.productDef.create({
        data: {
          id: prod.id,
          code: prod.code,
          name: prod.name,
          category: prod.category,
          paramIds: prod.paramIds as unknown as object,
          quote: prod.quote as unknown as object,
          custom: prod.custom,
          sortOrder: i,
        },
      });
    }
  }

  private async insertRolesAndUsers(tx: Pick<PrismaService, 'role' | 'user'>) {
    for (const r of SYSTEM_ROLES) {
      await tx.role.upsert({
        where: {code: r.code},
        update: {
          side: r.side,
          name: r.name,
          description: r.description,
          permissions: r.permissions as unknown as object,
          canViewInternalPrice: r.canViewInternalPrice,
          defaultDataScope: r.defaultDataScope,
          isSystem: r.isSystem,
        },
        create: {
          code: r.code,
          side: r.side,
          name: r.name,
          description: r.description,
          permissions: r.permissions as unknown as object,
          canViewInternalPrice: r.canViewInternalPrice,
          defaultDataScope: r.defaultDataScope,
          isSystem: r.isSystem,
        },
      });
    }

    const defaultHash = hashPassword(DEFAULT_SEED_PASSWORD);
    const createdAt = nowLabel();
    for (const u of SEED_USERS) {
      await tx.user.upsert({
        where: {id: u.id},
        update: {},
        create: {
          id: u.id,
          email: u.email,
          passwordHash: defaultHash,
          displayName: u.displayName,
          orgId: u.orgId,
          side: u.side,
          roleCode: u.roleCode,
          dataScope: u.dataScope,
          coveredOrgIds: (u.coveredOrgIds ?? []) as unknown as object,
          status: 'active',
          mustChangePassword: false,
          totpEnabled: false,
          failedLoginAttempts: 0,
          createdAt,
        },
      });
    }
  }

  async seedRolesAndUsersOnly() {
    await this.prisma.$transaction(async (tx) => {
      await this.insertRolesAndUsers(tx);
      // 同步回填历史 EndClient 的 advisorUserId
      const seed = createSaasSeed();
      for (const c of seed.endClients) {
        if (c.advisorUserId) {
          await tx.endClient
            .update({where: {id: c.id}, data: {advisorUserId: c.advisorUserId, advisorName: c.advisorName}})
            .catch(() => undefined);
        }
      }
    });
  }

  async seedAll() {
    const catalog = createSeed();
    const saas = createSaasSeed();

    await this.prisma.$transaction(async (tx) => {
      await this.insertCatalog(tx, catalog);

      for (const org of saas.orgs) {
        await tx.organization.create({
          data: {
            id: org.id,
            name: org.name,
            roleType: org.roleType,
            buyerType: org.buyerType ?? null,
            creditLimitUsd: org.creditLimitUsd ?? null,
            usedCreditUsd: org.usedCreditUsd ?? null,
            allowedProducts: (org.allowedProducts ?? null) as unknown as object,
            allowedIssuers: (org.allowedIssuers ?? null) as unknown as object,
            contactEmail: org.contactEmail,
            status: org.status,
          },
        });
      }

      await this.insertRolesAndUsers(tx);

      for (const c of saas.endClients) {
        await tx.endClient.create({
          data: {
            id: c.id,
            buyerOrgId: c.buyerOrgId,
            name: c.name,
            clientType: c.clientType,
            riskLevel: c.riskLevel,
            isPI: c.isPI,
            custodianOrgId: c.custodianOrgId,
            custodianAccount: c.custodianAccount,
            advisorUserId: c.advisorUserId ?? null,
            advisorName: c.advisorName,
            ibOrgId: c.ibOrgId ?? null,
            ibRebateBps: c.ibRebateBps ?? null,
          },
        });
      }

      for (const rfq of saas.rfqs) {
        await tx.rfqRequest.create({
          data: {
            id: rfq.id,
            code: rfq.code,
            buyerOrgId: rfq.buyerOrgId,
            buyerOrgName: rfq.buyerOrgName,
            advisorName: rfq.advisorName,
            endClientId: rfq.endClientId,
            endClientName: rfq.endClientName,
            discloseEndClient: rfq.discloseEndClient,
            productId: rfq.productId,
            productCode: rfq.productCode,
            productName: rfq.productName,
            solveKey: rfq.solveKey,
            solveTitle: rfq.solveTitle,
            solveSuffix: rfq.solveSuffix,
            notional: rfq.notional,
            currency: rfq.currency,
            terms: rfq.terms as unknown as object,
            status: rfq.status,
            claimedByDesk: rfq.claimedByDesk ?? null,
            releasedQuoteId: rfq.releasedQuoteId ?? null,
            createdAt: rfq.createdAt,
            issuerQuotes: {
              create: rfq.issuerQuotes.map((iq) => ({
                id: iq.id,
                issuerOrgId: iq.issuerOrgId,
                issuerName: iq.issuerName,
                status: iq.status,
                nakedValue: iq.nakedValue ?? null,
                uf: iq.uf ?? null,
                grossMargin: iq.grossMargin ?? null,
                clientPrice: iq.clientPrice ?? null,
                rejectReason: iq.rejectReason ?? null,
                validUntil: iq.validUntil ?? null,
                updatedAt: iq.updatedAt,
              })),
            },
          },
        });
      }

      for (const dq of saas.dailyQuotes) {
        await tx.dailyQuote.create({
          data: {
            id: dq.id,
            productCode: dq.productCode,
            productName: dq.productName,
            underlying: dq.underlying,
            currency: dq.currency,
            tenor: dq.tenor,
            solveKey: dq.solveKey,
            solveTitle: dq.solveTitle,
            terms: dq.terms as unknown as object,
            issuerOrgId: dq.issuerOrgId,
            issuerName: dq.issuerName,
            nakedValue: dq.nakedValue,
            uf: dq.uf,
            clientPrice: dq.clientPrice,
            published: dq.published,
            validDate: dq.validDate,
          },
        });
      }

      for (const lst of saas.listings) {
        await tx.marketplaceListing.create({
          data: {
            id: lst.id,
            code: lst.code,
            sourceType: lst.sourceType,
            sourceId: lst.sourceId,
            initiatorName: lst.initiatorName,
            productCode: lst.productCode,
            productName: lst.productName,
            underlying: lst.underlying,
            currency: lst.currency,
            issuerOrgId: lst.issuerOrgId,
            issuerName: lst.issuerName,
            clientNotePrice: lst.clientNotePrice,
            denomination: lst.denomination,
            minSize: lst.minSize,
            maxSize: lst.maxSize,
            deadline: lst.deadline,
            terms: lst.terms as unknown as object,
            status: lst.status,
            delistReason: lst.delistReason ?? null,
            delistNote: lst.delistNote ?? null,
            createdAt: lst.createdAt,
            joins: {
              create: lst.joins.map((j) => ({
                id: j.id,
                buyerOrgId: j.buyerOrgId,
                buyerOrgName: j.buyerOrgName,
                endClientId: j.endClientId ?? null,
                endClientName: j.endClientName ?? null,
                amount: j.amount,
                units: j.units,
                lockedNotePrice: j.lockedNotePrice,
                status: j.status,
                rejectReasonType: j.rejectReasonType ?? null,
                rejectNote: j.rejectNote ?? null,
                orderId: j.orderId ?? null,
                createdAt: j.createdAt,
              })),
            },
          },
        });
      }

      for (const ord of saas.orders) {
        await tx.tradeOrder.create({
          data: {
            id: ord.id,
            code: ord.code,
            source: ord.source,
            rfqId: ord.rfqId ?? null,
            listingId: ord.listingId ?? null,
            buyerOrgId: ord.buyerOrgId,
            buyerOrgName: ord.buyerOrgName,
            endClientId: ord.endClientId,
            endClientName: ord.endClientName,
            custodianOrgId: ord.custodianOrgId,
            custodianName: ord.custodianName,
            issuerOrgId: ord.issuerOrgId,
            issuerName: ord.issuerName,
            productCode: ord.productCode,
            productName: ord.productName,
            currency: ord.currency,
            notional: ord.notional,
            solveKey: ord.solveKey,
            clientPrice: ord.clientPrice,
            previousClientPrice: ord.previousClientPrice ?? null,
            nakedPrice: ord.nakedPrice,
            uf: ord.uf,
            grossMargin: ord.grossMargin,
            ibOrgId: ord.ibOrgId ?? null,
            ibRebateBps: ord.ibRebateBps,
            terms: ord.terms as unknown as object,
            isin: ord.isin ?? null,
            valoren: ord.valoren ?? null,
            approvalRequired: ord.approvalRequired,
            riskBlockedReason: ord.riskBlockedReason ?? null,
            status: ord.status,
            createdAt: ord.createdAt,
          },
        });
      }

      for (const pos of saas.positions) {
        await tx.lifecyclePosition.create({
          data: {
            id: pos.id,
            code: pos.code,
            orderId: pos.orderId,
            isin: pos.isin,
            valoren: pos.valoren ?? null,
            productCode: pos.productCode,
            productName: pos.productName,
            underlying: pos.underlying,
            currency: pos.currency,
            notional: pos.notional,
            initialPrice: pos.initialPrice,
            strikePct: pos.strikePct,
            koPct: pos.koPct ?? null,
            koStepdownPct: pos.koStepdownPct ?? null,
            kiType: pos.kiType,
            kiPct: pos.kiPct ?? null,
            couponBarrierPct: pos.couponBarrierPct ?? null,
            couponType: pos.couponType ?? null,
            couponRatePa: pos.couponRatePa ?? null,
            leveragePct: pos.leveragePct ?? null,
            guaranteedPeriods: pos.guaranteedPeriods,
            totalPeriods: pos.totalPeriods,
            currentPeriod: pos.currentPeriod,
            kiTriggered: pos.kiTriggered,
            missedPeriods: pos.missedPeriods,
            accruedCouponAmount: pos.accruedCouponAmount,
            paidCouponAmount: pos.paidCouponAmount,
            accumulatedShares: pos.accumulatedShares,
            status: pos.status,
            buyerOrgId: pos.buyerOrgId,
            buyerOrgName: pos.buyerOrgName,
            endClientId: pos.endClientId,
            endClientName: pos.endClientName,
            custodianName: pos.custodianName,
            calcAgentOrgId: pos.calcAgentOrgId,
            calcAgentName: pos.calcAgentName,
            nextObservationDate: pos.nextObservationDate,
            terms: pos.terms as unknown as object,
            events: {
              create: pos.events.map((ev) => ({
                id: ev.id,
                date: ev.date,
                type: ev.type,
                observedPrice: ev.observedPrice,
                summary: ev.summary,
                cashAmount: ev.cashAmount,
                sharesCount: ev.sharesCount ?? null,
                verifiedByCalcAgent: ev.verifiedByCalcAgent,
              })),
            },
          },
        });
      }
    });
  }
}
