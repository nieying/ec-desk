import {BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import * as XLSX from 'xlsx';
import {
  calcOrderRevenue,
  getAllowedExportFields,
  getCustodianStatusLabel,
  getDefaultExportPresets,
  getOrderExecutionLabel,
  getOrderStatusMeta,
  hasPermission,
  normalizeSettlementType,
  sanitizeExportColumns,
  type ExportColumnConfig,
  type ExportFormat,
  type ExportModule,
  type ExportTemplateRecord,
  type ExportTemplateScope,
  type RfqRequest,
  type TradeOrder,
  projectOrderForSession,
  projectRfqForSession,
} from '@ec-desk/shared';
import {mapOrder, mapRfq} from '../../common/mappers';
import type {AuthenticatedSession} from '../../common/session';
import {AuditService} from '../../common/audit.service';
import {PrismaService} from '../../infra/prisma.service';

export interface QueryListFilters {
  keyword?: string;
  status?: string;
  productCode?: string;
  contractMode?: string;
  placedByMode?: string;
  dateFrom?: string;
  dateTo?: string;
  onlyQuotable?: boolean;
  page?: number;
  pageSize?: number;
}

const RFQ_STATUS_TEXT: Record<string, string> = {
  submitted: '待认领',
  inquiring: '询价中',
  released: '已释放报价',
  ordered: '已下单',
  expired: '已过期',
  closed: '已关闭',
};

const ORDER_SOURCE_TEXT: Record<string, string> = {
  rfq: '询价接受',
  external: '外部谈妥',
  secondary: '二级再卖',
  marketplace: 'Tap-on 拼单',
  split: '母单拆账',
  unwind: '提前平仓',
};

function nowLabel(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

function isBetterPrice(solveKey: string, a: number, b: number): boolean {
  if (solveKey === 'strike' || solveKey === 'notePrice') return a < b;
  return a > b;
}

@Injectable()
export class ExportService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async getAllowedClientIds(session: AuthenticatedSession): Promise<Set<string>> {
    const {user} = session;
    if (user.side !== 'buyer') return new Set();
    if (user.linkedEndClientId) return new Set([user.linkedEndClientId]);
    const rows = await this.prisma.endClient.findMany({
      where: {buyerOrgId: user.orgId},
      select: {id: true, advisorUserId: true},
    });
    if (user.dataScope === 'self') {
      return new Set(rows.filter((c) => !c.advisorUserId || c.advisorUserId === user.id).map((c) => c.id));
    }
    return new Set(rows.map((c) => c.id));
  }

  /** 按当前用户的三边与行级隔离检索询价列表（支持分页与多维筛选） */
  async queryRfqs(session: AuthenticatedSession, filters: QueryListFilters, ids?: string[]) {
    const {user} = session;
    const where: Record<string, unknown> = {};
    if (ids && ids.length > 0) where.id = {in: ids};
    if (user.side === 'buyer') where.buyerOrgId = user.orgId;
    if (filters.productCode) where.productCode = filters.productCode;
    if (filters.status) {
      const statuses = filters.status.split(',').map((s) => s.trim()).filter(Boolean);
      if (statuses.length === 1) where.status = statuses[0];
      else if (statuses.length > 1) where.status = {in: statuses};
    }

    const [rows, allowedClientIds] = await Promise.all([
      this.prisma.rfqRequest.findMany({
        where,
        include: {issuerQuotes: true},
        orderBy: {seq: 'desc'},
        take: 5000,
      }),
      this.getAllowedClientIds(session),
    ]);

    const coveredSet = new Set(user.coveredOrgIds || []);
    const linkedEcId = user.linkedEndClientId;
    const kw = (filters.keyword || '').trim().toLowerCase();
    const dateFrom = (filters.dateFrom || '').trim();
    const dateTo = (filters.dateTo || '').trim();

    let items = rows
      .map((r) => projectRfqForSession(mapRfq(r), session))
      .filter((r): r is RfqRequest => r !== null)
      .filter((r) => {
        if (user.side === 'buyer' && linkedEcId) return r.endClientId === linkedEcId;
        if (user.side === 'buyer' && user.dataScope === 'self') {
          if (!r.endClientId) return !r.createdByUserId || r.createdByUserId === user.id;
          return allowedClientIds.has(r.endClientId);
        }
        if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
          return coveredSet.has(r.buyerOrgId);
        }
        return true;
      })
      .map((r) => {
        if (user.side === 'desk' && !user.canViewInternalPrice) {
          return {
            ...r,
            issuerQuotes: r.issuerQuotes.map((q) => ({...q, nakedValue: undefined, uf: undefined, grossMargin: undefined})),
          };
        }
        return r;
      });

    if (kw) {
      items = items.filter((r) => {
        const hay = [
          r.code,
          r.productName,
          r.productCode,
          r.buyerOrgName,
          r.endClientName,
          r.advisorName,
          r.terms?.underlying,
          r.contractName,
          ...r.issuerQuotes.map((q) => q.issuerName),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(kw);
      });
    }
    if (dateFrom) items = items.filter((r) => r.createdAt.slice(0, 10) >= dateFrom);
    if (dateTo) items = items.filter((r) => r.createdAt.slice(0, 10) <= dateTo);
    if (filters.onlyQuotable) {
      items = items.filter((r) => r.status === 'released' && r.issuerQuotes.length > 0);
    }

    const total = items.length;
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(filters.pageSize) || 20));
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;

    return {
      items: items.slice(start, start + pageSize),
      allFiltered: items,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  /** 按当前用户的三边与行级隔离检索订单列表（支持分页与多维筛选） */
  async queryOrders(session: AuthenticatedSession, filters: QueryListFilters, ids?: string[]) {
    const {user} = session;
    const where: Record<string, unknown> = {};
    if (ids && ids.length > 0) where.id = {in: ids};
    if (user.side === 'buyer') where.buyerOrgId = user.orgId;
    if (user.side === 'issuer') where.issuerOrgId = user.orgId;
    if (filters.productCode) where.productCode = filters.productCode;
    if (filters.contractMode) where.contractMode = filters.contractMode;
    if (filters.placedByMode) where.placedByMode = filters.placedByMode;
    if (filters.status) {
      const rawStatuses = filters.status.split(',').map((s) => s.trim()).filter(Boolean);
      if (rawStatuses.length === 1 && rawStatuses[0] === 'cancelled') {
        where.status = {in: ['cancelled', 'rejected_internal', 'declined_issuer']};
      } else if (rawStatuses.length === 1) {
        where.status = rawStatuses[0];
      } else if (rawStatuses.length > 1) {
        where.status = {in: rawStatuses};
      }
    }

    const [rows, allowedClientIds] = await Promise.all([
      this.prisma.tradeOrder.findMany({
        where,
        orderBy: {seq: 'desc'},
        take: 5000,
      }),
      this.getAllowedClientIds(session),
    ]);

    const coveredSet = new Set(user.coveredOrgIds || []);
    const linkedEcId = user.linkedEndClientId;
    const kw = (filters.keyword || '').trim().toLowerCase();
    const dateFrom = (filters.dateFrom || '').trim();
    const dateTo = (filters.dateTo || '').trim();

    let items = rows
      .map((o) => projectOrderForSession(mapOrder(o), session))
      .filter((o): o is TradeOrder => o !== null)
      .filter((o) => {
        if (user.side === 'buyer' && linkedEcId) return o.endClientId === linkedEcId;
        if (user.side === 'buyer' && user.dataScope === 'self') {
          if (!o.endClientId) return !o.createdByUserId || o.createdByUserId === user.id;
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

    if (kw) {
      items = items.filter((o) => {
        const hay = [
          o.code,
          o.isin,
          o.valoren,
          o.productName,
          o.productCode,
          o.buyerOrgName,
          o.endClientName,
          o.issuerName,
          o.custodianName,
          o.terms?.underlying,
          o.contractName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(kw);
      });
    }
    if (dateFrom) items = items.filter((o) => o.createdAt.slice(0, 10) >= dateFrom);
    if (dateTo) items = items.filter((o) => o.createdAt.slice(0, 10) <= dateTo);

    const total = items.length;
    const page = Math.max(1, Number(filters.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(filters.pageSize) || 20));
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;

    return {
      items: items.slice(start, start + pageSize),
      allFiltered: items,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  // ==================== 模板 CRUD ====================

  private assertModuleReadPermission(session: AuthenticatedSession, module: ExportModule) {
    const required = module === 'rfq' ? 'rfq:read' : 'order:read';
    if (!hasPermission(session.user, required)) {
      throw new ForbiddenException(`缺少查看与导出权限 (${required})`);
    }
  }

  async listTemplates(session: AuthenticatedSession, module: ExportModule) {
    if (module !== 'rfq' && module !== 'order') {
      throw new BadRequestException('不支持的导出模块');
    }
    this.assertModuleReadPermission(session, module);
    const {user} = session;
    const fields = getAllowedExportFields(module, user);
    const presets = getDefaultExportPresets(module, user);
    const rows = await this.prisma.exportTemplate.findMany({
      where: {
        module,
        OR: [
          {scope: 'personal', ownerUserId: user.id},
          {scope: 'org', orgId: user.orgId},
        ],
      },
      orderBy: [{isDefault: 'desc'}, {updatedAt: 'desc'}],
    });

    const templates: ExportTemplateRecord[] = rows.map((r) => {
      const rawCols = Array.isArray(r.columns) ? (r.columns as unknown as ExportColumnConfig[]) : [];
      const sanitized = sanitizeExportColumns(module, rawCols, user).valid.map((c) => ({key: c.key, label: c.label}));
      return {
        id: r.id,
        module: r.module as ExportModule,
        name: r.name,
        scope: r.scope as ExportTemplateScope,
        orgId: r.orgId,
        ownerUserId: r.ownerUserId,
        ownerName: r.ownerName ?? undefined,
        columns: sanitized,
        isDefault: r.isDefault,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });

    return {fields, presets, templates};
  }

  async createTemplate(
    session: AuthenticatedSession,
    input: {
      module: ExportModule;
      name: string;
      scope?: ExportTemplateScope;
      columns: ExportColumnConfig[];
      isDefault?: boolean;
    },
  ): Promise<ExportTemplateRecord> {
    if (input.module !== 'rfq' && input.module !== 'order') {
      throw new BadRequestException('不支持的导出模块');
    }
    const name = (input.name || '').trim();
    if (!name) throw new BadRequestException('模板名称不能为空');
    const scope: ExportTemplateScope = input.scope === 'org' ? 'org' : 'personal';
    if (scope === 'org' && session.user.linkedEndClientId) {
      throw new ForbiddenException('终端客户自主账号仅可保存个人导出模板');
    }

    const {valid, rejectedKeys} = sanitizeExportColumns(input.module, input.columns || [], session.user);
    if (rejectedKeys.length > 0) {
      throw new ForbiddenException(`包含当前角色无权导出的字段：${rejectedKeys.join(', ')}`);
    }
    if (valid.length === 0) {
      throw new BadRequestException('请至少选择 1 个导出字段');
    }

    const ts = nowLabel();
    const id = `exp-tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const columnsPayload = valid.map((c) => ({key: c.key, label: c.label}));

    const created = await this.prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.exportTemplate.updateMany({
          where:
            scope === 'org'
              ? {module: input.module, scope: 'org', orgId: session.user.orgId}
              : {module: input.module, scope: 'personal', ownerUserId: session.user.id},
          data: {isDefault: false},
        });
      }
      return tx.exportTemplate.create({
        data: {
          id,
          module: input.module,
          name,
          scope,
          orgId: session.user.orgId,
          ownerUserId: session.user.id,
          ownerName: session.user.displayName || session.user.email,
          columns: columnsPayload as unknown as object,
          isDefault: Boolean(input.isDefault),
          createdAt: ts,
          updatedAt: ts,
        },
      });
    });

    await this.audit.log(session, 'EXPORT_TEMPLATE_CREATE', 'export_template', created.id, `${input.module} ${name} (${scope})`);
    return {
      id: created.id,
      module: created.module as ExportModule,
      name: created.name,
      scope: created.scope as ExportTemplateScope,
      orgId: created.orgId,
      ownerUserId: created.ownerUserId,
      ownerName: created.ownerName ?? undefined,
      columns: columnsPayload,
      isDefault: created.isDefault,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };
  }

  async updateTemplate(
    session: AuthenticatedSession,
    id: string,
    input: {name?: string; scope?: ExportTemplateScope; columns?: ExportColumnConfig[]; isDefault?: boolean},
  ): Promise<ExportTemplateRecord> {
    const existing = await this.prisma.exportTemplate.findUnique({where: {id}});
    if (!existing) throw new NotFoundException('导出模板不存在');
    this.assertTemplateWriteAccess(session, existing);

    const mod = existing.module as ExportModule;
    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    if (!nextName) throw new BadRequestException('模板名称不能为空');

    const nextScope: ExportTemplateScope = input.scope ? (input.scope === 'org' ? 'org' : 'personal') : (existing.scope as ExportTemplateScope);
    if (nextScope === 'org' && session.user.linkedEndClientId) {
      throw new ForbiddenException('终端客户自主账号仅可维护个人导出模板');
    }

    let nextColumns = Array.isArray(existing.columns) ? (existing.columns as unknown as ExportColumnConfig[]) : [];
    if (input.columns) {
      const {valid, rejectedKeys} = sanitizeExportColumns(mod, input.columns, session.user);
      if (rejectedKeys.length > 0) {
        throw new ForbiddenException(`包含当前角色无权导出的字段：${rejectedKeys.join(', ')}`);
      }
      if (valid.length === 0) throw new BadRequestException('请至少选择 1 个导出字段');
      nextColumns = valid.map((c) => ({key: c.key, label: c.label}));
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.exportTemplate.updateMany({
          where:
            nextScope === 'org'
              ? {module: mod, scope: 'org', orgId: session.user.orgId, id: {not: id}}
              : {module: mod, scope: 'personal', ownerUserId: session.user.id, id: {not: id}},
          data: {isDefault: false},
        });
      }
      return tx.exportTemplate.update({
        where: {id},
        data: {
          name: nextName,
          scope: nextScope,
          columns: nextColumns as unknown as object,
          isDefault: input.isDefault !== undefined ? Boolean(input.isDefault) : existing.isDefault,
          updatedAt: nowLabel(),
        },
      });
    });

    await this.audit.log(session, 'EXPORT_TEMPLATE_UPDATE', 'export_template', id, `${mod} ${nextName}`);
    return {
      id: updated.id,
      module: updated.module as ExportModule,
      name: updated.name,
      scope: updated.scope as ExportTemplateScope,
      orgId: updated.orgId,
      ownerUserId: updated.ownerUserId,
      ownerName: updated.ownerName ?? undefined,
      columns: nextColumns,
      isDefault: updated.isDefault,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  async deleteTemplate(session: AuthenticatedSession, id: string) {
    const existing = await this.prisma.exportTemplate.findUnique({where: {id}});
    if (!existing) throw new NotFoundException('导出模板不存在');
    this.assertTemplateWriteAccess(session, existing);
    await this.prisma.exportTemplate.delete({where: {id}});
    await this.audit.log(session, 'EXPORT_TEMPLATE_DELETE', 'export_template', id, `${existing.module} ${existing.name}`);
    return {ok: true, id};
  }

  private assertTemplateWriteAccess(
    session: AuthenticatedSession,
    tpl: {scope: string; orgId: string; ownerUserId: string},
  ) {
    const {user} = session;
    if (tpl.ownerUserId === user.id) return;
    if (tpl.scope === 'org' && tpl.orgId === user.orgId && (user.roleCode === 'buyer_admin' || user.roleCode === 'desk_admin')) {
      return;
    }
    throw new ForbiddenException('无权修改或删除他人的导出模板');
  }

  // ==================== 生成真 Excel (.xlsx) / CSV 文件流 ====================

  async buildExportFile(
    session: AuthenticatedSession,
    input: {
      module: ExportModule;
      format: ExportFormat;
      columns: ExportColumnConfig[];
      ids?: string[];
      filters?: QueryListFilters;
      templateName?: string;
    },
  ): Promise<{buffer: Buffer; filename: string; contentType: string; rowCount: number}> {
    if (input.module !== 'rfq' && input.module !== 'order') {
      throw new BadRequestException('不支持的导出模块');
    }
    this.assertModuleReadPermission(session, input.module);
    const format: ExportFormat = input.format === 'csv' ? 'csv' : 'xlsx';
    const {valid, rejectedKeys} = sanitizeExportColumns(input.module, input.columns || [], session.user);
    if (rejectedKeys.length > 0) {
      throw new ForbiddenException(`包含当前角色无权导出的字段：${rejectedKeys.join(', ')}`);
    }
    if (valid.length === 0) {
      throw new BadRequestException('请至少选择 1 个导出字段');
    }

    let flatRows: Array<Record<string, string | number>> = [];
    if (input.module === 'rfq') {
      const res = await this.queryRfqs(session, {...(input.filters || {}), page: 1, pageSize: 5000}, input.ids);
      flatRows = res.allFiltered.map((r) => this.flattenRfq(r, session.user.canViewInternalPrice));
    } else {
      const res = await this.queryOrders(session, {...(input.filters || {}), page: 1, pageSize: 5000}, input.ids);
      flatRows = res.allFiltered.map((o) => this.flattenOrder(o, session.user.canViewInternalPrice));
    }

    const headers = valid.map((c) => c.label);
    const aoa: Array<Array<string | number>> = [headers];
    for (const row of flatRows) {
      aoa.push(valid.map((c) => row[c.key] ?? ''));
    }

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const baseName = input.module === 'rfq' ? `SP_RFQ_${stamp}` : `SP_Orders_${stamp}`;

    let buffer: Buffer;
    let contentType: string;
    let filename: string;

    if (format === 'csv') {
      const csvLines = aoa.map((cols) =>
        cols
          .map((cell) => {
            const str = String(cell ?? '');
            if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
            return str;
          })
          .join(','),
      );
      buffer = Buffer.from(`\uFEFF${csvLines.join('\r\n')}`, 'utf8');
      contentType = 'text/csv; charset=utf-8';
      filename = `${baseName}.csv`;
    } else {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = valid.map((c) => ({wch: c.width}));
      XLSX.utils.book_append_sheet(wb, ws, input.module === 'rfq' ? 'RFQ询价明细' : 'Orders交易台账');
      buffer = XLSX.write(wb, {type: 'buffer', bookType: 'xlsx'}) as Buffer;
      contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      filename = `${baseName}.xlsx`;
    }

    await this.audit.log(
      session,
      'DATA_EXPORT',
      input.module,
      input.templateName || 'custom',
      `module=${input.module} format=${format} rows=${flatRows.length} cols=${valid.map((c) => c.key).join(',')}`,
    );

    return {buffer, filename, contentType, rowCount: flatRows.length};
  }

  private flattenRfq(r: RfqRequest, canViewInternal: boolean): Record<string, string | number> {
    const quoted = r.issuerQuotes.filter((q) => q.status === 'quoted' && q.clientPrice != null);
    let best = quoted[0];
    for (const q of quoted) {
      if (best && q.clientPrice != null && best.clientPrice != null && isBetterPrice(r.solveKey, q.clientPrice, best.clientPrice)) {
        best = q;
      }
    }
    const allQuotesSummary = quoted
      .map((q) => `${q.issuerName}(${q.contractMode === 'own' ? '自有' : '平台'}): ${q.clientPrice}${r.solveSuffix}`)
      .join(' | ');

    return {
      code: r.code,
      createdAt: r.createdAt,
      statusLabel: RFQ_STATUS_TEXT[r.status] || r.status,
      buyerOrgName: r.buyerOrgName,
      advisorName: r.advisorName,
      endClientName: r.endClientName,
      contractName: r.contractName || '',
      contractModeLabel: r.contractMode === 'own' ? '自有直签' : r.contractMode === 'platform' ? '平台分销' : '',
      productName: r.productName,
      productCode: r.productCode,
      underlying: r.terms?.underlying || '',
      tenor: r.terms?.tenor ? `${r.terms.tenor}${/^\d+$/.test(String(r.terms.tenor)) ? 'm' : ''}` : '',
      notional: r.notional,
      currency: r.currency,
      strike: r.terms?.strike || '',
      ko: r.terms?.ko || '',
      ki: r.terms?.kiType && r.terms.kiType !== 'NONE' ? `${r.terms.kiType} ${r.terms.ki || ''}%` : '无',
      solveTitle: r.solveTitle,
      quoteCount: quoted.length,
      bestIssuer: best?.issuerName || '',
      bestClientPrice: best?.clientPrice != null ? `${best.clientPrice}${r.solveSuffix}` : '',
      allQuotesSummary,
      bestNakedPrice: canViewInternal && best?.nakedValue != null ? `${best.nakedValue}${r.solveSuffix}` : '',
      bestUf: canViewInternal && best?.uf != null ? `${best.uf}%` : '',
      claimedByDesk: r.claimedByDesk || '',
    };
  }

  private flattenOrder(o: TradeOrder, canViewInternal: boolean): Record<string, string | number> {
    const rev = canViewInternal ? calcOrderRevenue(o) : {ufAmount: 0};
    const fixingText = o.fixingPrices
      ? Object.entries(o.fixingPrices)
          .map(([sym, px]) => `${sym}=${px}`)
          .join('; ')
      : '';
    const bestExecText = (o.bestExecutionSnapshot || [])
      .map((q) => `${q.issuerName}${q.selected ? '(中选)' : ''}:${q.clientPrice}%`)
      .join(' | ');
    const sharesInfo =
      o.quantityMode === 'shares_per_day' && o.sharesPerDay
        ? `${o.sharesPerDay}股/日`
        : o.quantityMode === 'total_shares' && o.totalShares
          ? `${o.totalShares}股`
          : '';

    return {
      code: o.code,
      createdAt: o.createdAt,
      statusLabel: getOrderStatusMeta(o.status).label,
      sourceLabel: ORDER_SOURCE_TEXT[o.source] || o.source,
      directionLabel: o.direction === 'unwind' ? '提前平仓卖出' : '认购买入',
      placedByModeLabel: o.placedByMode === 'self_directed' ? '终端客户自主下单' : '机构代客下单',
      buyerOrgName: o.buyerOrgName,
      advisorName: o.createdByUserId || '',
      endClientName: o.endClientName,
      suitabilityLabel: o.suitabilityStatus === 'passed' ? '通过' : o.suitabilityStatus === 'waived' ? '豁免' : '待核验',
      custodianName: o.custodianName,
      custodianStatusLabel: getCustodianStatusLabel(o.custodianStatus),
      issuerName: o.issuerName,
      contractName: o.contractName || '',
      contractModeLabel: o.contractMode === 'own' ? '自有直签' : o.contractMode === 'platform' ? '平台分销' : '',
      productName: o.productName,
      productCode: o.productCode,
      underlying: o.terms?.underlying || '',
      tenor: o.terms?.tenor ? `${o.terms.tenor}${/^\d+$/.test(String(o.terms.tenor)) ? 'm' : ''}` : '',
      orderTypeLabel: getOrderExecutionLabel(o.orderType),
      limitPriceInfo: o.orderType === 'LIMIT_PRICE' && o.limitPrice ? `${o.limitUnderlying || ''} @ ${o.limitPrice}` : '',
      settlementTypeLabel: o.settlementType ? (normalizeSettlementType(o.settlementType) === 'Physical' ? '实物交割' : '现金交割') : '',
      notional: o.notional,
      currency: o.currency,
      sharesInfo,
      clientPrice: o.clientPrice,
      nakedPrice: canViewInternal ? o.nakedPrice : '',
      uf: canViewInternal ? o.uf : '',
      grossMargin: canViewInternal ? o.grossMargin : '',
      ufAmount: canViewInternal ? rev.ufAmount : '',
      ibRebateBps: canViewInternal ? o.ibRebateBps : '',
      isin: o.isin || '',
      valoren: o.valoren || '',
      fixingPricesText: fixingText,
      tradeDate: o.tradeDate || '',
      issueDate: o.issueDate || '',
      finalValuationDate: o.finalValuationDate || '',
      maturityDate: o.maturityDate || '',
      bestExecutionSummary: bestExecText,
      modCount: (o.modifications || []).length,
    };
  }
}
