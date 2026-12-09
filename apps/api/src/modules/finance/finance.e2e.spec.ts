import 'reflect-metadata';
import {randomBytes} from 'node:crypto';
import type {AuthUser} from '@ec-desk/shared';
import type {INestApplication} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {Test} from '@nestjs/testing';
import {Prisma, PrismaClient} from '@prisma/client';
import request from 'supertest';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {JwtAuthGuard} from '../../common/auth.guard';
import {PermissionsGuard} from '../../common/permissions.guard';
import {PrismaService} from '../../infra/prisma.service';
import {AuthService} from '../auth/auth.service';
import {FinanceController} from './finance.controller';
import {FinanceService} from './finance.service';

const deskUser: AuthUser = {
  id: 'desk-finance', displayName: '财务', email: 'finance@example.test', side: 'desk',
  roleCode: 'desk_admin', roleName: '财务岗', permissions: ['finance:read'], canViewInternalPrice: true,
  orgId: 'desk', orgName: '分销台', dataScope: 'all', coveredOrgIds: [],
  mustChangePassword: false, totpEnabled: false, status: 'active',
};
const users: Record<string, AuthUser> = {
  full: deskUser,
  scoped: {...deskUser, dataScope: 'covered_orgs', coveredOrgIds: ['covered']},
  empty: {...deskUser, dataScope: 'covered_orgs', coveredOrgIds: []},
  noPermission: {...deskUser, permissions: ['order:read']},
  noInternalPrice: {...deskUser, canViewInternalPrice: false},
  buyer: {...deskUser, side: 'buyer'},
  issuer: {...deskUser, side: 'issuer'},
};

function order(id: string, values: Partial<Prisma.TradeOrderCreateManyInput> = {}): Prisma.TradeOrderCreateManyInput {
  return {
    id, code: id, buyerOrgId: 'covered', buyerOrgName: '覆盖机构', endClientId: 'client', endClientName: '客户',
    source: 'external', direction: 'buy', issuerOrgId: 'issuer', issuerName: '发行商',
    custodianOrgId: 'custodian', custodianName: '托管行', productCode: 'FCN', productName: '票据',
    currency: 'USD', notional: 1, uf: 0.5, ibRebateBps: 50, clientPrice: 1, nakedPrice: 1,
    grossMargin: 0.5, approvalRequired: false, solveKey: 'couponPA', terms: {},
    status: 'confirmed', createdAt: '2026-11-11T12:00:00Z', tradeDate: '2026-03-01', seq: 100,
    ...values,
  };
}

describe('分销收入台账（PostgreSQL）', () => {
  let app: INestApplication | undefined;
  let root: PrismaClient | undefined;
  let prisma: PrismaService | undefined;
  let createdSchema = false;
  const schemaName = `finance_${randomBytes(8).toString('hex')}`;
  const schema = Prisma.raw(`"${schemaName}"`);

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL || 'postgresql://localhost/missing_url');
    if (!decodeURIComponent(url.pathname).endsWith('_test')) {
      throw new Error('收入台账测试必须连接独立的 *_test 数据库');
    }

    // 使用同一测试库里的独立 schema，防止与全量 API 回归的重置动作互相干扰。
    root = new PrismaClient({datasourceUrl: url.href});
    const sourceSchema = url.searchParams.get('schema') || 'public';
    const source = Prisma.raw(`"${sourceSchema.replaceAll('"', '""')}"."TradeOrder"`);
    await root.$executeRaw`CREATE SCHEMA ${schema}`;
    createdSchema = true;
    await root.$executeRaw`CREATE TABLE ${schema}."TradeOrder" (LIKE ${source} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES)`;
    url.searchParams.set('schema', schemaName);
    prisma = new PrismaService({datasourceUrl: url.href});

    const moduleRef = await Test.createTestingModule({
      controllers: [FinanceController],
      providers: [
        FinanceService,
        {provide: PrismaService, useValue: prisma},
        {provide: AuthService, useValue: {
          resolveAccessSession: (token: string) => users[token] ? {user: users[token], sessionId: token} : null,
        }},
        {provide: APP_GUARD, useClass: JwtAuthGuard},
        {provide: APP_GUARD, useClass: PermissionsGuard},
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    await prisma.tradeOrder.createMany({
      data: [
        ...Array.from({length: 202}, (_, index) => order(`ledger-${String(index).padStart(3, '0')}`)),
        order('legacy-null', {
          status: 'ts_confirmed', tradeDate: null, createdAt: '2026-02-20T23:59:59Z', notional: 1000.25, uf: 1.25, ibRebateBps: 25,
        }),
        order('legacy-empty', {status: 'settled', tradeDate: '', createdAt: '2026-02-21 08:00', uf: -0.5, ibRebateBps: 0}),
        order('eur-large', {currency: 'EUR', notional: 9007199254740991, uf: 100, ibRebateBps: 0, status: 'settled'}),
        order('eur-small', {currency: 'eur', notional: 0.09, uf: 100, ibRebateBps: 0, status: 'ts_confirmed', parentOrderId: 'split-parent'}),
        order('outside', {buyerOrgId: 'outside', buyerOrgName: '未覆盖机构', currency: 'CHF', notional: 800, tradeDate: '2026-04-10'}),
        order('split-parent', {notional: 777, isSplitParent: true}),
        order('unwind', {notional: 777, direction: 'unwind'}),
        order('other-direction', {notional: 777, direction: 'sell'}),
        order('cancelled', {notional: 777, status: 'cancelled'}),
        order('pending', {notional: 777, status: 'pending_last_look'}),
      ],
    });
  });

  afterAll(async () => {
    try {
      await app?.close();
      await prisma?.$disconnect();
      if (createdSchema && root) await root.$executeRaw`DROP SCHEMA ${schema} CASCADE`;
    } finally {
      await root?.$disconnect();
    }
  });

  function get(token?: string) {
    const req = request(app!.getHttpServer()).get('/api/finance/revenue');
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  }

  it('要求有效登录、分销台身份、财务权限和内部价权限', async () => {
    await get().expect(401);
    for (const token of ['noPermission', 'noInternalPrice', 'buyer', 'issuer']) {
      await get(token).expect(403);
    }
    await get('full').expect(200);
  });

  it('从数据库跨 200 笔稳定翻页，各页返回同一组全量币种汇总', async () => {
    const first = await get('scoped').query({pageSize: 500, currency: 'usd'}).expect(200);
    const second = await get('scoped').query({page: 2, pageSize: 200, currency: 'USD'}).expect(200);
    expect(first.body).toMatchObject({page: 1, pageSize: 200, total: 204, totalPages: 2});
    expect(second.body).toMatchObject({page: 2, pageSize: 200, total: 204, totalPages: 2});
    expect(first.body.items).toHaveLength(200);
    expect(first.body.items[0].id).toBe('ledger-201');
    expect(first.body.items[199].id).toBe('ledger-002');
    expect(second.body.items.map((row: {id: string}) => row.id)).toEqual([
      'ledger-001', 'ledger-000', 'legacy-empty', 'legacy-null',
    ]);
    expect(first.body.totalsByCurrency).toEqual([
      {currency: 'USD', count: 204, notional: '1203.25', ufAmount: '14.52', ibRebateAmount: '4.52', netDeskRevenue: '10.00'},
    ]);
    expect(second.body.totalsByCurrency).toEqual(first.body.totalsByCurrency);
    expect(first.body.items[0]).toEqual({
      id: 'ledger-201', code: 'ledger-201', tradeDate: '2026-03-01', buyerOrgName: '覆盖机构', endClientName: '客户',
      productName: '票据', currency: 'USD', notional: '1', uf: '0.5', ibRebateBps: 50,
      ufAmount: '0.01', ibRebateAmount: '0.01', netDeskRevenue: '0.00',
    });
    expect(second.body.items[2].ufAmount).toBe('0.00');
    const beyond = await get('scoped').query({page: 3, pageSize: 200, currency: 'USD'}).expect(200);
    expect(beyond.body).toMatchObject({items: [], total: 204, totalsByCurrency: first.body.totalsByCurrency});
  });

  it('按覆盖机构同时限制明细及汇总，并精确传输超安全整数的分币结果', async () => {
    const all = await get('full').query({pageSize: 1}).expect(200);
    const scoped = await get('scoped').query({pageSize: 1}).expect(200);
    expect(all.body.items[0].id).toBe('outside');
    expect(all.body.total).toBe(207);
    expect(all.body.totalsByCurrency.map((row: {currency: string}) => row.currency)).toEqual(['CHF', 'EUR', 'USD']);
    expect(scoped.body.total).toBe(206);
    expect(scoped.body.totalsByCurrency[0]).toEqual({
      currency: 'EUR', count: 2, notional: '9007199254740991.09', ufAmount: '9007199254740991.09',
      ibRebateAmount: '0.00', netDeskRevenue: '9007199254740991.09',
    });
    const empty = await get('empty').expect(200);
    expect(empty.body).toMatchObject({total: 0, items: [], totalsByCurrency: [], totalPages: 1});
  });

  it('日期按首选成交日或旧记录日期筛选，关键字按字面匹配', async () => {
    const legacy = await get('scoped').query({dateFrom: '2026-02-20', dateTo: '2026-02-21', keyword: 'LEGACY'}).expect(200);
    expect(legacy.body.items.map((row: {tradeDate: string}) => row.tradeDate)).toEqual(['2026-02-21', '2026-02-20']);
    expect(legacy.body.items[1]).toMatchObject({ufAmount: '12.50', ibRebateAmount: '2.50', netDeskRevenue: '10.00'});
    expect(legacy.body.totalsByCurrency).toEqual([
      {currency: 'USD', count: 2, notional: '1001.25', ufAmount: '12.50', ibRebateAmount: '2.50', netDeskRevenue: '10.00'},
    ]);
    const creatorDate = await get('scoped').query({dateFrom: '2026-11-11', dateTo: '2026-11-11'}).expect(200);
    expect(creatorDate.body.total).toBe(0);
    const literal = await get('scoped').query({keyword: '%'}).expect(200);
    expect(literal.body.total).toBe(0);
    const ts = await get('scoped').query({status: 'ts_confirmed', currency: 'USD'}).expect(200);
    expect(ts.body.items.map((row: {id: string}) => row.id)).toEqual(['legacy-null']);
    expect(ts.body.totalsByCurrency[0].count).toBe(1);
    await get('scoped').query({status: 'cancelled'}).expect(400);
  });

  it.each([
    'page=0', 'page=1.5', 'page=1&page=2', 'pageSize=0', 'dateFrom=2025-02-29',
    'dateFrom=2026-03-01&dateTo=2026-02-28', 'currency=USDx',
  ])('拒绝无效筛选 %s', async (query) => {
    await get('scoped').query(query).expect(400);
  });
});
