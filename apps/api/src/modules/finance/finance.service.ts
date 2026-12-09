import {BadRequestException, ForbiddenException, Inject, Injectable} from '@nestjs/common';
import {DESK_REVENUE_STATUSES, type DeskRevenueCurrencyTotal, type DeskRevenuePage, type DeskRevenueRow} from '@ec-desk/shared';
import {Prisma} from '@prisma/client';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';

function readFilter(query: Record<string, unknown>, key: string, maxLength: number): string {
  const value = query[key];
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new BadRequestException(`${key} 筛选参数无效`);
  }
  return value.trim();
}

function parsePage(value: string, fallback: number): number {
  if (!value) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) {
    throw new BadRequestException('页码和每页条数必须为正整数');
  }
  return number;
}

function readDate(query: Record<string, unknown>, key: string): string {
  const value = readFilter(query, key, 10);
  if (!value) return '';
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('成交日期必须是有效的 YYYY-MM-DD 日期');
  }
  return value;
}

const effectiveTradeDate = Prisma.sql`COALESCE(NULLIF(BTRIM(o."tradeDate"), ''), LEFT(o."createdAt", 10))`;
const currencyCode = Prisma.sql`UPPER(o.currency)`;
// 历史订单以 Float 存储。转为其十进制文本后再转 numeric，避免在二进制
// 浮点中乘法，也避免直接 float8::numeric 舍去超过 15 位的有效数字。
const decimalInputs = Prisma.sql`o.notional::text::numeric AS notional, o.uf::text::numeric AS uf,
  o."ibRebateBps"`;
// UF = 名义本金 × UF / 100；IB = 名义本金 × bp / 10000。
// 先逐笔舍入到分，负数半分同共享 round2 的 Math.round 向正无穷取整。
const lineMath = Prisma.sql`
  CROSS JOIN LATERAL (
    SELECT FLOOR(f.notional * f.uf + 0.5) * 0.01 AS "ufAmount",
           FLOOR(f.notional * f."ibRebateBps" * 0.01 + 0.5) * 0.01 AS "ibRebateAmount"
  ) amounts`;

@Injectable()
export class FinanceService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async revenue(session: AuthenticatedSession, query: Record<string, unknown>): Promise<DeskRevenuePage> {
    requireSide(session, 'desk');
    const {user} = session;
    if (!user.canViewInternalPrice) throw new ForbiddenException('查看收入返佣需要内部价格权限');

    const page = parsePage(readFilter(query, 'page', 16), 1);
    const pageSize = Math.min(200, parsePage(readFilter(query, 'pageSize', 16), 20));
    const keyword = readFilter(query, 'keyword', 120);
    const currency = readFilter(query, 'currency', 3).toUpperCase();
    const status = readFilter(query, 'status', 20);
    const dateFrom = readDate(query, 'dateFrom');
    const dateTo = readDate(query, 'dateTo');
    if (currency && !/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('币种代码必须是三个英文字母');
    if (status && !DESK_REVENUE_STATUSES.some(value => value === status)) throw new BadRequestException('收入订单状态无效');
    if (dateFrom && dateTo && dateFrom > dateTo) throw new BadRequestException('成交日期起始日不能晚于结束日');

    const conditions = [
      Prisma.sql`o.status IN (${Prisma.join(DESK_REVENUE_STATUSES)})`,
      Prisma.sql`o.direction = 'buy'`,
      Prisma.sql`NOT o."isSplitParent"`,
    ];
    if (user.dataScope === 'covered_orgs') {
      const covered = user.coveredOrgIds || [];
      if (!covered.length) return {items: [], total: 0, page, pageSize, totalPages: 1, totalsByCurrency: []};
      conditions.push(Prisma.sql`o."buyerOrgId" IN (${Prisma.join(covered)})`);
    }
    if (currency) conditions.push(Prisma.sql`${currencyCode} = ${currency}`);
    if (status) conditions.push(Prisma.sql`o.status = ${status}`);
    if (dateFrom) conditions.push(Prisma.sql`${effectiveTradeDate} >= ${dateFrom}`);
    if (dateTo) conditions.push(Prisma.sql`${effectiveTradeDate} <= ${dateTo}`);
    if (keyword) {
      conditions.push(Prisma.sql`POSITION(LOWER(${keyword}) IN
        LOWER(CONCAT_WS(' ', o.code, o."buyerOrgName", o."endClientName", o."productName", o."productCode"))) > 0`);
    }
    const where = Prisma.join(conditions, ' AND ');
    const offset = BigInt(page - 1) * BigInt(pageSize);
    const [items, totals] = await this.prisma.$transaction([
      this.prisma.$queryRaw<DeskRevenueRow[]>`
        SELECT f.id, f.code, f."tradeDate", f."buyerOrgName", f."endClientName", f."productName", f.currency,
               f.notional::text AS notional, f.uf::text AS uf, f."ibRebateBps",
               amounts."ufAmount"::text AS "ufAmount", amounts."ibRebateAmount"::text AS "ibRebateAmount",
               (amounts."ufAmount" - amounts."ibRebateAmount")::text AS "netDeskRevenue"
        FROM (
          SELECT o.id, o.code, o.seq, ${effectiveTradeDate} AS "tradeDate", o."buyerOrgName", o."endClientName",
                 o."productName", ${currencyCode} AS currency, ${decimalInputs}
          FROM "TradeOrder" o
          WHERE ${where}
          ORDER BY "tradeDate" DESC, o.seq DESC, o.id DESC
          LIMIT ${pageSize} OFFSET ${offset}
        ) f
        ${lineMath}
        ORDER BY f."tradeDate" DESC, f.seq DESC, f.id DESC`,
      this.prisma.$queryRaw<Array<Omit<DeskRevenueCurrencyTotal, 'count'> & {count: bigint}>>`
        SELECT f.currency, COUNT(*) AS count, SUM(f.notional)::text AS notional,
               SUM(amounts."ufAmount")::text AS "ufAmount", SUM(amounts."ibRebateAmount")::text AS "ibRebateAmount",
               SUM(amounts."ufAmount" - amounts."ibRebateAmount")::text AS "netDeskRevenue"
        FROM (
          SELECT ${currencyCode} AS currency, ${decimalInputs}
          FROM "TradeOrder" o
          WHERE ${where}
        ) f
        ${lineMath}
        GROUP BY f.currency
        ORDER BY f.currency`,
    ], {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead});

    const totalsByCurrency = totals.map((row) => ({...row, count: Number(row.count)}));
    const total = totalsByCurrency.reduce((sum, row) => sum + row.count, 0);
    return {items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)), totalsByCurrency};
  }
}
