import {Inject, Injectable, Logger, OnModuleInit} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {createSaasSeed, createSeed, SYSTEM_ROLES, type DataScope, type RoleCode, type Side} from '@ec-desk/shared';
import {assertDemoFeaturesEnabled, isDemoFeaturesEnabled} from '../../common/runtime-config';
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
  linkedEndClientId?: string;
}

const LEGACY_REMOVED_SEED_USER_IDS = [
  'usr-desk-sales',
  'usr-desk-ops',
  'usr-desk-finance',
  'usr-desk-product',
  'usr-buyer-cio',
  'usr-buyer-comp',
  'usr-iss-jpm-ops',
  'usr-iss-jpm-calc',
  'usr-iss-jpm-admin',
];

export const SEED_USERS: SeedUserSpec[] = [
  // ======================== 分销台（2 个角色） ========================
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

  // ======================== 买方机构（2 个角色：机构管理员 + 机构投顾） ========================
  {
    id: 'usr-buyer-admin',
    email: 'admin@helvetia-eam.ch',
    displayName: 'Claire Admin (机构管理员)',
    orgId: 'org-eam-1',
    side: 'buyer',
    roleCode: 'buyer_admin',
    dataScope: 'org',
  },
  {
    id: 'usr-buyer-pb-admin',
    email: 'admin@cathaypb.hk',
    displayName: 'Kevin Admin (机构管理员)',
    orgId: 'org-pb-2',
    side: 'buyer',
    roleCode: 'buyer_admin',
    dataScope: 'org',
  },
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
    roleCode: 'buyer_advisor',
    dataScope: 'org',
  },
  {
    id: 'usr-buyer-end-client',
    email: 'zhang@familytrust.hk',
    displayName: 'Zhang Family Trust (自主下单)',
    orgId: 'org-eam-1',
    side: 'buyer',
    roleCode: 'buyer_end_client',
    dataScope: 'self',
    linkedEndClientId: 'ec-1',
  },

  // ======================== 发行商（1 个角色：发行商） ========================
  {
    id: 'usr-iss-jpm-quoter',
    email: 'quoter@jpmorgan.com',
    displayName: 'JPM 发行商',
    orgId: 'org-jpm',
    side: 'issuer',
    roleCode: 'issuer_quoter',
    dataScope: 'org',
  },
  {
    id: 'usr-iss-gs-quoter',
    email: 'quoter@gs.com',
    displayName: 'GS 发行商',
    orgId: 'org-gs',
    side: 'issuer',
    roleCode: 'issuer_quoter',
    dataScope: 'org',
  },
];

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const [orgCount, userCount] = await Promise.all([
      this.prisma.organization.count(),
      this.prisma.user.count(),
    ]);

    // 生产且未开演示开关：禁止自动灌演示数据；空库需走受控开通流程
    if (!isDemoFeaturesEnabled()) {
      if (orgCount === 0) {
        this.logger.error(
          'Production/demo-off: database is empty — refused auto-seed. Provision orgs/users via controlled ops.',
        );
        return;
      }
      if (userCount === 0) {
        this.logger.error(
          'Production/demo-off: organizations exist but no users — refused auto-seed of demo accounts.',
        );
        return;
      }
      await this.syncMinimalRoles();
      return;
    }

    if (orgCount === 0) {
      await this.seedAll();
    } else if (userCount === 0) {
      await this.seedRolesAndUsersOnly();
    } else {
      await this.syncMinimalRoles();
    }
  }

  /** 将已有数据库中的系统角色平滑收敛，且保留管理员在页面自定义过的权限配置 */
  async syncMinimalRoles() {
    const activeCodes = SYSTEM_ROLES.map((r) => r.code);
    const NEW_ORDER_PERMS = new Set([
      'order:amend',
      'order:last_look',
      'order:confirm_ts',
      'order:custodian',
      'order:split',
      'order:settle',
      'order:unwind',
    ]);
    await this.prisma.$transaction(async (tx) => {
      for (const r of SYSTEM_ROLES) {
        const existingRole = await tx.role.findUnique({where: {code: r.code}});
        if (!existingRole) {
          await tx.role.create({
            data: {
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
        } else {
          // 仅把新增的细粒度订单权限增量并入已有内置角色，保留管理员自定义的权限调整
          const currentPerms = Array.isArray(existingRole.permissions)
            ? (existingRole.permissions as string[])
            : [];
          const missingNew = r.permissions.filter((p) => NEW_ORDER_PERMS.has(p) && !currentPerms.includes(p));
          if (missingNew.length > 0) {
            await tx.role.update({
              where: {code: r.code},
              data: {permissions: [...currentPerms, ...missingNew] as unknown as object},
            });
          }
        }
      }

      // 清理已下线的旧预置测试账号
      await tx.user.deleteMany({where: {id: {in: LEGACY_REMOVED_SEED_USER_IDS}}});

      // 仅迁移挂在「已废弃旧系统角色」上的用户（保留自定义岗位 isSystem=false）
      const deprecatedSystemRoles = await tx.role.findMany({
        where: {isSystem: true, code: {notIn: activeCodes}},
        select: {code: true},
      });
      const deprecatedCodes = deprecatedSystemRoles.map((r) => r.code);
      if (deprecatedCodes.length > 0) {
        await tx.user.updateMany({
          where: {side: 'buyer', roleCode: {in: deprecatedCodes}},
          data: {roleCode: 'buyer_advisor'},
        });
        await tx.user.updateMany({
          where: {side: 'issuer', roleCode: {in: deprecatedCodes}},
          data: {roleCode: 'issuer_quoter'},
        });
        await tx.user.updateMany({
          where: {side: 'desk', roleCode: {in: deprecatedCodes}},
          data: {roleCode: 'desk_trader'},
        });
      }

      // 补齐新增的预置机构管理员与终端客户自助账号（兼容已有数据库平滑升级，不改动用户自定义记录）
      const defaultHash = hashPassword(DEFAULT_SEED_PASSWORD);
      const createdAt = nowLabel();
      for (const u of SEED_USERS.filter((item) => item.roleCode === 'buyer_admin' || item.roleCode === 'buyer_end_client')) {
        await tx.user.upsert({
          where: {id: u.id},
          update:
            u.roleCode === 'buyer_admin'
              ? {roleCode: 'buyer_admin', dataScope: 'org'}
              : {roleCode: 'buyer_end_client', dataScope: 'self', linkedEndClientId: u.linkedEndClientId ?? null},
          create: {
            id: u.id,
            email: u.email,
            passwordHash: defaultHash,
            displayName: u.displayName,
            orgId: u.orgId,
            side: u.side,
            roleCode: u.roleCode,
            dataScope: u.dataScope,
            coveredOrgIds: [] as unknown as object,
            linkedEndClientId: u.linkedEndClientId ?? null,
            status: 'active',
            mustChangePassword: false,
            totpEnabled: false,
            failedLoginAttempts: 0,
            createdAt,
          },
        });
      }

      // 若旧库尚无合约记录，自动补种默认机构合约
      const contractCount = await tx.orgContract.count();
      if (contractCount === 0) {
        const saas = createSaasSeed();
        for (const c of saas.contracts) {
          await tx.orgContract.create({
            data: {
              id: c.id,
              code: c.code,
              orgId: c.orgId,
              orgName: c.orgName,
              name: c.name,
              mode: c.mode,
              issuerOrgId: c.issuerOrgId,
              issuerOrgIds: c.issuerOrgIds as unknown as object,
              productCodes: c.productCodes as unknown as object,
              custodianOrgIds: c.custodianOrgIds as unknown as object,
              defaultUfBps: c.defaultUfBps,
              allowQuote: c.allowQuote,
              allowOrder: c.allowOrder,
              channelAccount: c.channelAccount ?? null,
              lastLookEnabled: c.lastLookEnabled,
              effectiveDate: c.effectiveDate,
              status: c.status,
              updatedBy: c.updatedBy ?? null,
              updatedAt: c.updatedAt,
            },
          });
        }
      }

      // 移除不在当前系统角色清单中的旧系统角色
      await tx.role.deleteMany({
        where: {isSystem: true, code: {notIn: activeCodes}},
      });
    });
  }

  async resetDatabase() {
    assertDemoFeaturesEnabled('重置演示库');
    await this.prisma.$transaction([
      this.prisma.auditLog.deleteMany(),
      this.prisma.refreshSession.deleteMany(),
      this.prisma.workspaceRevision.deleteMany(),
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
      this.prisma.orgContract.deleteMany(),
      this.prisma.organization.deleteMany(),
      this.prisma.productDef.deleteMany(),
      this.prisma.paramAtom.deleteMany(),
    ]);
    await this.seedAll();
  }

  async resetCatalogOnly() {
    assertDemoFeaturesEnabled('重置产品参数目录');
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
          linkedEndClientId: u.linkedEndClientId ?? null,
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
            shortCode: org.shortCode ?? null,
            roleType: org.roleType,
            buyerType: org.buyerType ?? null,
            dailyRfqLimit: org.dailyRfqLimit ?? null,
            orderApprovalEnabled: org.roleType === 'buyer' ? org.orderApprovalEnabled !== false : true,
            approvalThresholdUsd: org.approvalThresholdUsd ?? null,
            buyerBusinessModules:
              org.roleType === 'buyer' && org.buyerBusinessModules
                ? (org.buyerBusinessModules as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
            creditLimitUsd: org.creditLimitUsd ?? null,
            usedCreditUsd: org.usedCreditUsd ?? null,
            creditRating: org.creditRating ?? null,
            quoteChannel: org.quoteChannel ?? null,
            supportedProducts: (org.supportedProducts ?? null) as unknown as object,
            swiftBic: org.swiftBic ?? null,
            clearingSystem: org.clearingSystem ?? null,
            settlementEmail: org.settlementEmail ?? null,
            jurisdiction: org.jurisdiction ?? null,
            supportedCurrencies: (org.supportedCurrencies ?? null) as unknown as object,
            allowedProducts: (org.allowedProducts ?? null) as unknown as object,
            allowedIssuers: (org.allowedIssuers ?? null) as unknown as object,
            contactEmail: org.contactEmail,
            status: org.status,
          },
        });
      }

      for (const c of saas.contracts) {
        await tx.orgContract.create({
          data: {
            id: c.id,
            code: c.code,
            orgId: c.orgId,
            orgName: c.orgName,
            name: c.name,
            mode: c.mode,
            issuerOrgId: c.issuerOrgId,
            issuerOrgIds: c.issuerOrgIds as unknown as object,
            productCodes: c.productCodes as unknown as object,
            custodianOrgIds: c.custodianOrgIds as unknown as object,
            defaultUfBps: c.defaultUfBps,
            allowQuote: c.allowQuote,
            allowOrder: c.allowOrder,
            channelAccount: c.channelAccount ?? null,
            lastLookEnabled: c.lastLookEnabled,
            effectiveDate: c.effectiveDate,
            status: c.status,
            updatedBy: c.updatedBy ?? null,
            updatedAt: c.updatedAt,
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
            contractIds: (rfq.contractIds ?? (rfq.contractId ? [rfq.contractId] : null)) as unknown as object,
            contractId: rfq.contractId ?? null,
            contractName: rfq.contractName ?? null,
            contractMode: rfq.contractMode ?? null,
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
                contractId: iq.contractId ?? null,
                contractName: iq.contractName ?? null,
                contractMode: iq.contractMode ?? null,
                contractUfBps: iq.contractUfBps ?? null,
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
