import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {Prisma} from '@prisma/client';
import {
  type BatchOrgContractInput,
  type BuyerBusinessModules,
  type BuyerOrgType,
  type ClearingSystem,
  detectDisablingBuyerApprovalCapability,
  type EndClient,
  formatBuyerApprovalDisableBlockMessage,
  type IssuerQuoteChannel,
  normalizeBuyerBusinessModules,
  type OrgContract,
  type OrgContractInput,
  type Organization,
  orgShortLabel,
  type OrgRoleType,
  type Permission,
  type RoleCode,
  type Side,
  type UserRecord,
  validateOrgContractInput,
} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {mapClient, mapContract, mapOrg, nowLabel} from '../../common/mappers';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';
import {generateTempPassword, hashPassword} from '../auth/crypto.util';

export interface CreateOrgInput {
  name: string;
  shortCode?: string;
  roleType: OrgRoleType;
  buyerType?: BuyerOrgType;
  /** 买方：每日询价次数上限（0 表示不限） */
  dailyRfqLimit?: number;
  /** 买方：是否开通交易订单内部审批（默认 true；关闭后下单直通 Last Look） */
  orderApprovalEnabled?: boolean;
  /** 买方：单笔内部审批限额（USD，默认 1,000,000；0 表示不按金额触发）。仅开启审批时生效 */
  approvalThresholdUsd?: number;
  /** 买方：业务模块与子功能开通（缺省全开） */
  buyerBusinessModules?: BuyerBusinessModules;
  /** 发行商：单一出票银行未到期敞口上限（USD） */
  creditLimitUsd?: number;
  /** 发行商：主体信用评级 */
  creditRating?: string;
  /** 发行商：报价接入方式（FIX_API / EMAIL / MANUAL） */
  quoteChannel?: IssuerQuoteChannel;
  /** 发行商：支持报价与出票的产品代码清单 */
  supportedProducts?: string[];
  /** 托管行：SWIFT / BIC 代码 */
  swiftBic?: string;
  /** 托管行：清算结算通道 */
  clearingSystem?: ClearingSystem;
  /** 托管行：成交确认与 ISIN 结算抄送邮箱 */
  settlementEmail?: string;
  /** 托管行：托管司法辖区 */
  jurisdiction?: string;
  /** 托管行：支持交收的币种 */
  supportedCurrencies?: string[];
  allowedProducts?: string[];
  allowedIssuers?: string[];
  contactEmail: string;
  /** 可选：创建买方机构时一键开通首任机构管理员（buyer_admin），或创建发行商时一键开通首任报价员（issuer_quoter） */
  initialAdmin?: {
    displayName: string;
    email: string;
  };
}

export interface UpdateOrgInput {
  name?: string;
  shortCode?: string;
  buyerType?: BuyerOrgType;
  dailyRfqLimit?: number;
  orderApprovalEnabled?: boolean;
  approvalThresholdUsd?: number;
  buyerBusinessModules?: BuyerBusinessModules;
  creditLimitUsd?: number;
  creditRating?: string;
  quoteChannel?: IssuerQuoteChannel;
  supportedProducts?: string[];
  swiftBic?: string;
  clearingSystem?: ClearingSystem;
  settlementEmail?: string;
  jurisdiction?: string;
  supportedCurrencies?: string[];
  allowedProducts?: string[];
  allowedIssuers?: string[];
  contactEmail?: string;
  status?: 'active' | 'suspended';
}

@Injectable()
export class OrgService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // ======================== 1. 平台端机构管理 ========================

  async createOrganization(
    session: AuthenticatedSession,
    input: CreateOrgInput,
  ): Promise<{org: Organization; adminUser?: UserRecord; tempPassword?: string}> {
    requireSide(session, 'desk');
    const name = (input.name || '').trim();
    const contactEmail = (input.contactEmail || '').trim().toLowerCase();
    if (!name) throw new BadRequestException('请填写机构名称');
    if (!contactEmail || !contactEmail.includes('@')) {
      throw new BadRequestException('请提供有效的机构联系邮箱');
    }
    if (!['buyer', 'issuer', 'custodian', 'ib'].includes(input.roleType)) {
      throw new BadRequestException('不支持的机构角色类型');
    }

    let adminEmail = '';
    let adminName = '';
    if (input.initialAdmin && (input.initialAdmin.email?.trim() || input.initialAdmin.displayName?.trim())) {
      if (input.roleType !== 'buyer' && input.roleType !== 'issuer') {
        throw new BadRequestException('仅买方机构与发行商支持同步开通初始账号');
      }
      adminEmail = (input.initialAdmin.email || '').trim().toLowerCase();
      adminName = (input.initialAdmin.displayName || '').trim();
      if (!adminEmail || !adminEmail.includes('@') || !adminName) {
        throw new BadRequestException('初始账号姓名与邮箱均不能为空');
      }
      const existingUser = await this.prisma.user.findUnique({where: {email: adminEmail}});
      if (existingUser) {
        throw new BadRequestException(`账号邮箱 ${adminEmail} 已存在`);
      }
    }

    const prefixMap: Record<OrgRoleType, string> = {
      buyer: 'org-buyer',
      desk: 'org-desk',
      issuer: 'org-iss',
      custodian: 'cus',
      ib: 'ib',
    };
    const orgId = `${prefixMap[input.roleType]}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    const shortCode = (input.shortCode || '').trim() || null;

    // 买方机构默认白名单兜底：若未传 allowedProducts/allowedIssuers，默认授予全部现有产品与活跃发行商
    let allowedProducts: string[] | null = null;
    let allowedIssuers: string[] | null = null;
    let supportedProducts: string[] | null = null;
    let supportedCurrencies: string[] | null = null;
    if (input.roleType === 'buyer') {
      if (Array.isArray(input.allowedProducts) && input.allowedProducts.length) {
        allowedProducts = Array.from(new Set(input.allowedProducts));
      } else {
        const prods = await this.prisma.productDef.findMany({select: {code: true}});
        allowedProducts = prods.map((p) => p.code);
      }
      if (Array.isArray(input.allowedIssuers) && input.allowedIssuers.length) {
        allowedIssuers = Array.from(new Set(input.allowedIssuers));
      } else {
        const issuers = await this.prisma.organization.findMany({
          where: {roleType: 'issuer', status: 'active'},
          select: {id: true},
        });
        allowedIssuers = issuers.map((i) => i.id);
      }
    } else if (input.roleType === 'issuer') {
      if (Array.isArray(input.supportedProducts) && input.supportedProducts.length) {
        supportedProducts = Array.from(new Set(input.supportedProducts));
      } else {
        const prods = await this.prisma.productDef.findMany({select: {code: true}});
        supportedProducts = prods.map((p) => p.code);
      }
    } else if (input.roleType === 'custodian') {
      if (Array.isArray(input.supportedCurrencies) && input.supportedCurrencies.length) {
        supportedCurrencies = Array.from(new Set(input.supportedCurrencies.map((c) => c.trim().toUpperCase()).filter(Boolean)));
      } else {
        supportedCurrencies = ['USD', 'HKD', 'EUR', 'SGD'];
      }
    }

    const validQuoteChannels: IssuerQuoteChannel[] = ['FIX_API', 'EMAIL', 'MANUAL'];
    const resolvedQuoteChannel: IssuerQuoteChannel | null =
      input.roleType === 'issuer'
        ? validQuoteChannels.includes(input.quoteChannel as IssuerQuoteChannel)
          ? (input.quoteChannel as IssuerQuoteChannel)
          : 'FIX_API'
        : null;

    const validClearingSystems: ClearingSystem[] = ['Euroclear', 'Clearstream', 'DTC', 'CMU', 'Multi'];
    const resolvedClearingSystem: ClearingSystem | null =
      input.roleType === 'custodian'
        ? validClearingSystems.includes(input.clearingSystem as ClearingSystem)
          ? (input.clearingSystem as ClearingSystem)
          : 'Euroclear'
        : null;

    const resolvedSettlementEmail =
      input.roleType === 'custodian'
        ? (input.settlementEmail || '').trim().toLowerCase() || contactEmail
        : null;

    let tempPassword: string | undefined;
    let adminUser: UserRecord | undefined;

    const createdOrg = await this.prisma.$transaction(async (tx) => {
      const orgRow = await tx.organization.create({
        data: {
          id: orgId,
          name,
          shortCode,
          roleType: input.roleType,
          buyerType: input.roleType === 'buyer' ? input.buyerType || 'EAM' : null,
          dailyRfqLimit:
            input.roleType === 'buyer'
              ? Math.max(0, Math.floor(Number(input.dailyRfqLimit ?? 50)))
              : null,
          orderApprovalEnabled: input.roleType === 'buyer' ? input.orderApprovalEnabled !== false : true,
          approvalThresholdUsd:
            input.roleType === 'buyer'
              ? Math.max(0, Number(input.approvalThresholdUsd ?? 1_000_000))
              : null,
          buyerBusinessModules:
            input.roleType === 'buyer'
              ? (normalizeBuyerBusinessModules(input.buyerBusinessModules) as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
          creditLimitUsd:
            input.roleType === 'issuer'
              ? Math.max(0, Number(input.creditLimitUsd ?? 50_000_000))
              : null,
          usedCreditUsd: input.roleType === 'issuer' ? 0 : null,
          creditRating: input.roleType === 'issuer' ? (input.creditRating || '').trim() || null : null,
          quoteChannel: resolvedQuoteChannel,
          supportedProducts: supportedProducts as unknown as object,
          swiftBic: input.roleType === 'custodian' ? (input.swiftBic || '').trim().toUpperCase() || null : null,
          clearingSystem: resolvedClearingSystem,
          settlementEmail: resolvedSettlementEmail,
          jurisdiction: input.roleType === 'custodian' ? (input.jurisdiction || '').trim() || null : null,
          supportedCurrencies: supportedCurrencies as unknown as object,
          allowedProducts: allowedProducts as unknown as object,
          allowedIssuers: allowedIssuers as unknown as object,
          contactEmail,
          status: 'active',
        },
      });

      if (adminEmail && adminName) {
        const targetRoleCode: RoleCode = input.roleType === 'issuer' ? 'issuer_quoter' : 'buyer_admin';
        const targetSide: Side = input.roleType === 'issuer' ? 'issuer' : 'buyer';
        const initialRole = await tx.role.findUnique({where: {code: targetRoleCode}});
        if (!initialRole) throw new BadRequestException(`系统未配置 ${targetRoleCode} 岗位`);
        tempPassword = generateTempPassword();
        const userRow = await tx.user.create({
          data: {
            id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            email: adminEmail,
            passwordHash: hashPassword(tempPassword),
            displayName: adminName,
            orgId: orgRow.id,
            side: targetSide,
            roleCode: initialRole.code,
            dataScope: initialRole.defaultDataScope,
            coveredOrgIds: [] as unknown as object,
            status: 'active',
            mustChangePassword: true,
            totpEnabled: false,
            failedLoginAttempts: 0,
            createdAt: nowLabel(),
          },
          include: {role: true},
        });

        adminUser = {
          id: userRow.id,
          email: userRow.email,
          displayName: userRow.displayName,
          orgId: userRow.orgId,
          orgName: orgRow.name,
          side: userRow.side as Side,
          roleCode: userRow.roleCode as RoleCode,
          roleName: userRow.role.name,
          permissions: (userRow.role.permissions as Permission[]) || [],
          canViewInternalPrice: userRow.role.canViewInternalPrice,
          dataScope: userRow.dataScope as UserRecord['dataScope'],
          coveredOrgIds: [],
          mustChangePassword: userRow.mustChangePassword,
          totpEnabled: userRow.totpEnabled,
          status: userRow.status as UserRecord['status'],
          createdAt: userRow.createdAt,
        };
      }

      return orgRow;
    });

    await this.audit.log(
      session,
      'ORG_CREATE',
      'org',
      createdOrg.id,
      `创建机构 ${createdOrg.name} (${createdOrg.roleType})${adminUser ? ` 并初始化账号 ${adminUser.email} (${adminUser.roleCode})` : ''}`,
    );

    return {
      org: mapOrg(createdOrg),
      adminUser,
      tempPassword,
    };
  }

  async updateOrganization(session: AuthenticatedSession, orgId: string, input: UpdateOrgInput) {
    requireSide(session, 'desk');
    const existing = await this.prisma.organization.findUnique({where: {id: orgId}});
    if (!existing) throw new NotFoundException('机构不存在');

    const nextName = input.name?.trim() || existing.name;
    const nextEmail = input.contactEmail?.trim().toLowerCase() || existing.contactEmail;
    if (!nextEmail.includes('@')) throw new BadRequestException('联系邮箱格式不正确');

    const nextShortCode =
      input.shortCode !== undefined
        ? input.shortCode.trim() || null
        : existing.shortCode;

    if (existing.roleType === 'buyer') {
      await this.assertCanDisableBuyerApproval(orgId, existing, input);
    }

    const updated = await this.prisma.organization.update({
      where: {id: orgId},
      data: {
        name: nextName,
        shortCode: nextShortCode,
        buyerType: existing.roleType === 'buyer' ? input.buyerType ?? existing.buyerType : existing.buyerType,
        dailyRfqLimit:
          existing.roleType === 'buyer'
            ? input.dailyRfqLimit !== undefined
              ? Math.max(0, Math.floor(Number(input.dailyRfqLimit)))
              : existing.dailyRfqLimit
            : null,
        orderApprovalEnabled:
          existing.roleType === 'buyer'
            ? input.orderApprovalEnabled !== undefined
              ? Boolean(input.orderApprovalEnabled)
              : (existing.orderApprovalEnabled ?? true)
            : true,
        approvalThresholdUsd:
          existing.roleType === 'buyer'
            ? input.approvalThresholdUsd !== undefined
              ? Math.max(0, Number(input.approvalThresholdUsd))
              : existing.approvalThresholdUsd
            : null,
        buyerBusinessModules:
          existing.roleType === 'buyer'
            ? input.buyerBusinessModules !== undefined
              ? (normalizeBuyerBusinessModules(input.buyerBusinessModules) as unknown as Prisma.InputJsonValue)
              : undefined
            : Prisma.DbNull,
        creditLimitUsd:
          existing.roleType === 'issuer'
            ? input.creditLimitUsd !== undefined
              ? Math.max(0, Number(input.creditLimitUsd))
              : existing.creditLimitUsd
            : null,
        usedCreditUsd: existing.roleType === 'issuer' ? existing.usedCreditUsd : null,
        creditRating:
          existing.roleType === 'issuer'
            ? input.creditRating !== undefined
              ? input.creditRating.trim() || null
              : existing.creditRating
            : null,
        quoteChannel:
          existing.roleType === 'issuer'
            ? input.quoteChannel ?? existing.quoteChannel ?? 'FIX_API'
            : null,
        supportedProducts:
          existing.roleType === 'issuer'
            ? ((input.supportedProducts !== undefined
                ? Array.from(new Set(input.supportedProducts))
                : existing.supportedProducts) as unknown as object)
            : (existing.supportedProducts as unknown as object),
        swiftBic:
          existing.roleType === 'custodian'
            ? input.swiftBic !== undefined
              ? input.swiftBic.trim().toUpperCase() || null
              : existing.swiftBic
            : null,
        clearingSystem:
          existing.roleType === 'custodian'
            ? input.clearingSystem ?? existing.clearingSystem ?? 'Euroclear'
            : null,
        settlementEmail:
          existing.roleType === 'custodian'
            ? input.settlementEmail !== undefined
              ? input.settlementEmail.trim().toLowerCase() || null
              : existing.settlementEmail
            : null,
        jurisdiction:
          existing.roleType === 'custodian'
            ? input.jurisdiction !== undefined
              ? input.jurisdiction.trim() || null
              : existing.jurisdiction
            : null,
        supportedCurrencies:
          existing.roleType === 'custodian'
            ? ((input.supportedCurrencies !== undefined
                ? Array.from(new Set(input.supportedCurrencies.map((c) => c.trim().toUpperCase()).filter(Boolean)))
                : existing.supportedCurrencies) as unknown as object)
            : (existing.supportedCurrencies as unknown as object),
        allowedProducts:
          input.allowedProducts !== undefined
            ? (Array.from(new Set(input.allowedProducts)) as unknown as object)
            : (existing.allowedProducts as unknown as object),
        allowedIssuers:
          input.allowedIssuers !== undefined
            ? (Array.from(new Set(input.allowedIssuers)) as unknown as object)
            : (existing.allowedIssuers as unknown as object),
        contactEmail: nextEmail,
        status: input.status ?? existing.status,
      },
    });
    await this.audit.log(session, 'ORG_UPDATE', 'org', orgId, `更新机构 ${updated.name} (status=${updated.status})`);
    return mapOrg(updated);
  }

  /**
   * 有待内部审批订单时，禁止关闭审批开关 / 交易订单模块 / 内部审批子功能，
   * 避免在途单无法扭转（须先批完或否决）。
   */
  private async assertCanDisableBuyerApproval(
    orgId: string,
    existing: {orderApprovalEnabled: boolean | null; buyerBusinessModules: unknown},
    input: UpdateOrgInput,
  ) {
    const detection = detectDisablingBuyerApprovalCapability({
      existingOrderApprovalEnabled: existing.orderApprovalEnabled,
      nextOrderApprovalEnabled: input.orderApprovalEnabled,
      existingModules: existing.buyerBusinessModules,
      nextModules: input.buyerBusinessModules,
    });
    if (!detection.disabling) return;

    const pendingCount = await this.prisma.tradeOrder.count({
      where: {buyerOrgId: orgId, status: 'pending_approval'},
    });
    if (pendingCount <= 0) return;

    throw new BadRequestException(
      formatBuyerApprovalDisableBlockMessage(pendingCount, detection.reasons),
    );
  }

  async toggleOrgProduct(session: AuthenticatedSession, orgId: string, productCode: string) {
    requireSide(session, 'desk');
    const org = await this.prisma.organization.findUnique({where: {id: orgId}});
    if (!org) throw new NotFoundException('机构不存在');
    if (org.roleType === 'issuer') {
      const current = Array.isArray(org.supportedProducts) ? (org.supportedProducts as string[]) : [];
      const next = current.includes(productCode)
        ? current.filter((c) => c !== productCode)
        : [...current, productCode];
      const updated = await this.prisma.organization.update({
        where: {id: orgId},
        data: {supportedProducts: next as unknown as object},
      });
      await this.audit.log(
        session,
        'ISSUER_TOGGLE_PRODUCT',
        'org',
        orgId,
        `${productCode} -> ${next.includes(productCode)}`,
      );
      return mapOrg(updated);
    }
    const current = Array.isArray(org.allowedProducts) ? (org.allowedProducts as string[]) : [];
    const next = current.includes(productCode)
      ? current.filter((c) => c !== productCode)
      : [...current, productCode];
    const updated = await this.prisma.organization.update({
      where: {id: orgId},
      data: {allowedProducts: next as unknown as object},
    });
    await this.audit.log(session, 'ORG_TOGGLE_PRODUCT', 'org', orgId, `${productCode} -> ${next.includes(productCode)}`);
    return mapOrg(updated);
  }

  async toggleOrgIssuer(session: AuthenticatedSession, orgId: string, issuerOrgId: string) {
    requireSide(session, 'desk');
    const org = await this.prisma.organization.findUnique({where: {id: orgId}});
    if (!org) throw new NotFoundException('机构不存在');
    const current = Array.isArray(org.allowedIssuers) ? (org.allowedIssuers as string[]) : [];
    const next = current.includes(issuerOrgId)
      ? current.filter((c) => c !== issuerOrgId)
      : [...current, issuerOrgId];
    const updated = await this.prisma.organization.update({
      where: {id: orgId},
      data: {allowedIssuers: next as unknown as object},
    });
    await this.audit.log(session, 'ORG_TOGGLE_ISSUER', 'org', orgId, `${issuerOrgId} -> ${next.includes(issuerOrgId)}`);
    return mapOrg(updated);
  }

  // ======================== 2. 机构合约配置（机构管理员 & 平台端） ========================

  async listContracts(session: AuthenticatedSession, orgIdFilter?: string): Promise<OrgContract[]> {
    const actor = session.user;
    let where: {orgId?: string} = {};
    if (actor.side === 'buyer') {
      where = {orgId: actor.orgId};
    } else if (actor.side === 'desk') {
      if (orgIdFilter) where = {orgId: orgIdFilter};
    } else {
      return [];
    }
    const rows = await this.prisma.orgContract.findMany({
      where,
      orderBy: {seq: 'desc'},
    });
    return rows.map((r) => mapContract(r));
  }

  async createContract(session: AuthenticatedSession, input: OrgContractInput): Promise<OrgContract> {
    requireSide(session, 'buyer', 'desk');
    const actor = session.user;
    const targetOrgId = actor.side === 'buyer' ? actor.orgId : input.orgId;
    if (!targetOrgId) {
      throw new BadRequestException('请指定要配置合约的买方机构');
    }
    if (actor.side === 'buyer' && input.orgId && input.orgId !== actor.orgId) {
      throw new ForbiddenException('机构管理员仅可为当前所属机构配置合约');
    }
    if (actor.side === 'buyer' && input.mode !== 'own') {
      throw new ForbiddenException('平台分销通道由平台分销台开通；机构管理员请配置「机构自有直签通道」');
    }

    const [orgRow, issuers, products, count] = await Promise.all([
      this.prisma.organization.findUnique({where: {id: targetOrgId}}),
      this.prisma.organization.findMany({
        where: {roleType: 'issuer', status: 'active'},
        select: {id: true, name: true, shortCode: true},
      }),
      this.prisma.productDef.findMany({select: {code: true}}),
      this.prisma.orgContract.count(),
    ]);
    if (!orgRow) throw new NotFoundException('目标机构不存在');

    const candidateIssuerId = input.issuerOrgId || input.issuerOrgIds?.[0];
    const targetIssuer = issuers.find((i) => i.id === candidateIssuerId);

    let validated;
    try {
      validated = validateOrgContractInput(
        input,
        mapOrg(orgRow),
        issuers.map((i) => i.id),
        products.map((p) => p.code),
        targetIssuer ? orgShortLabel(targetIssuer) : undefined,
      );
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : '合约参数校验失败');
    }

    // 同一买方机构 × 同一发行商 × 同一模式唯一约束
    const duplicate = await this.prisma.orgContract.findFirst({
      where: {
        orgId: orgRow.id,
        issuerOrgId: validated.issuerOrgId,
        mode: validated.mode,
      },
    });
    if (duplicate) {
      throw new BadRequestException(
        `机构 ${orgRow.name} 已存在该发行商的${validated.mode === 'own' ? '自有直签' : '平台分销'}通道（${duplicate.code}），请直接编辑`,
      );
    }

    const created = await this.prisma.orgContract.create({
      data: {
        id: `ctr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        code: `CTR-2026-${String(count + 1).padStart(3, '0')}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
        orgId: orgRow.id,
        orgName: orgRow.name,
        name: validated.name,
        mode: validated.mode,
        issuerOrgId: validated.issuerOrgId,
        issuerOrgIds: validated.issuerOrgIds as unknown as object,
        productCodes: validated.productCodes as unknown as object,
        custodianOrgIds: validated.custodianOrgIds as unknown as object,
        defaultUfBps: validated.defaultUfBps,
        allowQuote: validated.allowQuote,
        allowOrder: validated.allowOrder,
        channelAccount: validated.channelAccount ?? null,
        lastLookEnabled: validated.lastLookEnabled,
        effectiveDate: validated.effectiveDate,
        status: validated.status,
        updatedBy: actor.displayName,
        updatedAt: nowLabel(),
      },
    });

    await this.audit.log(
      session,
      'CONTRACT_CREATE',
      'org_contract',
      created.id,
      `为机构 ${orgRow.name} 配置发行商合约 ${created.code} (${created.name}, ${created.mode}, quote=${created.allowQuote}, order=${created.allowOrder})`,
    );

    return mapContract(created);
  }

  async batchUpsertContracts(
    session: AuthenticatedSession,
    input: BatchOrgContractInput,
  ): Promise<OrgContract[]> {
    requireSide(session, 'buyer', 'desk');
    const actor = session.user;
    const targetOrgId = actor.side === 'buyer' ? actor.orgId : input.orgId;
    if (!targetOrgId) {
      throw new BadRequestException('请指定要批量配置合约的买方机构');
    }
    if (actor.side === 'buyer' && input.mode !== 'own') {
      throw new ForbiddenException('机构管理员仅可批量配置「机构自有直签通道」');
    }

    const issuerIds = Array.from(new Set((input.issuerOrgIds || []).filter(Boolean)));
    if (!issuerIds.length) {
      throw new BadRequestException('请至少选择 1 家发行商');
    }

    const [orgRow, issuers, products, existingRows] = await Promise.all([
      this.prisma.organization.findUnique({where: {id: targetOrgId}}),
      this.prisma.organization.findMany({
        where: {roleType: 'issuer', status: 'active'},
        select: {id: true, name: true, shortCode: true},
      }),
      this.prisma.productDef.findMany({select: {code: true}}),
      this.prisma.orgContract.findMany({where: {orgId: targetOrgId, mode: input.mode}}),
    ]);
    if (!orgRow) throw new NotFoundException('目标机构不存在');

    const orgDomain = mapOrg(orgRow);
    const activeIds = issuers.map((i) => i.id);
    const catalogCodes = products.map((p) => p.code);
    const issuerMap = new Map(issuers.map((i) => [i.id, i]));
    const existingByIssuer = new Map(
      existingRows.map((r) => [r.issuerOrgId || ((r.issuerOrgIds as string[])?.[0] ?? ''), r]),
    );

    let baseCount = await this.prisma.orgContract.count();
    const results: OrgContract[] = [];
    for (const iid of issuerIds) {
      const iss = issuerMap.get(iid);
      let validated;
      try {
        validated = validateOrgContractInput(
          {
            orgId: orgRow.id,
            mode: input.mode,
            issuerOrgId: iid,
            productCodes: input.productCodes,
            custodianOrgIds: input.custodianOrgIds,
            defaultUfBps: input.defaultUfBps,
            allowQuote: input.allowQuote ?? true,
            allowOrder: input.allowOrder ?? true,
            lastLookEnabled: input.lastLookEnabled,
            effectiveDate: input.effectiveDate,
          },
          orgDomain,
          activeIds,
          catalogCodes,
          iss ? orgShortLabel(iss) : undefined,
        );
      } catch (err) {
        throw new BadRequestException(err instanceof Error ? err.message : '批量合约参数校验失败');
      }

      const exist = existingByIssuer.get(iid);
      if (exist) {
        const updated = await this.prisma.orgContract.update({
          where: {id: exist.id},
          data: {
            issuerOrgId: validated.issuerOrgId,
            issuerOrgIds: validated.issuerOrgIds as unknown as object,
            productCodes: validated.productCodes as unknown as object,
            custodianOrgIds: validated.custodianOrgIds as unknown as object,
            defaultUfBps: validated.defaultUfBps,
            allowQuote: validated.allowQuote,
            allowOrder: validated.allowOrder,
            lastLookEnabled: validated.lastLookEnabled,
            effectiveDate: validated.effectiveDate,
            status: 'active',
            updatedBy: actor.displayName,
            updatedAt: nowLabel(),
          },
        });
        results.push(mapContract(updated));
      } else {
        baseCount += 1;
        const created = await this.prisma.orgContract.create({
          data: {
            id: `ctr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            code: `CTR-2026-${String(baseCount).padStart(3, '0')}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
            orgId: orgRow.id,
            orgName: orgRow.name,
            name: validated.name,
            mode: validated.mode,
            issuerOrgId: validated.issuerOrgId,
            issuerOrgIds: validated.issuerOrgIds as unknown as object,
            productCodes: validated.productCodes as unknown as object,
            custodianOrgIds: validated.custodianOrgIds as unknown as object,
            defaultUfBps: validated.defaultUfBps,
            allowQuote: validated.allowQuote,
            allowOrder: validated.allowOrder,
            channelAccount: null,
            lastLookEnabled: validated.lastLookEnabled,
            effectiveDate: validated.effectiveDate,
            status: 'active',
            updatedBy: actor.displayName,
            updatedAt: nowLabel(),
          },
        });
        results.push(mapContract(created));
      }
    }

    await this.audit.log(
      session,
      'CONTRACT_BATCH_UPSERT',
      'org_contract',
      orgRow.id,
      `为机构 ${orgRow.name} 批量配置 ${results.length} 家发行商${input.mode === 'own' ? '自有直签' : '平台分销'}通道`,
    );

    return results;
  }

  async updateContract(
    session: AuthenticatedSession,
    contractId: string,
    input: Partial<OrgContractInput>,
  ): Promise<OrgContract> {
    requireSide(session, 'buyer', 'desk');
    const actor = session.user;
    const existing = await this.prisma.orgContract.findUnique({where: {id: contractId}});
    if (!existing) throw new NotFoundException('合约不存在');
    if (actor.side === 'buyer' && existing.orgId !== actor.orgId) {
      throw new ForbiddenException('机构管理员无权修改其他机构的合约');
    }
    if (actor.side === 'buyer' && existing.mode === 'platform') {
      // 买方管理员可启停平台通道或调整默认托管行/产品子集，但不可篡改平台通道类型、发行商、平台 UF 或越权放宽权限
      if (
        (input.mode && input.mode !== 'platform') ||
        (input.issuerOrgId && input.issuerOrgId !== existing.issuerOrgId) ||
        (input.defaultUfBps !== undefined && input.defaultUfBps !== existing.defaultUfBps) ||
        (input.allowOrder === true && !existing.allowOrder) ||
        (input.allowQuote === true && !existing.allowQuote)
      ) {
        throw new ForbiddenException('平台分销通道的费率与开通权限由分销台维护，机构管理员仅可启停或调整交收托管行');
      }
    }

    const [orgRow, issuers, products] = await Promise.all([
      this.prisma.organization.findUnique({where: {id: existing.orgId}}),
      this.prisma.organization.findMany({
        where: {roleType: 'issuer', status: 'active'},
        select: {id: true, name: true, shortCode: true},
      }),
      this.prisma.productDef.findMany({select: {code: true}}),
    ]);
    if (!orgRow) throw new NotFoundException('所属机构不存在');

    const resolvedIssuerId =
      input.issuerOrgId ??
      input.issuerOrgIds?.[0] ??
      existing.issuerOrgId ??
      ((existing.issuerOrgIds as string[])?.[0] || '');
    const targetIssuer = issuers.find((i) => i.id === resolvedIssuerId);

    const merged: OrgContractInput = {
      orgId: existing.orgId,
      name: input.name ?? existing.name,
      mode: (input.mode ?? existing.mode) as OrgContractInput['mode'],
      issuerOrgId: resolvedIssuerId,
      issuerOrgIds: [resolvedIssuerId],
      productCodes: input.productCodes ?? (existing.productCodes as string[]),
      custodianOrgIds: input.custodianOrgIds ?? (existing.custodianOrgIds as string[]),
      defaultUfBps: input.defaultUfBps ?? existing.defaultUfBps,
      allowQuote: input.allowQuote ?? existing.allowQuote ?? true,
      allowOrder: input.allowOrder ?? existing.allowOrder ?? true,
      channelAccount:
        input.channelAccount !== undefined ? input.channelAccount : (existing.channelAccount ?? undefined),
      lastLookEnabled: input.lastLookEnabled ?? existing.lastLookEnabled,
      effectiveDate: input.effectiveDate ?? existing.effectiveDate,
      status: (input.status ?? existing.status) as 'active' | 'inactive',
    };

    let validated;
    try {
      validated = validateOrgContractInput(
        merged,
        mapOrg(orgRow),
        issuers.map((i) => i.id),
        products.map((p) => p.code),
        targetIssuer ? orgShortLabel(targetIssuer) : undefined,
      );
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : '合约参数校验失败');
    }

    // 若变更了发行商或模式，校验是否冲突
    if (validated.issuerOrgId !== existing.issuerOrgId || validated.mode !== existing.mode) {
      const conflict = await this.prisma.orgContract.findFirst({
        where: {
          orgId: existing.orgId,
          issuerOrgId: validated.issuerOrgId,
          mode: validated.mode,
          id: {not: contractId},
        },
      });
      if (conflict) {
        throw new BadRequestException('该发行商在此通道模式下已存在合约配置');
      }
    }

    const updated = await this.prisma.orgContract.update({
      where: {id: contractId},
      data: {
        name: validated.name,
        mode: validated.mode,
        issuerOrgId: validated.issuerOrgId,
        issuerOrgIds: validated.issuerOrgIds as unknown as object,
        productCodes: validated.productCodes as unknown as object,
        custodianOrgIds: validated.custodianOrgIds as unknown as object,
        defaultUfBps: validated.defaultUfBps,
        allowQuote: validated.allowQuote,
        allowOrder: validated.allowOrder,
        channelAccount: validated.channelAccount ?? null,
        lastLookEnabled: validated.lastLookEnabled,
        effectiveDate: validated.effectiveDate,
        status: validated.status,
        updatedBy: actor.displayName,
        updatedAt: nowLabel(),
      },
    });

    await this.audit.log(
      session,
      'CONTRACT_UPDATE',
      'org_contract',
      updated.id,
      `更新合约 ${updated.code} (${updated.name}, quote=${updated.allowQuote}, order=${updated.allowOrder}, status=${updated.status})`,
    );

    return mapContract(updated);
  }

  async deleteContract(session: AuthenticatedSession, contractId: string): Promise<{deleted: true; id: string}> {
    requireSide(session, 'buyer', 'desk');
    const actor = session.user;
    const existing = await this.prisma.orgContract.findUnique({where: {id: contractId}});
    if (!existing) throw new NotFoundException('合约不存在');
    if (actor.side === 'buyer') {
      if (existing.orgId !== actor.orgId) {
        throw new ForbiddenException('无权删除其他机构的合约');
      }
      if (existing.mode !== 'own') {
        throw new ForbiddenException('平台分销通道仅可由平台分销台删除，机构管理员可点击停用');
      }
    }
    await this.prisma.orgContract.delete({where: {id: contractId}});
    await this.audit.log(
      session,
      'CONTRACT_DELETE',
      'org_contract',
      contractId,
      `删除合约 ${existing.code} (${existing.name})`,
    );
    return {deleted: true, id: contractId};
  }

  // ======================== 3. 终端客户管理 ========================

  async addEndClient(session: AuthenticatedSession, input: Omit<EndClient, 'id'>) {
    requireSide(session, 'buyer', 'desk');
    const buyerOrgId = session.side === 'buyer' ? session.buyerOrgId : input.buyerOrgId;
    const advisorUserId =
      session.side === 'buyer' && session.user.dataScope === 'self'
        ? session.user.id
        : input.advisorUserId ?? (session.side === 'buyer' ? session.user.id : null);
    const created = await this.prisma.endClient.create({
      data: {
        id: `ec-${Date.now()}`,
        buyerOrgId,
        name: input.name,
        clientType: input.clientType,
        riskLevel: input.riskLevel,
        isPI: input.isPI,
        custodianOrgId: input.custodianOrgId,
        custodianAccount: input.custodianAccount,
        advisorUserId,
        advisorName: input.advisorName || session.user.displayName,
        ibOrgId: input.ibOrgId ?? null,
        ibRebateBps: input.ibRebateBps ?? null,
      },
    });
    await this.audit.log(session, 'CLIENT_CREATE', 'end_client', created.id, `${created.name}`);
    return mapClient(created);
  }
}
