import {BadRequestException} from '@nestjs/common';
import {projectRfqForSession, type RfqRequest, type RfqStatus} from '@ec-desk/shared';
import {Prisma} from '@prisma/client';
import {mapRfq} from '../../common/mappers';
import type {AuthenticatedSession} from '../../common/session';
import type {PrismaService} from '../../infra/prisma.service';
import type {QueryListFilters} from './export.service';

const RFQ_EXPORT_LIMIT = 5000;
const RFQ_STATUSES = ['submitted', 'inquiring', 'released', 'ordered', 'expired', 'closed'] satisfies RfqStatus[];

function text(value: unknown, length: number) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > length) throw new BadRequestException('无效的询价筛选条件');
  return value.trim();
}

function parsePage(value: number | undefined, fallback: number) {
  return Number.isSafeInteger(value) && value! > 0 ? value! : fallback;
}

function dateBound(value: unknown) {
  const date = text(value, 10);
  if (!date) return '';
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new BadRequestException('询价日期格式须为 YYYY-MM-DD');
  }
  return date;
}

export async function queryRfqLedger(
  prisma: PrismaService, session: AuthenticatedSession, filters: QueryListFilters,
  exportSelection?: {ids?: string[]},
) {
  const {user} = session;
  const scope = [Prisma.sql`TRUE`];
  if (user.side === 'desk' && user.dataScope === 'covered_orgs') {
    const orgs = user.coveredOrgIds ?? [];
    scope.push(orgs.length
      ? Prisma.sql`r."buyerOrgId" IN (${Prisma.join(orgs)})`
      : Prisma.sql`FALSE`);
  } else if (user.side === 'buyer') {
    scope.push(Prisma.sql`r."buyerOrgId" = ${user.orgId}`);
    if (user.linkedEndClientId) {
      scope.push(Prisma.sql`r."endClientId" = ${user.linkedEndClientId}`);
    } else if (user.dataScope === 'self') {
      scope.push(Prisma.sql`(
        (r."endClientId" = '' AND (r."createdByUserId" IS NULL OR r."createdByUserId" IN ('', ${user.id})))
        OR EXISTS (
          SELECT 1 FROM "EndClient" c
          WHERE c.id = r."endClientId" AND c."buyerOrgId" = r."buyerOrgId"
            AND (c."advisorUserId" IS NULL OR c."advisorUserId" IN ('', ${user.id}))
        )
      )`);
    }
  }

  // PostgreSQL 将 NaN 排在 Infinity 之上；严格上下界排除非有限值，但保留 0。
  const quoteScope = user.side === 'issuer' ? Prisma.sql`q."issuerOrgId" = ${user.orgId}`
    : user.side === 'buyer' ? Prisma.sql`q.status = 'released'
        AND q."clientPrice" > '-Infinity'::float8 AND q."clientPrice" < 'Infinity'::float8`
    : Prisma.sql`TRUE`;
  const hasQuote = (condition = Prisma.sql`TRUE`) => Prisma.sql`
    EXISTS (SELECT 1 FROM "IssuerQuote" q WHERE q."rfqId" = r.id AND ${quoteScope} AND ${condition})`;
  if (user.side === 'issuer') scope.push(hasQuote());

  const constraints = [...scope];
  const ids = exportSelection?.ids;
  if (ids !== undefined) {
    if (!Array.isArray(ids) || ids.length > RFQ_EXPORT_LIMIT || ids.some(id => typeof id !== 'string')) {
      throw new BadRequestException(`每次最多选择 ${RFQ_EXPORT_LIMIT} 条询价导出`);
    }
    constraints.push(ids.length ? Prisma.sql`r.id IN (${Prisma.join(ids)})` : Prisma.sql`FALSE`);
  }
  const product = text(filters.productCode, 100);
  const keyword = text(filters.keyword, 200);
  const statuses = text(filters.status, 200).split(',').map(s => s.trim()).filter(s => s && s !== 'all');
  const from = dateBound(filters.dateFrom);
  const to = dateBound(filters.dateTo);
  if (product && product !== 'all') constraints.push(Prisma.sql`r."productCode" = ${product}`);
  if (statuses.length) constraints.push(Prisma.sql`r.status IN (${Prisma.join(statuses)})`);
  if (from) constraints.push(Prisma.sql`LEFT(r."createdAt", 10) >= ${from}`);
  if (to) constraints.push(Prisma.sql`LEFT(r."createdAt", 10) <= ${to}`);
  if (filters.onlyQuotable) constraints.push(Prisma.sql`r.status = 'released' AND ${hasQuote()}`);

  if (keyword) {
    const name = user.side === 'issuer'
      ? Prisma.sql`CASE WHEN r."discloseEndClient" THEN r."endClientName" END`
      : Prisma.sql`r."endClientName"`;
    const contractAndAdvisor = user.side === 'issuer'
      ? Prisma.sql`NULL`
      : Prisma.sql`CONCAT_WS(' ', r."contractName", r."advisorName")`;
    constraints.push(Prisma.sql`(
      POSITION(LOWER(${keyword}) IN LOWER(CONCAT_WS(' ',
        r.code, r."productName", r."productCode", r."buyerOrgName", ${name}, ${contractAndAdvisor},
        COALESCE(NULLIF(BTRIM(r.underlying), ''), r.terms ->> 'underlying')
      ))) > 0
      OR ${hasQuote(Prisma.sql`POSITION(LOWER(${keyword}) IN LOWER(CONCAT_WS(' ', q."issuerName", q."contractName"))) > 0`)}
    )`);
  }

  const requestedPage = exportSelection ? 1 : parsePage(filters.page, 1);
  const pageSize = exportSelection ? RFQ_EXPORT_LIMIT : Math.min(200, parsePage(filters.pageSize, 20));
  const where = Prisma.join(constraints, ' AND ');
  const fromClause = Prisma.sql`FROM "RfqRequest" r WHERE ${where}`;
  return prisma.$transaction(async tx => {
    const counts = exportSelection ? [] : await tx.$queryRaw<{status: string; count: bigint}[]>`
      SELECT r.status, COUNT(*) AS count FROM "RfqRequest" r WHERE ${Prisma.join(scope, ' AND ')} GROUP BY r.status`;
    const authorizedTotal = counts.reduce((sum, row) => sum + Number(row.count), 0);
    const total = exportSelection || constraints.length !== scope.length
      ? Number((await tx.$queryRaw<{count: bigint}[]>`SELECT COUNT(*) AS count ${fromClause}`)[0].count)
      : authorizedTotal;
    if (exportSelection && total > RFQ_EXPORT_LIMIT) {
      throw new BadRequestException(`询价结果超过 ${RFQ_EXPORT_LIMIT} 条，请缩小导出条件`);
    }
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;
    const pageIds = total ? await tx.$queryRaw<{id: string}[]>`
      SELECT r.id ${fromClause} ORDER BY r.seq DESC, r.id DESC OFFSET ${offset} LIMIT ${pageSize}` : [];
    const rows = pageIds.length ? await tx.rfqRequest.findMany({
      where: {id: {in: pageIds.map(r => r.id)}},
      include: {issuerQuotes: user.side === 'desk' ? true : {where: user.side === 'buyer'
        ? {status: 'released', clientPrice: {gte: -Number.MAX_VALUE, lte: Number.MAX_VALUE}}
        : {issuerOrgId: user.orgId}}},
      orderBy: [{seq: 'desc'}, {id: 'desc'}],
    }) : [];
    const items = rows.map(r => projectRfqForSession(mapRfq(r), session))
      .filter((r): r is RfqRequest => r !== null);
    if (user.side === 'desk' && !user.canViewInternalPrice) {
      for (const row of items) {
        row.issuerQuotes = row.issuerQuotes.map(q => ({...q, nakedValue: undefined, uf: undefined, grossMargin: undefined}));
      }
    }
    const grouped = new Map(counts.map(({status, count}) => [status, Number(count)]));
    const counted = Object.fromEntries(
      RFQ_STATUSES.map((status) => [status, grouped.get(status) ?? 0]),
    ) as Record<RfqStatus, number>;
    return {
      items, total, page, pageSize, totalPages,
      stats: {
        ...counted, total: authorizedTotal,
        pending: counted.submitted + counted.inquiring, quoted: counted.released,
      },
    };
  }, {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead});
}
