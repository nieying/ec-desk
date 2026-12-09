import 'reflect-metadata';
import {INestApplication} from '@nestjs/common';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {createHash} from 'node:crypto';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {AppModule} from './app.module';
import {AuditService} from './common/audit.service';
import {buildSessionFromUser} from './common/session';
import {EventsService} from './infra/events.service';
import {PrismaService} from './infra/prisma.service';
import {workspaceKeys} from './infra/workspace-revisions';
import {AuthService} from './modules/auth/auth.service';
import {generateTotpCode} from './modules/auth/crypto.util';
import {ExportService} from './modules/export/export.service';
import {DEFAULT_SEED_PASSWORD, SeedService} from './modules/system/seed.service';
import {EventsController} from './modules/system/events.controller';

describe('S&P 生产认证、TOTP 2FA、多岗位 RBAC 与三边隔离 (PostgreSQL E2E)', () => {
  let app: INestApplication;
  let seed: SeedService;

  async function loginAs(email: string, password = DEFAULT_SEED_PASSWORD) {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({email, password})
      .expect(201);
    expect(res.body.status).toBe('authenticated');
    const cookies = res.headers['set-cookie'] as string[] | undefined;
    return {
      token: res.body.accessToken as string,
      user: res.body.user,
      cookie: cookies?.[0] || '',
    };
  }

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL || '';
    if (!dbUrl.includes('_test')) {
      throw new Error(`安全拦截：E2E 测试严禁连接非测试数据库 (${dbUrl})`);
    }
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();

    seed = app.get(SeedService);
    await seed.resetDatabase();
  });

  afterAll(async () => {
    await seed.resetDatabase();
    await app.close();
  });

  it('工作台票据跨实例一次性兑换；询价回滚无信号，回价只触达实际参与方', async () => {
    const desk = await loginAs('admin@easyconnect.io');
    const buyer = await loginAs('admin@helvetia-eam.ch');
    const issuer = await loginAs('quoter@jpmorgan.com');
    const prisma = app.get(PrismaService);
    const audit = app.get(AuditService);
    const instanceA = app.get(EventsService);
    const instanceB = new EventsService(prisma);
    const controllerB = new EventsController(instanceB, app.get(AuthService));
    const ticketFor = async (token: string) => {
      const {body} = await request(app.getHttpServer()).post('/api/events/ticket')
        .set('Authorization', `Bearer ${token}`).expect(201);
      return body.ticket as string;
    };
    const raceTicket = await ticketFor(desk.token);
    const race = await Promise.all([instanceA.consumeTicket(raceTicket), instanceB.consumeTicket(raceTicket)]);
    expect(race.filter(Boolean)).toHaveLength(1);
    const expired = await ticketFor(desk.token);
    await prisma.workspaceTicket.update({
      where: {hash: createHash('sha256').update(expired).digest('hex')},
      data: {expiresAt: new Date(0)},
    });
    await expect(controllerB.stream(expired)).rejects.toMatchObject({status: 401});
    const revoked = await loginAs('admin@easyconnect.io');
    const revokedTicket = await ticketFor(revoked.token);
    await request(app.getHttpServer()).post('/api/auth/logout').set('Cookie', revoked.cookie).expect(201);
    await expect(controllerB.stream(revokedTicket)).rejects.toMatchObject({status: 401});

    const {id: _id, code: _code, seq: _seq, ...template} = await prisma.rfqRequest.findUniqueOrThrow({where: {id: 'rfq-101'}});
    const rfqId = 'rfq-stage3-signal-test';
    const quoteId = 'quote-stage3-signal-test';
    await prisma.rfqRequest.create({data: {
      ...template, id: rfqId, code: 'RFQ-STAGE3-SIGNAL', buyerOrgId: buyer.user.orgId,
      releasedQuoteId: null, status: 'inquiring', issuerQuotes: {create: {
        id: quoteId, issuerOrgId: issuer.user.orgId, issuerName: issuer.user.orgName, status: 'pending', updatedAt: '2026-01-01',
      }},
    }});

    const deskEvents = vi.fn();
    const buyerEvents = vi.fn();
    const issuerEvents = vi.fn();
    const unrelated = vi.fn();
    const otherAdvisor = vi.fn();
    try {
      (await controllerB.stream(await ticketFor(desk.token))).subscribe(deskEvents);
      (await controllerB.stream(await ticketFor(buyer.token))).subscribe(buyerEvents);
      (await controllerB.stream(await ticketFor(issuer.token))).subscribe(issuerEvents);
      const foreign = workspaceKeys({...buyer.user, orgId: 'other-org'});
      const otherClient = workspaceKeys({...buyer.user, linkedEndClientId: 'unrelated-client'});
      instanceB.subscribe(foreign, async () => foreign).subscribe(unrelated);
      instanceB.subscribe(otherClient, async () => otherClient).subscribe(otherAdvisor);
      // 确认两个实例的订阅基线就绪，再开始写入。
      await vi.waitFor(() => {
        for (const mock of [deskEvents, buyerEvents, issuerEvents, unrelated, otherAdvisor]) expect(mock).toHaveBeenCalledOnce();
      }, {timeout: 3000});
      const before = await prisma.workspaceRevision.findMany({orderBy: {key: 'asc'}});
      await expect(prisma.$transaction(async tx => {
        await tx.rfqRequest.update({where: {id: rfqId}, data: {status: 'released'}});
        await audit.record(tx, buildSessionFromUser(desk.user), 'RFQ_RELEASE', 'rfq', rfqId, '必须回滚');
        throw new Error('forced rollback');
      })).rejects.toThrow('forced rollback');
      expect(await prisma.workspaceRevision.findMany({orderBy: {key: 'asc'}})).toEqual(before);
      expect(await prisma.auditLog.count({where: {targetId: rfqId}})).toBe(0);
      expect((await prisma.rfqRequest.findUniqueOrThrow({where: {id: rfqId}})).status).toBe('inquiring');

      await prisma.$transaction(async tx => {
        await tx.issuerQuote.update({where: {id: quoteId}, data: {status: 'quoted', nakedValue: 9}});
        await audit.record(tx, buildSessionFromUser(issuer.user), 'ISSUER_REPLY', 'issuer_quote', quoteId, 'internal');
      });
      await vi.waitFor(() => {
        for (const mock of [deskEvents, issuerEvents]) {
          expect(mock).toHaveBeenNthCalledWith(2, {data: {type: 'workspace.changed', domains: ['rfq']}});
        }
      }, {timeout: 3000});
      expect(buyerEvents).toHaveBeenCalledOnce();
      await prisma.$transaction(async tx => {
        await tx.rfqRequest.update({where: {id: rfqId}, data: {status: 'released', releasedQuoteId: quoteId}});
        await tx.issuerQuote.update({where: {id: quoteId}, data: {status: 'released', clientPrice: 8}});
        await audit.record(tx, buildSessionFromUser(desk.user), 'RFQ_RELEASE', 'rfq', rfqId, 'client price ready');
      });
      await vi.waitFor(() => {
        expect(buyerEvents).toHaveBeenNthCalledWith(2, {data: {type: 'workspace.changed', domains: ['rfq']}});
      }, {timeout: 3000});
      expect(unrelated).toHaveBeenCalledOnce();
      expect(otherAdvisor).toHaveBeenCalledOnce();
    } finally {
      instanceB.onModuleDestroy();
      await prisma.rfqRequest.delete({where: {id: rfqId}});
    }
  }, 15_000);

  it('并发批准同一跟单申请只创建一笔有审计记录的订单', async () => {
    const desk = await loginAs('admin@easyconnect.io');
    const prisma = app.get(PrismaService);
    const {id: _id, code: _code, seq: _seq, ...template} =
      await prisma.marketplaceListing.findUniqueOrThrow({where: {id: 'lst-201'}});
    const listingId = 'listing-stage3-race';
    const joinId = 'join-stage3-race';
    await prisma.marketplaceListing.create({data: {
      ...template, id: listingId, code: 'MKT-STAGE3-RACE', status: 'active', joins: {create: {
        id: joinId, buyerOrgId: 'org-eam-1', buyerOrgName: 'Helvetia EAM', endClientId: 'ec-1',
        amount: 200_000, units: 2, lockedNotePrice: 99, status: 'pending', createdAt: template.createdAt,
      }},
    }});
    try {
      const approve = () => request(app.getHttpServer())
        .post(`/api/listings/${listingId}/joins/${joinId}/review`)
        .set('Authorization', `Bearer ${desk.token}`).send({decision: 'accept'});
      const responses = await Promise.all([approve(), approve()]);
      expect(responses.filter(r => r.status === 201)).toHaveLength(1);
      expect([400, 409]).toContain(responses.find(r => r.status !== 201)?.status);
      const orders = await prisma.tradeOrder.findMany({where: {listingId}});
      expect(orders).toHaveLength(1);
      expect((await prisma.joinOrder.findUniqueOrThrow({where: {id: joinId}})).orderId).toBe(orders[0].id);
      expect(await prisma.auditLog.count({where: {action: 'ORDER_CREATE_MARKETPLACE', targetId: orders[0].id}})).toBe(1);
    } finally {
      await prisma.tradeOrder.deleteMany({where: {listingId}});
      await prisma.marketplaceListing.delete({where: {id: listingId}});
    }
  });

  it('询价在可见全集内分页和检索，超过旧 5000 条窗口仍可查到历史记录', async () => {
    const desk = await loginAs('admin@easyconnect.io');
    const buyer = await loginAs('admin@helvetia-eam.ch');
    const advisor = await loginAs('alice.pm@helvetia-eam.ch');
    const issuer = await loginAs('quoter@jpmorgan.com');
    const prisma = app.get(PrismaService);
    const prefix = 'stage3-rfq-ledger-';
    const {id: _id, code: _code, seq: _seq, ...template} =
      await prisma.rfqRequest.findUniqueOrThrow({where: {id: 'rfq-101'}});
    const old = {
      ...template, id: `${prefix}old`, code: 'RFQ-STAGE3-OLD', buyerOrgId: buyer.user.orgId,
      endClientId: 'ec-1', endClientName: 'CustomerOnly-Stage3', discloseEndClient: false, releasedQuoteId: null,
      underlying: null, terms: {underlying: 'OlderSymbol.XY'}, status: 'released', createdAt: '2021-08-03 15:10',
    };
    const get = (token: string, filters: Record<string, string | number>) => request(app.getHttpServer())
      .get('/api/rfqs').set('Authorization', `Bearer ${token}`).query(filters).expect(200);
    const initial = await get(desk.token, {pageSize: 1});
    try {
      await prisma.rfqRequest.create({data: {...old, issuerQuotes: {create: [
        {id: `${prefix}jpm`, issuerOrgId: issuer.user.orgId, issuerName: 'OwnBank-Stage3', status: 'quoted', updatedAt: '2021-08-03'},
        {id: `${prefix}other`, issuerOrgId: 'org-gs', issuerName: 'Competitor-Stage3', status: 'quoted', updatedAt: '2021-08-03'},
      ]}}});
      for (let i = 0; i < 5001; i += 250) {
        await prisma.rfqRequest.createMany({data: Array.from({length: Math.min(250, 5001 - i)}, (_, j) => ({
          ...old, id: `${prefix}${i + j}`, code: `RFQ-STAGE3-NEW-${i + j}`, buyerOrgId: 'org-pb-2',
          underlying: 'NEW.XY', terms: {underlying: 'NEW.XY'}, status: 'submitted',
        }))});
      }

      const prefiltered = await get(desk.token, {keyword: 'oldERsymbol.xy', status: 'released', dateTo: '2021-08-03', pageSize: 1});
      expect(prefiltered.body.items.map((row: {id: string}) => row.id)).toEqual([old.id]);
      expect(prefiltered.body.total).toBe(1);
      expect(prefiltered.body.stats.total).toBe(initial.body.stats.total + 5002);
      expect(prefiltered.body.stats.submitted).toBe(initial.body.stats.submitted + 5001);
      expect(prefiltered.body.stats.released).toBe(initial.body.stats.released + 1);
      expect(prefiltered.body.stats).toEqual(expect.objectContaining({
        inquiring: expect.any(Number), expired: expect.any(Number), closed: expect.any(Number),
      }));
      const unfiltered = await get(desk.token, {page: 2, pageSize: 1});
      expect(unfiltered.body.items[0].code).toBe('RFQ-STAGE3-NEW-4999');
      expect(unfiltered.body.stats).toEqual(prefiltered.body.stats);
      const covered = await app.get(ExportService).queryRfqs(buildSessionFromUser({
        ...desk.user, dataScope: 'covered_orgs', coveredOrgIds: [buyer.user.orgId],
      }), {keyword: 'NEW.XY'});
      expect(covered.total).toBe(0);
      expect(covered.stats.total).toBeLessThan(prefiltered.body.stats.total);
      const emptyScope = await app.get(ExportService).queryRfqs(buildSessionFromUser({
        ...desk.user, dataScope: 'covered_orgs', coveredOrgIds: [],
      }), {});
      expect(emptyScope).toMatchObject({items: [], total: 0, page: 1, stats: {total: 0}});
      const linked = (linkedEndClientId: string) => app.get(ExportService).queryRfqs(buildSessionFromUser({
        ...buyer.user, linkedEndClientId,
      }), {keyword: 'OlderSymbol.XY', page: 100, pageSize: 1});
      expect(await linked('ec-1')).toMatchObject({items: [{id: old.id}], total: 1, page: 1});
      expect(await linked('different-client')).toMatchObject({items: [], total: 0, page: 1});
      expect((await get(buyer.token, {keyword: 'NEW.XY'})).body.total).toBe(0);
      expect((await get(advisor.token, {keyword: 'OlderSymbol.XY'})).body.total).toBe(1);
      const ownerRows = [
        {endClientId: '', createdByUserId: advisor.user.id},
        {endClientId: '', createdByUserId: buyer.user.id},
        {endClientId: '', createdByUserId: null},
        {endClientId: 'ec-2', createdByUserId: advisor.user.id},
      ];
      await prisma.rfqRequest.createMany({data: ownerRows.map((row, i) => ({
        ...old, ...row, id: `${prefix}owner-${i}`, code: `RFQ-STAGE3-OWNER-${i}`,
      }))});
      expect((await get(advisor.token, {keyword: 'RFQ-STAGE3-OWNER'})).body.items.map((row: {id: string}) => row.id))
        .toEqual([`${prefix}owner-2`, `${prefix}owner-0`]);
      expect((await get(buyer.token, {keyword: 'RFQ-STAGE3-OWNER'})).body.total).toBe(4);
      expect((await get(issuer.token, {keyword: 'RFQ-STAGE3-OWNER'})).body.total).toBe(0);
      await prisma.rfqRequest.deleteMany({where: {id: {startsWith: `${prefix}owner-`}}});
      for (const [token, keyword] of [[buyer.token, 'OwnBank-Stage3'], [issuer.token, 'CustomerOnly-Stage3'], [issuer.token, 'Competitor-Stage3']]) {
        expect((await get(token, {keyword})).body.total).toBe(0);
      }
      expect((await get(issuer.token, {keyword: 'ownbank-stage3'})).body.items[0].issuerQuotes).toHaveLength(1);
      expect((await get(buyer.token, {keyword: 'OlderSymbol.XY', onlyQuotable: 'true'})).body.total).toBe(0);
      await prisma.issuerQuote.update({where: {id: `${prefix}jpm`}, data: {status: 'released', clientPrice: null}});
      expect((await get(buyer.token, {keyword: 'OwnBank-Stage3'})).body.total).toBe(0);
      await prisma.$executeRaw`UPDATE "IssuerQuote" SET "clientPrice" = 'NaN'::float8 WHERE id = ${`${prefix}jpm`}`;
      expect((await get(buyer.token, {keyword: 'OlderSymbol.XY', onlyQuotable: 'true'})).body.total).toBe(0);
      expect((await get(buyer.token, {keyword: 'OlderSymbol.XY'})).body.items[0].issuerQuotes).toHaveLength(0);
      await prisma.issuerQuote.update({where: {id: `${prefix}jpm`}, data: {status: 'released', clientPrice: 0}});
      const valid = await get(buyer.token, {keyword: 'OwnBank-Stage3', onlyQuotable: 'true'});
      expect(valid.body.total).toBe(1);
      expect(valid.body.items[0].issuerQuotes).toEqual([expect.objectContaining({clientPrice: 0})]);
      await request(app.getHttpServer()).get('/api/rfqs').set('Authorization', `Bearer ${desk.token}`)
        .query({dateTo: '2021-02-30'}).expect(400);
      const download = (filters?: {keyword: string}, ids?: string[], token = desk.token) => request(app.getHttpServer()).post('/api/exports/download')
        .set('Authorization', `Bearer ${token}`)
        .send({module: 'rfq', format: 'csv', columns: [{key: 'code', label: '询价编号'}], filters, ids});
      await download({keyword: 'OlderSymbol.XY'}).expect(201).expect('X-Export-Row-Count', '1');
      await download(undefined, [old.id, `${prefix}0`], buyer.token).expect(201).expect('X-Export-Row-Count', '1');
      await download(undefined, []).expect(201).expect('X-Export-Row-Count', '0');
      await download().expect(400);
    } finally {
      await prisma.rfqRequest.deleteMany({where: {id: {startsWith: prefix}}});
    }
  }, 15_000);

  it('未登录访问受保护接口返回 401，且伪造 x-ec-side Header 完全无效', async () => {
    // 公开健康检查放行
    const health = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(health.body.ok).toBe(true);

    // 即使伪造旧 Demo Header 也直接 401
    await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('x-ec-side', 'desk')
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/rfqs/rfq-101/release')
      .set('x-ec-side', 'desk')
      .send({quoteId: 'iq-101-jpm', ufPercent: 1.0})
      .expect(401);
  });

  it('连续 5 次错密码触发账号锁定，以及管理员开户 -> 首次登录改密 -> TOTP 2FA 完整流程', async () => {
    const admin = await loginAs('admin@easyconnect.io');

    // 1. 管理员开户（纯管理员开户制）
    const createRes = await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        email: 'new.trader@easyconnect.io',
        displayName: 'New Trader',
        orgId: 'org-desk',
        roleCode: 'desk_trader',
      })
      .expect(201);
    const tempPassword = createRes.body.tempPassword as string;
    const newUserId = createRes.body.user.id as string;
    expect(tempPassword).toBeTruthy();
    expect(createRes.body.user.mustChangePassword).toBe(true);

    // 2. 连续输错 5 次密码触发锁定
    for (let i = 0; i < 4; i++) {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({email: 'new.trader@easyconnect.io', password: 'WrongPassword99'})
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({email: 'new.trader@easyconnect.io', password: 'WrongPassword99'})
      .expect(403);

    // 3. 管理员重置密码解锁并拿新临时密码
    const resetRes = await request(app.getHttpServer())
      .post(`/api/users/${newUserId}/reset-password`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(201);
    const resetPwd = resetRes.body.tempPassword as string;

    // 4. 登录 -> 改密 -> 绑定 TOTP 2FA
    const firstLogin = await loginAs('new.trader@easyconnect.io', resetPwd);
    expect(firstLogin.user.mustChangePassword).toBe(true);

    const changeRes = await request(app.getHttpServer())
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${firstLogin.token}`)
      .send({oldPassword: resetPwd, newPassword: 'MyNewPassword#2026'})
      .expect(201);
    expect(changeRes.body.user.mustChangePassword).toBe(false);

    const setup2fa = await request(app.getHttpServer())
      .post('/api/auth/2fa/setup')
      .set('Authorization', `Bearer ${firstLogin.token}`)
      .expect(201);
    const secret = setup2fa.body.secret as string;
    expect(setup2fa.body.otpauthUrl).toContain('otpauth://totp/');

    const validCode = generateTotpCode(secret);
    await request(app.getHttpServer())
      .post('/api/auth/2fa/enable')
      .set('Authorization', `Bearer ${firstLogin.token}`)
      .send({code: validCode})
      .expect(201);

    // 5. 重新登录：触发 totp_required -> 错码拒绝 -> 正确码登录成功
    const challengeRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({email: 'new.trader@easyconnect.io', password: 'MyNewPassword#2026'})
      .expect(201);
    expect(challengeRes.body.status).toBe('totp_required');
    expect(challengeRes.body.accessToken).toBeUndefined();
    const challengeToken = challengeRes.body.challengeToken as string;

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({email: 'new.trader@easyconnect.io', challengeToken, totpCode: '000000'})
      .expect(401);

    const verifiedLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({email: 'new.trader@easyconnect.io', challengeToken, totpCode: generateTotpCode(secret)})
      .expect(201);
    expect(verifiedLogin.body.status).toBe('authenticated');
    const activeToken = verifiedLogin.body.accessToken as string;
    const activeCookie = (verifiedLogin.headers['set-cookie'] as string[])[0];

    // 6. 管理员停用该账号 -> 原 Access Token 和 Refresh Cookie 秒级失效
    await request(app.getHttpServer())
      .patch(`/api/users/${newUserId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({status: 'disabled'})
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${activeToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', activeCookie)
      .expect(401);
  });

  it('4 角色极简版行级与权限边界隔离：投顾仅见名下客户、无内部价与管理权；交易台无开户/财务权；发行商不见竞对与未披露客户', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const trader = await loginAs('trader@easyconnect.io');
    const admin = await loginAs('admin@easyconnect.io');
    const jpm = await loginAs('quoter@jpmorgan.com');

    // 1. 角色列表为 6 个标准 SaaS 业务岗位（含买方机构管理员与终端客户自主下单）
    const rolesRes = await request(app.getHttpServer())
      .get('/api/roles')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(rolesRes.body.map((r: {code: string}) => r.code).sort()).toEqual([
      'buyer_admin',
      'buyer_advisor',
      'buyer_end_client',
      'desk_admin',
      'desk_trader',
      'issuer_quoter',
    ]);

    // 2. Alice (buyer_advisor, dataScope=self) 只看到 ec-1，看不到同事 Ben 的 ec-2，且无内部裸价/UF
    const aliceBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    expect(aliceBoot.body.endClients.map((c: {id: string}) => c.id)).toEqual(['ec-1']);
    expect(aliceBoot.body.rfqs.some((r: {endClientId: string}) => r.endClientId === 'ec-2')).toBe(false);
    const aliceRfq101 = aliceBoot.body.rfqs.find((r: {id: string}) => r.id === 'rfq-101');
    if (aliceRfq101?.issuerQuotes?.[0]) {
      expect(aliceRfq101.issuerQuotes[0].nakedValue).toBeUndefined();
      expect(aliceRfq101.issuerQuotes[0].uf).toBeUndefined();
    }

    // Alice 越权帮同事客户 ec-2 提询价 -> 403
    await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        endClientId: 'ec-2',
        discloseEndClient: false,
        productId: 'prod-FCN',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        notional: 500_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US', tenor: '6'},
      })
      .expect(403);

    // Alice 无权开通产品白名单 / 创建用户 -> 403
    await request(app.getHttpServer())
      .post('/api/orgs/org-eam-1/toggle-product')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({productCode: 'SHARKFIN'})
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        email: 'hack@helvetia-eam.ch',
        displayName: 'Hack User',
        orgId: 'org-eam-1',
        roleCode: 'buyer_advisor',
      })
      .expect(403);

    // 3. 分销台交易台可见内部价，但无权开户、改白名单或重置库 -> 403
    const traderBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${trader.token}`)
      .expect(200);
    expect(traderBoot.body.orders[0].uf).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${trader.token}`)
      .send({
        email: 'unauth@easyconnect.io',
        displayName: 'Unauth',
        orgId: 'org-desk',
        roleCode: 'desk_trader',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/orgs/org-eam-1/toggle-product')
      .set('Authorization', `Bearer ${trader.token}`)
      .send({productCode: 'SHARKFIN'})
      .expect(403);

    // 4. 发行商不可释放对客报价、不可查审计日志 -> 403
    await request(app.getHttpServer())
      .post('/api/rfqs/rfq-101/release')
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({quoteId: 'iq-101-jpm', ufPercent: 1.0})
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/audit-logs?limit=10')
      .set('Authorization', `Bearer ${jpm.token}`)
      .expect(403);
  });

  it('4 角色极简版跑通全业务闭环：买方投顾询价 -> 交易台拆单 -> 发行商回价 -> 交易台加UF释放 -> 投顾下单 -> 管理员审批 -> 发行商Last Look/赋ISIN起息/敲出观察', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const trader = await loginAs('trader@easyconnect.io');
    const admin = await loginAs('admin@easyconnect.io');
    const jpm = await loginAs('quoter@jpmorgan.com');

    // 1. 买方投顾 Alice 发起 1.2M USD FCN 询价
    const createRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        endClientId: 'ec-1',
        discloseEndClient: false,
        productId: 'prod-FCN',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        notional: 1_200_000,
        currency: 'USD',
        terms: {underlying: 'NVDA, MSFT', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70', notePrice: '99'},
      })
      .expect(201);
    const rfqId = createRes.body.id as string;

    // 2. 分销台交易台拆发给两家发行商
    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/dispatch`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({issuerOrgIds: ['org-jpm', 'org-gs'], discloseEndClient: false})
      .expect(201);

    // 3. JPM 发行商查看收件箱（隐去终端客户、仅见本行）并回传裸价 15.0%
    const quoterBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${jpm.token}`)
      .expect(200);
    const jpmRfq = quoterBoot.body.rfqs.find((r: {id: string}) => r.id === rfqId);
    expect(jpmRfq.endClientName).toBe('（未披露终端客户）');
    // Helvetia EAM 同时绑定平台合约与自有合约（均含 JPM），JPM 仅见本行通道、严禁看到竞对 GS
    expect(jpmRfq.issuerQuotes.length).toBeGreaterThanOrEqual(1);
    expect(jpmRfq.issuerQuotes.every((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-jpm')).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/reply`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({
        issuerOrgId: 'org-jpm',
        quoteId: jpmRfq.issuerQuotes[0].id,
        action: 'quote',
        nakedValue: 15.0,
        validUntil: '2026-12-01 18:00',
      })
      .expect(201);

    // 4. 分销台交易台加 1.5% UF 释放对客价 12.0%
    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/release`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: jpmRfq.issuerQuotes[0].id, ufPercent: 1.5})
      .expect(201);

    // 5. Alice 下单（1.2M 触发审批）-> Alice 无审批权(403) -> 平台管理员兜底审批通过
    const orderRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({rfqId})
      .expect(201);
    const orderId = orderRes.body.id as string;
    expect(orderRes.body.status).toBe('pending_approval');

    await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/approve`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({approved: true})
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/approve`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({approved: true})
      .expect(201);

    // 6. JPM 发行商统一完成 Last Look 确认 -> 赋 ISIN 起息 -> 计算代理敲出观察
    await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/last-look`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({action: 'confirm'})
      .expect(201);

    const posRes = await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/settle`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({isin: 'XS2900999888', valoren: '13999888'})
      .expect(201);
    const posId = posRes.body.id as string;
    expect(posRes.body.isin).toBe('XS2900999888');
    expect(posRes.body.buyerOrgName).toBe('（保密）');

    const obsRes = await request(app.getHttpServer())
      .post(`/api/positions/${posId}/observe`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({observedPricePct: 103, date: '2027-01-01'})
      .expect(201);
    expect(obsRes.body.status).toBe('knocked_out');

    // 7. 平台管理员可在审计日志中追溯全链路个人操作记录
    const logs = await request(app.getHttpServer())
      .get('/api/audit-logs?limit=20')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(logs.body.items.some((l: {action: string; actorEmail?: string}) => l.action === 'LIFECYCLE_OBS' && l.actorEmail === 'quoter@jpmorgan.com')).toBe(true);
  });

  it('每日报价下单投顾客户归属校验 & 线下补录客户机构一致性校验', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const trader = await loginAs('trader@easyconnect.io');

    const aliceBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    const publishedDaily = aliceBoot.body.dailyQuotes.find((d: {published: boolean}) => d.published);
    expect(publishedDaily).toBeTruthy();

    // Alice 越权用同事客户 ec-2 下每日报价单 -> 403
    await request(app.getHttpServer())
      .post('/api/orders/from-daily')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({dailyQuoteId: publishedDaily.id, endClientId: 'ec-2', notional: 500_000})
      .expect(403);

    // Alice 用自己客户 ec-1 下每日报价单 -> 201
    const dailyOrd = await request(app.getHttpServer())
      .post('/api/orders/from-daily')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({dailyQuoteId: publishedDaily.id, endClientId: 'ec-1', notional: 500_000})
      .expect(201);
    expect(dailyOrd.body.endClientId).toBe('ec-1');

    // 交易台线下补录时把 org-eam-1 的客户 ec-1 错配到 org-pb-2 -> 400
    await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${trader.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-pb-2',
        endClientId: 'ec-1',
        issuerOrgId: 'org-jpm',
        productCode: 'FCN',
        productName: 'FCN',
        underlying: 'NVDA.US',
        currency: 'USD',
        notional: 500_000,
        clientPrice: 99,
        nakedPrice: 97.8,
        uf: 1.2,
      })
      .expect(400);

    // 正确匹配买方与客户 -> 201
    const offlineOrd = await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${trader.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-eam-1',
        endClientId: 'ec-1',
        issuerOrgId: 'org-jpm',
        productCode: 'FCN',
        productName: 'FCN',
        underlying: 'NVDA.US',
        currency: 'USD',
        notional: 500_000,
        clientPrice: 99,
        nakedPrice: 97.8,
        uf: 1.2,
      })
      .expect(201);
    expect(offlineOrd.body.status).toBe('confirmed');
  });

  it('多报价同时释放 -> 买方挑选中意发行商、切换名下客户并调整金额下单（含模拟报价与撤回释放）', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const trader = await loginAs('trader@easyconnect.io');

    // 1. Alice 新建第二个名下客户，便于测试下单时切换终端客户
    const newClientRes = await request(app.getHttpServer())
      .post('/api/clients')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        buyerOrgId: 'org-eam-1',
        name: 'Zhou Private Trust',
        clientType: 'FamilyTrust',
        riskLevel: 'Growth',
        isPI: true,
        custodianOrgId: 'cus-ubs',
        custodianAccount: 'CH93-0023-9999-88',
        advisorName: 'Alice PM',
      })
      .expect(201);
    const secondClientId = newClientRes.body.id as string;

    // 2. Alice 发起询价
    const rfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        endClientId: 'ec-1',
        discloseEndClient: false,
        autoQuote: false,
        productId: 'prod-FCN',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        notional: 1_000_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70', notePrice: '99'},
      })
      .expect(201);
    const rfqId = rfqRes.body.id as string;

    // 3. 分销台一键模拟多家发行商自动报价（自动拆发 + 生成各行差异化内部裸价）
    const simRes = await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/simulate-quotes`)
      .set('Authorization', `Bearer ${trader.token}`)
      .expect(201);
    expect(simRes.body.issuerQuotes.length).toBeGreaterThanOrEqual(3);
    expect(simRes.body.issuerQuotes.every((q: {status: string; nakedValue: number}) => q.status === 'quoted' && q.nakedValue > 0)).toBe(true);

    // 4. 分销台同时把 JPM、GS、UBS 三家都加 UF 释放给买方，然后撤回 UBS
    const jpmQ = simRes.body.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-jpm');
    const gsQ = simRes.body.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-gs');
    const ubsQ = simRes.body.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-ubs');

    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/release`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: jpmQ.id, ufPercent: 1.0})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/release`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: gsQ.id, ufPercent: 1.0})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/release`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: ubsQ.id, ufPercent: 1.0})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/unrelease`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: ubsQ.id})
      .expect(201);

    // 5. Alice 视角同时看到 JPM 和 GS 两家已释放对客价（看不到被撤回的 UBS，也不含裸价/UF）
    const aliceBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    const buyerRfq = aliceBoot.body.rfqs.find((r: {id: string}) => r.id === rfqId);
    expect(buyerRfq.issuerQuotes.map((q: {issuerOrgId: string}) => q.issuerOrgId).sort()).toEqual(['org-gs', 'org-jpm']);
    expect(buyerRfq.issuerQuotes.every((q: {nakedValue?: number; uf?: number}) => q.nakedValue === undefined && q.uf === undefined)).toBe(true);

    // 6. 边界检验：试图选未释放的 UBS 下单 -> 400；试图替同事客户 ec-2 下单 -> 403
    await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({rfqId, quoteId: ubsQ.id, endClientId: secondClientId, notional: 600_000})
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({rfqId, quoteId: gsQ.id, endClientId: 'ec-2', notional: 600_000})
      .expect(403);

    // 7. Alice 选定 Goldman Sachs 报价，切换为新客户 Zhou Private Trust，调整金额为 600,000（低于 1M 免审批直通 Last Look）
    const orderRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({rfqId, quoteId: gsQ.id, endClientId: secondClientId, notional: 600_000})
      .expect(201);
    expect(orderRes.body.issuerOrgId).toBe('org-gs');
    expect(orderRes.body.endClientId).toBe(secondClientId);
    expect(orderRes.body.endClientName).toBe('Zhou Private Trust');
    expect(orderRes.body.notional).toBe(600_000);
    expect(orderRes.body.status).toBe('pending_last_look');
  });

  it('下单币种、按股票市场过滤下单方式、AQ 实物交割每日接股数与 VAN 实物总股数下单全链路', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const trader = await loginAs('trader@easyconnect.io');

    // 1. 港股 AQ 询价（0700.HK，实物交割）
    const aqRfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        endClientId: 'ec-1',
        discloseEndClient: false,
        productId: 'prod-AQ',
        productCode: 'AQ',
        productName: 'AQ',
        solveKey: 'strike',
        solveTitle: 'Strike',
        solveSuffix: '%',
        notional: 500,
        currency: 'HKD',
        terms: {
          underlying: '0700.HK',
          tenor: '12',
          ko: '105',
          settlementType: '1',
          normalLeveraged: 'Leveraged',
          leverage: '200',
          totalDays: '235',
          currency: 'HKD',
        },
      })
      .expect(201);
    const aqRfqId = aqRfqRes.body.id as string;

    const simAq = await request(app.getHttpServer())
      .post(`/api/rfqs/${aqRfqId}/simulate-quotes`)
      .set('Authorization', `Bearer ${trader.token}`)
      .expect(201);
    const jpmQuote = simAq.body.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-jpm');
    await request(app.getHttpServer())
      .post(`/api/rfqs/${aqRfqId}/release`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: jpmQuote.id, ufPercent: 0.5})
      .expect(201);

    // 2. 边界校验：港股 0700.HK 不支持 APOC -> 400
    await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        rfqId: aqRfqId,
        quoteId: jpmQuote.id,
        endClientId: 'ec-1',
        currency: 'HKD',
        orderType: 'APOC',
        settlementType: 'Physical',
        sharesPerDay: 500,
      })
      .expect(400);

    // 3. 边界校验：限价单不填 limitPrice -> 400
    await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        rfqId: aqRfqId,
        quoteId: jpmQuote.id,
        endClientId: 'ec-1',
        currency: 'HKD',
        orderType: 'LIMIT_PRICE',
        limitUnderlying: '0700.HK',
        settlementType: 'Physical',
        sharesPerDay: 500,
      })
      .expect(400);

    // 4. 港股 AQ 实物交割 + 限价（0700.HK @ 410 HKD）+ 500 股/日 正常下单
    const aqOrdRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        rfqId: aqRfqId,
        quoteId: jpmQuote.id,
        endClientId: 'ec-1',
        currency: 'HKD',
        orderType: 'LIMIT_PRICE',
        limitUnderlying: '0700.HK',
        limitPrice: 410,
        settlementType: 'Physical',
        sharesPerDay: 500,
        referenceSpotPrice: 400,
      })
      .expect(201);
    expect(aqOrdRes.body.currency).toBe('HKD');
    expect(aqOrdRes.body.orderType).toBe('LIMIT_PRICE');
    expect(aqOrdRes.body.limitUnderlying).toBe('0700.HK');
    expect(aqOrdRes.body.limitPrice).toBe(410);
    expect(aqOrdRes.body.limitCurrency).toBe('HKD');
    expect(aqOrdRes.body.settlementType).toBe('Physical');
    expect(aqOrdRes.body.quantityMode).toBe('shares_per_day');
    expect(aqOrdRes.body.sharesPerDay).toBe(500);
    expect(aqOrdRes.body.indicativeNotional).toBe(47_000_000);
    expect(aqOrdRes.body.maxNotional).toBeGreaterThan(47_000_000);

    // 5. 美股 VAN 询价 + 实物交割总接股数（2,000 股）+ 收盘价（MARKET_CLOSE）
    const vanRfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        endClientId: 'ec-1',
        discloseEndClient: false,
        productId: 'prod-VAN',
        productCode: 'VAN',
        productName: 'VAN',
        solveKey: 'offerPrice',
        solveTitle: 'Offer',
        solveSuffix: '%',
        notional: 2000,
        currency: 'USD',
        terms: {
          underlying: 'NVDA.US',
          tenor: '6',
          strike: '95',
          optionType: '0',
          exercise: '0',
          settlementType: '1',
          currency: 'USD',
        },
      })
      .expect(201);
    const vanRfqId = vanRfqRes.body.id as string;
    const simVan = await request(app.getHttpServer())
      .post(`/api/rfqs/${vanRfqId}/simulate-quotes`)
      .set('Authorization', `Bearer ${trader.token}`)
      .expect(201);
    const gsQuote = simVan.body.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-gs');
    await request(app.getHttpServer())
      .post(`/api/rfqs/${vanRfqId}/release`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: gsQuote.id, ufPercent: 0.8})
      .expect(201);

    const vanOrdRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        rfqId: vanRfqId,
        quoteId: gsQuote.id,
        endClientId: 'ec-1',
        currency: 'USD',
        orderType: 'MARKET_CLOSE',
        settlementType: 'Physical',
        totalShares: 2000,
        referenceSpotPrice: 140,
      })
      .expect(201);
    expect(vanOrdRes.body.orderType).toBe('MARKET_CLOSE');
    expect(vanOrdRes.body.settlementType).toBe('Physical');
    expect(vanOrdRes.body.quantityMode).toBe('total_shares');
    expect(vanOrdRes.body.totalShares).toBe(2000);
    // 2000 * 140 * 95% = 266,000 USD -> 免内部审批直通 Last Look
    expect(vanOrdRes.body.notional).toBe(266_000);
    expect(vanOrdRes.body.status).toBe('pending_last_look');
  });

  it('SaaS 多租户全闭环：平台创建机构与机构管理员 -> 机构管理员创建本机构用户并配置合约 -> 机构用户发起询价、Tap-on、下单与存续', async () => {
    const deskAdmin = await loginAs('admin@easyconnect.io');
    const deskTrader = await loginAs('trader@easyconnect.io');
    const jpm = await loginAs('quoter@jpmorgan.com');

    // 1. 平台端创建新买方机构，同时开通首任机构管理员（仅授权 FCN / ELN 与 JPM / GS；买方配置每日询价上限与单笔审批阈值，不设银行授信额度）
    const orgRes = await request(app.getHttpServer())
      .post('/api/orgs')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        name: 'Zurich Horizon EAM',
        roleType: 'buyer',
        buyerType: 'EAM',
        dailyRfqLimit: 1,
        approvalThresholdUsd: 800_000,
        contactEmail: 'ops@zurich-horizon.ch',
        allowedProducts: ['FCN', 'ELN'],
        allowedIssuers: ['org-jpm', 'org-gs'],
        initialAdmin: {
          displayName: 'Sophia OrgAdmin',
          email: 'admin@zurich-horizon.ch',
        },
      })
      .expect(201);
    const newOrgId = orgRes.body.org.id as string;
    const orgAdminTempPwd = orgRes.body.tempPassword as string;
    expect(orgRes.body.org.creditLimitUsd).toBeUndefined();
    expect(orgRes.body.org.dailyRfqLimit).toBe(1);
    expect(orgRes.body.org.approvalThresholdUsd).toBe(800_000);
    expect(orgRes.body.adminUser.roleCode).toBe('buyer_admin');
    expect(orgRes.body.adminUser.orgId).toBe(newOrgId);
    expect(orgAdminTempPwd).toBeTruthy();

    // 2. 新机构管理员首次登录并改密
    const orgAdminFirst = await loginAs('admin@zurich-horizon.ch', orgAdminTempPwd);
    await request(app.getHttpServer())
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${orgAdminFirst.token}`)
      .send({oldPassword: orgAdminTempPwd, newPassword: 'HorizonAdmin#2026'})
      .expect(201);
    const orgAdmin = await loginAs('admin@zurich-horizon.ch', 'HorizonAdmin#2026');

    // 3. 机构管理员防越权校验：不可跨机构创建用户、不可跨机构配合约、不可越权开启平台未授权产品/发行商
    await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${orgAdmin.token}`)
      .send({
        email: 'hacker@helvetia-eam.ch',
        displayName: 'Cross Org Hacker',
        orgId: 'org-eam-1',
        roleCode: 'buyer_advisor',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/contracts')
      .set('Authorization', `Bearer ${orgAdmin.token}`)
      .send({
        orgId: 'org-eam-1',
        name: '越权跨机构合约',
        mode: 'platform',
        issuerOrgIds: ['org-jpm'],
        productCodes: ['FCN'],
        defaultUfBps: 50,
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/contracts')
      .set('Authorization', `Bearer ${orgAdmin.token}`)
      .send({
        name: '越权产品合约',
        mode: 'own',
        issuerOrgIds: ['org-jpm'],
        productCodes: ['FCN', 'AQ'], // AQ 不在平台授予该机构的 allowedProducts 内
        defaultUfBps: 40,
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
      })
      .expect(400);

    // 4. 机构管理员为本机构配置 JPM 自有直签通道（仅配置 FCN）
    const ctrRes = await request(app.getHttpServer())
      .post('/api/contracts')
      .set('Authorization', `Bearer ${orgAdmin.token}`)
      .send({
        name: 'Horizon JPM 自有直签',
        mode: 'own',
        issuerOrgId: 'org-jpm',
        productCodes: ['FCN'],
        custodianOrgIds: ['cus-ubs'],
        defaultUfBps: 65,
        allowQuote: true,
        allowOrder: true,
        channelAccount: 'HORIZON-JPM-01',
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
      })
      .expect(201);
    const contractId = ctrRes.body.id as string;
    expect(ctrRes.body.orgId).toBe(newOrgId);
    expect(ctrRes.body.issuerOrgId).toBe('org-jpm');
    expect(ctrRes.body.status).toBe('active');

    // 5. 机构管理员为本机构创建普通投顾账号
    const advisorCreate = await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${orgAdmin.token}`)
      .send({
        email: 'lucas.pm@zurich-horizon.ch',
        displayName: 'Lucas PM',
        roleCode: 'buyer_advisor',
        dataScope: 'self',
      })
      .expect(201);
    const advisorTempPwd = advisorCreate.body.tempPassword as string;
    expect(advisorCreate.body.user.orgId).toBe(newOrgId);

    // 6. 机构普通用户首次登录改密，并创建名下终端客户
    const advisorFirst = await loginAs('lucas.pm@zurich-horizon.ch', advisorTempPwd);
    await request(app.getHttpServer())
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${advisorFirst.token}`)
      .send({oldPassword: advisorTempPwd, newPassword: 'LucasPm#2026'})
      .expect(201);
    const advisor = await loginAs('lucas.pm@zurich-horizon.ch', 'LucasPm#2026');

    const clientRes = await request(app.getHttpServer())
      .post('/api/clients')
      .set('Authorization', `Bearer ${advisor.token}`)
      .send({
        buyerOrgId: newOrgId,
        name: 'Alpine Endowment',
        clientType: 'FamilyTrust',
        riskLevel: 'Growth',
        isPI: true,
        custodianOrgId: 'cus-ubs',
        custodianAccount: 'CH88-9921-0011',
        advisorName: 'Lucas PM',
      })
      .expect(201);
    const endClientId = clientRes.body.id as string;

    // 7. 机构用户使用该合约发起未纳入合约的产品 ELN -> 403 拦截；发起合约内的 FCN -> 成功并绑定合约
    await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${advisor.token}`)
      .send({
        endClientId,
        discloseEndClient: false,
        contractId,
        productId: 'prod-ELN',
        productCode: 'ELN',
        productName: 'ELN',
        solveKey: 'issuePrice',
        solveTitle: '发行价',
        solveSuffix: '%',
        notional: 500_000,
        currency: 'USD',
        terms: {underlying: 'AAPL.US', tenor: '1', strike: '92'},
      })
      .expect(403);

    const rfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${advisor.token}`)
      .send({
        endClientId,
        discloseEndClient: false,
        contractId,
        productId: 'prod-FCN',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        notional: 1_200_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70', notePrice: '99'},
      })
      .expect(201);
    const rfqId = rfqRes.body.id as string;
    expect(rfqRes.body.contractId).toBe(contractId);
    expect(rfqRes.body.contractName).toBe('Horizon JPM 自有直签');

    // 7b. 达到每日询价上限（1 次/日）后，第 2 笔合法询价应被拦截返回 400
    const overLimitRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${advisor.token}`)
      .send({
        endClientId,
        discloseEndClient: false,
        contractId,
        productId: 'prod-FCN',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        notional: 500_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70', notePrice: '99'},
      })
      .expect(400);
    expect(String(overLimitRes.body.message)).toContain('每日询价次数上限');

    // 平台管理员提高每日询价上限至 10
    await request(app.getHttpServer())
      .patch(`/api/orgs/${newOrgId}`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({dailyRfqLimit: 10})
      .expect(200);

    // 8. 交易台模拟回价（应严格按合约仅拆发给 JPM）并释放对客价
    const simRes = await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/simulate-quotes`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .expect(201);
    expect(simRes.body.issuerQuotes.map((q: {issuerOrgId: string}) => q.issuerOrgId)).toEqual(['org-jpm']);
    const quoteId = simRes.body.issuerQuotes[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/release`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({quoteId, ufPercent: 0.65})
      .expect(201);

    // 9. 机构用户发起 Tap-on 拼单募集并参团
    const taponRes = await request(app.getHttpServer())
      .post('/api/listings')
      .set('Authorization', `Bearer ${advisor.token}`)
      .send({
        rfqId,
        quoteId,
        denomination: 100_000,
        minSize: 500_000,
        maxSize: 1_000_000,
        deadline: '2026-12-10 16:00',
        clientNotePrice: 99,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/listings/${taponRes.body.id}/join`)
      .set('Authorization', `Bearer ${advisor.token}`)
      .send({amount: 200_000, endClientId})
      .expect(201);

    // 10. 机构用户直接下单（900,000 USD 虽低于旧写死 1M，但 ≥ 该机构自定义审批阈值 800,000 USD -> 触发买方机构审批）-> 机构管理员审批 -> JPM Last Look 确认 -> 起息进存续
    const ordRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${advisor.token}`)
      .send({
        rfqId,
        quoteId,
        endClientId,
        currency: 'USD',
        orderType: 'MARKET_CLOSE',
        notional: 900_000,
      })
      .expect(201);
    expect(ordRes.body.status).toBe('pending_approval');

    // 本机构管理员审批通过
    const appRes = await request(app.getHttpServer())
      .post(`/api/orders/${ordRes.body.id}/approve`)
      .set('Authorization', `Bearer ${orgAdmin.token}`)
      .send({approved: true})
      .expect(201);
    expect(appRes.body.status).toBe('pending_last_look');

    // JPM Last Look 确认并分配 ISIN 起息入存续
    await request(app.getHttpServer())
      .post(`/api/orders/${ordRes.body.id}/last-look`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({action: 'confirm'})
      .expect(201);

    const posRes = await request(app.getHttpServer())
      .post(`/api/orders/${ordRes.body.id}/settle`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({isin: 'XS29HORIZON1', valoren: '13990001'})
      .expect(201);
    expect(posRes.body.isin).toBe('XS29HORIZON1');

    // 11. 机构普通用户 bootstrap 可见自己的存续持仓、合约与 Tap-on，且无内部裸价
    const advisorBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${advisor.token}`)
      .expect(200);
    expect(advisorBoot.body.contracts.map((c: {id: string}) => c.id)).toEqual([contractId]);
    expect(advisorBoot.body.positions.some((p: {isin: string}) => p.isin === 'XS29HORIZON1')).toBe(true);
    expect(advisorBoot.body.listings.some((l: {id: string}) => l.id === taponRes.body.id)).toBe(true);
  });

  it('平台合约与自有合约可同时询价并区分报价来源，且询价与下单的终端客户均为非必填', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const deskTrader = await loginAs('trader@easyconnect.io');

    // 1. Alice 同时勾选 JPM 平台分销通道 (ctr-eam-platform) 与 JPM 自有直签通道 (ctr-eam-own)，且不填终端客户发起匿名询价
    const rfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        contractIds: ['ctr-eam-platform', 'ctr-eam-own'],
        productId: 'prod-FCN',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        notional: 500_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70', notePrice: '99'},
      })
      .expect(201);

    const rfqId = rfqRes.body.id as string;
    expect(rfqRes.body.endClientId).toBe('');
    expect(rfqRes.body.endClientName).toContain('未指定客户');
    expect(rfqRes.body.discloseEndClient).toBe(false);
    expect(rfqRes.body.contractIds).toEqual(['ctr-eam-platform', 'ctr-eam-own']);
    // 默认 STP 自动电子路由：提交即刻发往所选双通道，自动模拟回价并按各自 UF 释放对客价
    expect(rfqRes.body.status).toBe('released');
    // JPM 平台分销通道 + JPM 自有直签通道 = 2 条双通道并行报价
    expect(rfqRes.body.issuerQuotes.length).toBe(2);

    // 2. 投顾（dataScope=self）在 bootstrap 中立即看到自己创建的未指定客户询价及双通道对客报价（严密屏蔽内部价）
    const bootAfter = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    const buyerRfq = bootAfter.body.rfqs.find((r: {id: string}) => r.id === rfqId);
    expect(buyerRfq).toBeTruthy();
    expect(buyerRfq.issuerQuotes.length).toBe(2);
    const buyerJpmQuotes = buyerRfq.issuerQuotes.filter((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-jpm');
    expect(buyerJpmQuotes.length).toBe(2);
    const buyerPlatformQ = buyerJpmQuotes.find((q: {contractMode: string}) => q.contractMode === 'platform');
    const buyerOwnQ = buyerJpmQuotes.find((q: {contractMode: string}) => q.contractMode === 'own');
    expect(buyerPlatformQ.contractName).toContain('平台分销');
    expect(buyerOwnQ.contractName).toContain('自有直签');
    expect(buyerOwnQ.nakedValue).toBeUndefined();
    expect(buyerOwnQ.uf).toBeUndefined();
    // 自有合约点差 (35bps) 低于平台分销 (80bps)，同发行商裸价一致时自有合约对客票息更优
    expect(buyerOwnQ.clientPrice).toBeGreaterThan(buyerPlatformQ.clientPrice);

    // 3. 分销台仍可在交易台看到内部裸价与 UF，并随时微调释放价格
    const deskBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .expect(200);
    const deskRfq = deskBoot.body.rfqs.find((r: {id: string}) => r.id === rfqId);
    const deskJpmOwn = deskRfq.issuerQuotes.find(
      (q: {issuerOrgId: string; contractMode: string}) => q.issuerOrgId === 'org-jpm' && q.contractMode === 'own',
    );
    expect(deskJpmOwn.nakedValue).toBeGreaterThan(0);
    expect(deskJpmOwn.uf).toBe(0.35);

    // 4. 买方选择自有合约报价，不指定终端客户直接下单
    const ordRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        rfqId,
        quoteId: buyerOwnQ.id,
        currency: 'USD',
        orderType: 'MARKET_PRICE',
        notional: 500_000,
      })
      .expect(201);
    expect(ordRes.body.endClientId).toBe('');
    expect(ordRes.body.endClientName).toContain('未指定客户');
    expect(ordRes.body.contractMode).toBe('own');
    expect(ordRes.body.contractName).toContain('自有直签');

    // 7. 投顾 bootstrap 能看到自己下的无客户订单，且每日报价下单和线下补录订单同样支持不填终端客户
    const bootFinal = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    expect(bootFinal.body.orders.some((o: {id: string}) => o.id === ordRes.body.id)).toBe(true);

    const publishedDaily = bootFinal.body.dailyQuotes[0];
    const dailyOrd = await request(app.getHttpServer())
      .post('/api/orders/from-daily')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        dailyQuoteId: publishedDaily.id,
        notional: 300_000,
        currency: 'USD',
        orderType: 'MARKET_PRICE',
      })
      .expect(201);
    expect(dailyOrd.body.endClientId).toBe('');

    const offlineOrd = await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-eam-1',
        issuerOrgId: 'org-jpm',
        productCode: 'FCN',
        productName: 'FCN',
        underlying: 'NVDA.US',
        currency: 'USD',
        notional: 400_000,
        clientPrice: 99,
        nakedPrice: 98,
        uf: 1,
      })
      .expect(201);
    expect(offlineOrd.body.endClientId).toBe('');
  });

  it('权限组可视化配置全闭环：新建自定义权限组、分配用户生效、在线变更吊销旧会话、恢复默认、安全红线与删除保护', async () => {
    const deskAdmin = await loginAs('admin@easyconnect.io');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');

    // 1. 买方机构管理员无权创建或修改全平台岗位权限组 -> 403
    await request(app.getHttpServer())
      .post('/api/roles')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        code: 'buyer_custom_hack',
        side: 'buyer',
        name: '越权岗位',
        permissions: ['rfq:read'],
        canViewInternalPrice: false,
        defaultDataScope: 'self',
      })
      .expect(403);

    await request(app.getHttpServer())
      .patch('/api/roles/buyer_advisor')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        name: '买方投顾篡改',
        permissions: ['rfq:read'],
        canViewInternalPrice: false,
        defaultDataScope: 'self',
      })
      .expect(403);

    // 2. 安全红线：严禁给买方开启内部价 / 跨边授予 rfq:release / 平台管理员自锁移除 user:manage -> 400
    await request(app.getHttpServer())
      .post('/api/roles')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        code: 'buyer_leak',
        side: 'buyer',
        name: '买方看裸价',
        permissions: ['rfq:read'],
        canViewInternalPrice: true,
        defaultDataScope: 'self',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/roles')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        code: 'buyer_cross',
        side: 'buyer',
        name: '买方越权释放',
        permissions: ['rfq:read', 'rfq:release'],
        canViewInternalPrice: false,
        defaultDataScope: 'org',
      })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/api/roles/desk_admin')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        name: '分销台 · 平台管理员',
        permissions: ['rfq:read'],
        canViewInternalPrice: true,
        defaultDataScope: 'all',
      })
      .expect(400);

    // 3. 平台管理员新建自定义权限组：财务只读岗（看订单与毛利台账 + 开内部价，无报价释放/开户权）
    const createdRole = await request(app.getHttpServer())
      .post('/api/roles')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        code: 'desk_finance_ro',
        side: 'desk',
        name: '分销台 · 财务只读',
        description: '仅查看订单、UF 毛利与返佣台账',
        permissions: ['order:read', 'finance:read', 'org:read'],
        canViewInternalPrice: true,
        defaultDataScope: 'all',
      })
      .expect(201);
    expect(createdRole.body.isSystem).toBe(false);
    expect(createdRole.body.permissions).toEqual(['order:read', 'finance:read', 'org:read']);

    // 4. 创建绑定该自定义岗位的财务账号并登录验证权限生效
    const finUserRes = await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        email: 'fin.custom@easyconnect.io',
        displayName: 'Custom Finance',
        orgId: 'org-desk',
        roleCode: 'desk_finance_ro',
      })
      .expect(201);
    const finUserId = finUserRes.body.user.id as string;
    const finTempPwd = finUserRes.body.tempPassword as string;

    const finFirst = await loginAs('fin.custom@easyconnect.io', finTempPwd);
    await request(app.getHttpServer())
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${finFirst.token}`)
      .send({oldPassword: finTempPwd, newPassword: 'FinCustom#2026'})
      .expect(201);
    const fin = await loginAs('fin.custom@easyconnect.io', 'FinCustom#2026');

    const finBoot1 = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${fin.token}`)
      .expect(200);
    expect(finBoot1.body.orders.length).toBeGreaterThan(0);
    expect(finBoot1.body.orders[0].uf).toBeGreaterThan(0);
    expect(finBoot1.body.rfqs).toEqual([]);

    // 无权释放报价 -> 403
    await request(app.getHttpServer())
      .post('/api/rfqs/rfq-101/release')
      .set('Authorization', `Bearer ${fin.token}`)
      .send({quoteId: 'iq-101-jpm', ufPercent: 1.0})
      .expect(403);

    // 5. 在线调整该自定义岗位：关闭内部价并增加 rfq:read -> 原在线会话自动失效 (401)，重登后生效
    await request(app.getHttpServer())
      .patch('/api/roles/desk_finance_ro')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        name: '分销台 · 无裸价只读',
        description: '仅看询价与订单脱敏视图',
        permissions: ['rfq:read', 'order:read'],
        canViewInternalPrice: false,
        defaultDataScope: 'all',
      })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fin.token}`)
      .expect(401);

    const finRelogin = await loginAs('fin.custom@easyconnect.io', 'FinCustom#2026');
    const finBoot2 = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${finRelogin.token}`)
      .expect(200);
    expect(finBoot2.body.rfqs.length).toBeGreaterThan(0);
    expect(finBoot2.body.orders[0].uf).toBe(0);
    expect(finBoot2.body.orders[0].nakedPrice).toBe(0);

    // 6. 删除保护：内置岗位不可删 (400)；仍有用户绑定的自定义岗位不可删 (400)；迁移用户后可正常删除 (200)
    await request(app.getHttpServer())
      .delete('/api/roles/desk_trader')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(400);

    await request(app.getHttpServer())
      .delete('/api/roles/desk_finance_ro')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/users/${finUserId}`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({roleCode: 'desk_trader'})
      .expect(200);

    await request(app.getHttpServer())
      .delete('/api/roles/desk_finance_ro')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(200);

    // 7. 编辑内置岗位 desk_trader 并一键恢复默认
    await request(app.getHttpServer())
      .patch('/api/roles/desk_trader')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        name: '交易台（临时只读）',
        description: '临时收紧权限',
        permissions: ['rfq:read', 'order:read'],
        canViewInternalPrice: false,
        defaultDataScope: 'all',
      })
      .expect(200);

    const resetRes = await request(app.getHttpServer())
      .post('/api/roles/desk_trader/reset')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(201);
    expect(resetRes.body.canViewInternalPrice).toBe(true);
    expect(resetRes.body.permissions).toContain('rfq:release');

    // 8. 审计日志完整留痕
    const logs = await request(app.getHttpServer())
      .get('/api/audit-logs?limit=30')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(200);
    const actions = new Set(logs.body.items.map((l: {action: string}) => l.action));
    expect(actions.has('ROLE_CREATE')).toBe(true);
    expect(actions.has('ROLE_UPDATE')).toBe(true);
    expect(actions.has('ROLE_RESET')).toBe(true);
    expect(actions.has('ROLE_DELETE')).toBe(true);
  });

  it('发行商与托管行专项配置：新建发行商同步开报价员 + 支持产品/通道联动 STP 路由 + 托管行配置下发买方', async () => {
    const deskAdmin = await loginAs('admin@easyconnect.io');
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');

    // 1. 异常路径：托管行不支持同步开通初始账号 -> 400
    await request(app.getHttpServer())
      .post('/api/orgs')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        name: 'Bad Custodian',
        roleType: 'custodian',
        contactEmail: 'bad@cus.com',
        initialAdmin: {displayName: 'Oops', email: 'oops@cus.com'},
      })
      .expect(400);

    // 2. 创建新发行商（EMAIL 通道 + 仅支持 FCN）并一键开通首任发行商报价员账号
    const createIssRes = await request(app.getHttpServer())
      .post('/api/orgs')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        name: 'Societe Generale',
        shortCode: 'SG',
        roleType: 'issuer',
        creditRating: 'A (S&P) / A1',
        quoteChannel: 'EMAIL',
        supportedProducts: ['FCN'],
        creditLimitUsd: 40_000_000,
        contactEmail: 'eq-sp@sgcib.com',
        initialAdmin: {
          displayName: 'SG Quoter',
          email: 'quoter.sg@sgcib.com',
        },
      })
      .expect(201);

    const sgOrgId = createIssRes.body.org.id as string;
    expect(createIssRes.body.org.shortCode).toBe('SG');
    expect(createIssRes.body.org.quoteChannel).toBe('EMAIL');
    expect(createIssRes.body.org.supportedProducts).toEqual(['FCN']);
    expect(createIssRes.body.adminUser.roleCode).toBe('issuer_quoter');
    expect(createIssRes.body.adminUser.side).toBe('issuer');
    expect(createIssRes.body.tempPassword).toBeTruthy();

    // 验证首任报价员可用一次性临时密码登录
    const sgLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({email: 'quoter.sg@sgcib.com', password: createIssRes.body.tempPassword})
      .expect(201);
    expect(sgLogin.body.user.orgId).toBe(sgOrgId);
    expect(sgLogin.body.user.mustChangePassword).toBe(true);

    // 3. 快捷切换发行商支持产品（开启 ELN -> 再关闭 ELN）
    const tog1 = await request(app.getHttpServer())
      .post(`/api/orgs/${sgOrgId}/toggle-product`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({productCode: 'ELN'})
      .expect(201);
    expect(tog1.body.supportedProducts).toContain('ELN');

    const tog2 = await request(app.getHttpServer())
      .post(`/api/orgs/${sgOrgId}/toggle-product`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({productCode: 'ELN'})
      .expect(201);
    expect(tog2.body.supportedProducts).not.toContain('ELN');

    // 4. 平台管理员为 Helvetia 开通 SG(EMAIL) 平台分销通道，联合已有的 JPM(FIX_API) 平台通道测试差异化 STP 路由
    const sgPlatformContract = await request(app.getHttpServer())
      .post('/api/contracts')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        orgId: 'org-eam-1',
        name: 'SG · 平台分销',
        mode: 'platform',
        issuerOrgId: sgOrgId,
        productCodes: ['FCN', 'ELN'],
        custodianOrgIds: ['cus-ubs'],
        defaultUfBps: 60,
        allowQuote: true,
        allowOrder: true,
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
        status: 'active',
      })
      .expect(201);

    // 4a. 买方询价 FCN -> JPM 自动释放（FIX_API），SG 建出 pending（EMAIL）
    const fcnRfq = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        contractIds: ['ctr-eam-platform', sgPlatformContract.body.id],
        productId: 'prod-FCN',
        productCode: 'FCN',
        productName: '固定票息票据 FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        notional: 500_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US', tenor: '6', strikePct: '80', kiPct: '65', koPct: '105'},
      })
      .expect(201);

    const deskBootAfterFcn = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(200);
    const fcnInDesk = deskBootAfterFcn.body.rfqs.find((r: {id: string}) => r.id === fcnRfq.body.id);
    const jpmQuote = fcnInDesk.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-jpm');
    const sgQuote = fcnInDesk.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === sgOrgId);
    expect(jpmQuote.status).toBe('released');
    expect(jpmQuote.clientPrice).toBeGreaterThan(0);
    expect(sgQuote.status).toBe('pending');
    expect(sgQuote.nakedValue).toBeUndefined();

    // 4b. 买方询价 ELN -> SG 不支持 ELN 自动跳过，只路由给 JPM
    const elnRfq = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        contractIds: ['ctr-eam-platform', sgPlatformContract.body.id],
        productId: 'prod-ELN',
        productCode: 'ELN',
        productName: '股票挂钩票据 ELN',
        solveKey: 'issuePrice',
        solveTitle: '发行价',
        solveSuffix: '%',
        notional: 500_000,
        currency: 'USD',
        terms: {underlying: 'AAPL.US', tenor: '3', strikePct: '90'},
      })
      .expect(201);
    const deskBootAfterEln = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(200);
    const elnInDesk = deskBootAfterEln.body.rfqs.find((r: {id: string}) => r.id === elnRfq.body.id);
    expect(elnInDesk.issuerQuotes.map((q: {issuerOrgId: string}) => q.issuerOrgId)).toEqual(['org-jpm']);

    // 5. 创建并编辑托管行，验证买方 bootstrap 可见托管信息且发行商敞口保持脱敏
    const cusRes = await request(app.getHttpServer())
      .post('/api/orgs')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        name: 'HSBC Private Banking HK',
        shortCode: 'HSBC HK',
        roleType: 'custodian',
        swiftBic: 'hsbchkhhhkh',
        clearingSystem: 'CMU',
        jurisdiction: 'Hong Kong',
        contactEmail: 'custody-hk@hsbc.com.hk',
        settlementEmail: 'sp-settle@hsbc.com.hk',
        supportedCurrencies: ['USD', 'HKD', 'CNH'],
      })
      .expect(201);
    const hsbcId = cusRes.body.org.id as string;
    expect(cusRes.body.org.shortCode).toBe('HSBC HK');
    expect(cusRes.body.org.swiftBic).toBe('HSBCHKHHHKH');
    expect(cusRes.body.org.clearingSystem).toBe('CMU');

    const cusUpdated = await request(app.getHttpServer())
      .patch(`/api/orgs/${hsbcId}`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({clearingSystem: 'Multi', supportedCurrencies: ['USD', 'HKD', 'EUR', 'CNH']})
      .expect(200);
    expect(cusUpdated.body.clearingSystem).toBe('Multi');
    expect(cusUpdated.body.supportedCurrencies).toEqual(['USD', 'HKD', 'EUR', 'CNH']);

    const buyerBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    const hsbcForBuyer = buyerBoot.body.orgs.find((o: {id: string}) => o.id === hsbcId);
    expect(hsbcForBuyer.swiftBic).toBe('HSBCHKHHHKH');
    expect(hsbcForBuyer.clearingSystem).toBe('Multi');
    expect(hsbcForBuyer.jurisdiction).toBe('Hong Kong');

    const sgForBuyer = buyerBoot.body.orgs.find((o: {id: string}) => o.id === sgOrgId);
    expect(sgForBuyer.shortCode).toBe('SG');
    expect(sgForBuyer.creditRating).toBe('A (S&P) / A1');
    expect(sgForBuyer.creditLimitUsd).toBeUndefined();
    expect(sgForBuyer.contactEmail).toBe('');
  });

  it('SIM 全量发行商与托管行简称规范 + 买方机构自有合约自主配置任意发行商询价报价与下单闭环', async () => {
    const deskAdmin = await loginAs('admin@easyconnect.io');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');

    // 1. 验证 SIM 导入的发行商 (>=30) 与托管行 (>=30) 均在库中且包含真实简称
    const boot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(200);
    const issuers = boot.body.orgs.filter((o: {roleType: string}) => o.roleType === 'issuer');
    const custodians = boot.body.orgs.filter((o: {roleType: string}) => o.roleType === 'custodian');
    expect(issuers.length).toBeGreaterThanOrEqual(30);
    expect(custodians.length).toBeGreaterThanOrEqual(30);

    const bnp = issuers.find((o: {shortCode?: string}) => o.shortCode === 'BNP');
    const dbs = issuers.find((o: {shortCode?: string}) => o.shortCode === 'DBS');
    const ubsHk = custodians.find((o: {shortCode?: string}) => o.shortCode === 'UBS HK');
    expect(bnp).toBeDefined();
    expect(dbs).toBeDefined();
    expect(ubsHk).toBeDefined();

    // 2. 买方机构管理员无权擅自新建平台分销通道 -> 403
    await request(app.getHttpServer())
      .post('/api/contracts')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        name: '越权平台通道',
        mode: 'platform',
        issuerOrgId: dbs.id,
        productCodes: ['FCN'],
        defaultUfBps: 50,
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
      })
      .expect(403);

    // 2b. 平台管理员通过 /api/contracts/batch 批量为 Helvetia 开通 BNP + DBS 平台分销通道（自动按单家拆分）
    const batchRes = await request(app.getHttpServer())
      .post('/api/contracts/batch')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        orgId: 'org-eam-1',
        mode: 'platform',
        issuerOrgIds: [bnp.id, dbs.id],
        productCodes: ['FCN', 'ELN'],
        custodianOrgIds: [ubsHk.id],
        defaultUfBps: 55,
        allowQuote: true,
        allowOrder: true,
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
      })
      .expect(201);
    expect(batchRes.body.length).toBe(2);
    expect(batchRes.body.map((c: {issuerOrgId: string}) => c.issuerOrgId).sort()).toEqual([bnp.id, dbs.id].sort());

    // 2c. 买方机构管理员为 DBS 自主配置 1 对 1 自有直签通道（开启询价、关闭下单，测试仅询价拦截）
    const ownDbsRes = await request(app.getHttpServer())
      .post('/api/contracts')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        mode: 'own',
        issuerOrgId: dbs.id,
        channelAccount: 'HELV-DBS-RFQ01',
        productCodes: ['FCN', 'ELN'],
        defaultUfBps: 30,
        allowQuote: true,
        allowOrder: false,
        custodianOrgIds: [ubsHk.id],
        lastLookEnabled: false,
        effectiveDate: '2026-12-01',
      })
      .expect(201);
    const ownDbsId = ownDbsRes.body.id as string;
    expect(ownDbsRes.body.name).toBe('DBS · 自有直签');
    expect(ownDbsRes.body.allowOrder).toBe(false);

    // 3. 同时选 BNP 平台通道（可下单）+ DBS 自有通道（仅询价）发起询价
    const platBnp = batchRes.body.find((c: {issuerOrgId: string}) => c.issuerOrgId === bnp.id);
    const rfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        contractIds: [platBnp.id, ownDbsId],
        productId: 'prod-fcn',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息',
        solveSuffix: '%',
        currency: 'USD',
        notional: 500_000,
        terms: {underlying: 'NVDA.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '65'},
      })
      .expect(201);

    expect(rfqRes.body.issuerQuotes.length).toBe(2);
    const quoteNames = rfqRes.body.issuerQuotes.map((q: {issuerName: string}) => q.issuerName).sort();
    expect(quoteNames).toEqual(['BNP', 'DBS']);

    // 4a. 尝试用「仅询价」的 DBS 自有直签报价下单 -> 服务端 403 拦截
    const dbsQuote = rfqRes.body.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === dbs.id);
    await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({rfqId: rfqRes.body.id, quoteId: dbsQuote.id, currency: 'USD', notional: 500_000})
      .expect(403);

    // 4b. 机构管理员开启 DBS 自有直签的下单权限 (allowOrder: true)，立即允许下单
    await request(app.getHttpServer())
      .patch(`/api/contracts/${ownDbsId}`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({allowOrder: true})
      .expect(200);

    const ordRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({rfqId: rfqRes.body.id, quoteId: dbsQuote.id, currency: 'USD', notional: 500_000})
      .expect(201);
    expect(ordRes.body.issuerName).toBe('DBS');
    expect(ordRes.body.custodianOrgId).toBe(ubsHk.id);
    expect(ordRes.body.custodianName).toBe('UBS HK');
    expect(ordRes.body.contractMode).toBe('own');

    // 5. 支持修改发行商简称（保留大小写，如 Citic CLSA -> CLSA HK）
    const clsa = issuers.find((o: {shortCode?: string}) => o.shortCode === 'Citic CLSA');
    expect(clsa).toBeDefined();
    const renamed = await request(app.getHttpServer())
      .patch(`/api/orgs/${clsa.id}`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({shortCode: 'CLSA HK'})
      .expect(200);
    expect(renamed.body.shortCode).toBe('CLSA HK');
  });

  it('外部补录完整产品条款与渠道校验 + Tap-on 拼单成交订单参数完整落盘', async () => {
    const trader = await loginAs('trader@easyconnect.io');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');

    const boot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${trader.token}`)
      .expect(200);
    const jpmContract = boot.body.contracts.find(
      (c: {orgId: string; issuerOrgId?: string; status: string}) =>
        c.orgId === 'org-eam-1' && c.issuerOrgId === 'org-jpm' && c.status === 'active',
    );
    const custodian = boot.body.orgs.find((o: {roleType: string; shortCode?: string}) => o.roleType === 'custodian' && o.shortCode === 'JB SG');
    expect(jpmContract).toBeDefined();
    expect(custodian).toBeDefined();

    // 1. 外部补录传入与发行商不匹配的合约 -> 400
    await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${trader.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-eam-1',
        issuerOrgId: 'org-ubs',
        contractId: jpmContract.id,
        productCode: 'FCN',
        productName: 'FCN',
        underlying: 'NVDA.US',
        currency: 'USD',
        notional: 500_000,
        clientPrice: 99,
        nakedPrice: 97.8,
        uf: 1.2,
      })
      .expect(400);

    // 2. 外部补录传入无效托管行 -> 400
    await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${trader.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-eam-1',
        issuerOrgId: 'org-jpm',
        custodianOrgId: 'org-jpm',
        productCode: 'FCN',
        productName: 'FCN',
        underlying: 'NVDA.US',
        currency: 'USD',
        notional: 500_000,
        clientPrice: 99,
        nakedPrice: 97.8,
        uf: 1.2,
      })
      .expect(400);

    // 3. 外部补录传入完整产品条款 + 限价执行 + 面额 + 托管行 + 合约 -> 201 完整落盘
    const extRes = await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${trader.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-eam-1',
        endClientId: 'ec-1',
        issuerOrgId: 'org-jpm',
        contractId: jpmContract.id,
        custodianOrgId: custodian.id,
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        underlying: 'NVDA.US, AAPL.US',
        tenor: '6',
        currency: 'USD',
        notional: 600_000,
        denomination: 100_000,
        orderType: 'LIMIT_PRICE',
        limitUnderlying: 'NVDA.US',
        limitPrice: 135.5,
        clientPrice: 14.2,
        nakedPrice: 13.0,
        uf: 1.2,
        isin: 'XS2900112233',
        valoren: '13112233',
        terms: {
          underlying: 'NVDA.US, AAPL.US',
          tenor: '6',
          strike: '78',
          ko: '102',
          koType: 'Period End',
          kiType: 'AKI',
          ki: '65',
          couponType: '1',
          observationFrequency: '1',
          guaranteedPeriods: '2',
        },
      })
      .expect(201);

    expect(extRes.body.solveKey).toBe('couponPA');
    expect(extRes.body.orderType).toBe('LIMIT_PRICE');
    expect(extRes.body.limitUnderlying).toBe('NVDA.US');
    expect(extRes.body.limitPrice).toBe(135.5);
    expect(extRes.body.denomination).toBe(100_000);
    expect(extRes.body.contractId).toBe(jpmContract.id);
    expect(extRes.body.custodianName).toBe('JB SG');
    expect(extRes.body.valoren).toBe('13112233');
    expect(extRes.body.terms.strike).toBe('78');
    expect(extRes.body.terms.ko).toBe('102');
    expect(extRes.body.terms.kiType).toBe('AKI');
    expect(extRes.body.terms.ki).toBe('65');
    expect(extRes.body.terms.couponPA).toBe('14.2');

    // 4. 买方视角可见完整条款与下单参数，但内部价归零隔离
    const buyerBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    const buyerExtOrd = buyerBoot.body.orders.find((o: {id: string}) => o.id === extRes.body.id);
    expect(buyerExtOrd).toBeDefined();
    expect(buyerExtOrd.nakedPrice).toBe(0);
    expect(buyerExtOrd.uf).toBe(0);
    expect(buyerExtOrd.clientPrice).toBe(14.2);
    expect(buyerExtOrd.terms.ko).toBe('102');
    expect(buyerExtOrd.terms.ki).toBe('65');
    expect(buyerExtOrd.denomination).toBe(100_000);

    // 5. 基于该外部订单发起 Tap-on -> 买方拼单 -> 分销台接受生成订单 -> 检验 Tap-on 订单条款与下单要素完整落盘
    const lstRes = await request(app.getHttpServer())
      .post('/api/listings')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        orderId: extRes.body.id,
        clientNotePrice: 99.2,
        denomination: 100_000,
        minSize: 200_000,
        maxSize: 500_000,
        deadline: '2026-12-10 16:00',
      })
      .expect(201);

    const joinRes = await request(app.getHttpServer())
      .post(`/api/listings/${lstRes.body.id}/join`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({amount: 200_000, endClientId: 'ec-1'})
      .expect(201);
    const joinId = joinRes.body.joins[0].id as string;

    const revRes = await request(app.getHttpServer())
      .post(`/api/listings/${lstRes.body.id}/joins/${joinId}/review`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({decision: 'accept'})
      .expect(201);
    const tapOrderId = revRes.body.joins[0].orderId as string;
    expect(tapOrderId).toBeTruthy();

    const afterBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${trader.token}`)
      .expect(200);
    const tapOrder = afterBoot.body.orders.find((o: {id: string}) => o.id === tapOrderId);
    expect(tapOrder).toBeDefined();
    expect(tapOrder.source).toBe('marketplace');
    expect(tapOrder.orderType).toBe('MARKET_PRICE');
    expect(tapOrder.quantityMode).toBe('notional');
    expect(tapOrder.denomination).toBe(100_000);
    expect(tapOrder.terms.ko).toBe('102');
    expect(tapOrder.terms.ki).toBe('65');
    expect(tapOrder.terms.strike).toBe('78');
  });

  it('免费股票行情搜索/报价/节假日接口 + 存续观察日历与按股票价格自动评估/跑批闭环', async () => {
    const deskAdmin = await loginAs('admin@easyconnect.io');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');
    const pbBuyer = await loginAs('admin@cathaypb.hk');

    // 1. 股票搜索（中文名/代码）、批量行情、法定节假日接口
    const searchNvda = await request(app.getHttpServer())
      .get('/api/market/search?q=%E8%8B%B1%E4%BC%9F%E8%BE%BE')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    expect(searchNvda.body.some((s: {symbol: string}) => s.symbol === 'NVDA.US')).toBe(true);

    const searchHk = await request(app.getHttpServer())
      .get('/api/market/search?q=0700')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    expect(searchHk.body.some((s: {symbol: string}) => s.symbol === '0700.HK')).toBe(true);

    const quotesRes = await request(app.getHttpServer())
      .get('/api/market/quotes?symbols=NVDA.US,0700.HK')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    expect(quotesRes.body['NVDA.US'].price).toBeGreaterThan(0);
    expect(quotesRes.body['0700.HK'].currency).toBe('HKD');

    const holidaysRes = await request(app.getHttpServer())
      .get('/api/market/holidays?markets=US,HK&year=2026')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    expect(holidaysRes.body.some((h: {date: string}) => h.date === '2026-12-25')).toBe(true);

    // 2. 外部录单（起息日设为 2026-11-25，使第 1 期原定 2026-12-25 命中美股圣诞节自动顺延至 2026-12-28）并起息
    const ordRes = await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-eam-1',
        endClientId: 'ec-1',
        issuerOrgId: 'org-jpm',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        underlying: 'NVDA.US, AAPL.US',
        tenor: '6',
        currency: 'USD',
        notional: 1_000_000,
        clientPrice: 12,
        nakedPrice: 10.8,
        uf: 1.2,
        terms: {
          underlying: 'NVDA.US, AAPL.US',
          tenor: '6',
          issueDate: '2026-11-25',
          observationFrequency: '1',
          strike: '80',
          ko: '100',
          kiType: 'AKI',
          ki: '70',
          couponPA: '12',
        },
      })
      .expect(201);

    const posRes = await request(app.getHttpServer())
      .post(`/api/orders/${ordRes.body.id}/settle`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({isin: 'XS29HOLIDAY01', valoren: '13900001'})
      .expect(201);
    const posId = posRes.body.id as string;
    // 原定 2026-12-25 为美股圣诞节 -> 起息自动计算下一观察日为 2026-12-28
    expect(posRes.body.nextObservationDate).toBe('2026-12-28');
    expect(posRes.body.events.some((e: {type: string}) => e.type === 'initial_fixing')).toBe(true);

    // 3. 查询观察日历与多标的表现（本买方可看，其他买方机构 403 拦截）
    const schedRes = await request(app.getHttpServer())
      .get(`/api/positions/${posId}/schedule?asOfDate=2026-12-30`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    expect(schedRes.body.underlyings.length).toBe(2);
    expect(schedRes.body.worstOf).toBeDefined();
    expect(schedRes.body.schedule[0].scheduledDate).toBe('2026-12-25');
    expect(schedRes.body.schedule[0].adjustedDate).toBe('2026-12-28');
    expect(schedRes.body.schedule[0].shiftedDays).toBe(3);

    await request(app.getHttpServer())
      .get(`/api/positions/${posId}/schedule`)
      .set('Authorization', `Bearer ${pbBuyer.token}`)
      .expect(403);

    // 4. 模拟第 1 期行情评估：NVDA 跌至 65% 触发 AKI 敲入但不敲出，支付当期固定票息
    const initPrices = JSON.parse(posRes.body.terms.initialPrices) as Record<string, number>;
    const eval1 = await request(app.getHttpServer())
      .post(`/api/positions/${posId}/evaluate-market`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        asOfDate: '2026-12-30',
        forceNextPeriod: true,
        spotOverrides: {
          'NVDA.US': Number((initPrices['NVDA.US'] * 0.65).toFixed(2)),
          'AAPL.US': Number((initPrices['AAPL.US'] * 0.95).toFixed(2)),
        },
      })
      .expect(201);
    expect(eval1.body.generatedEventsCount).toBeGreaterThanOrEqual(2); // ki + coupon
    expect(eval1.body.position.kiTriggered).toBe(true);
    expect(eval1.body.position.status).toBe('active');
    expect(eval1.body.position.paidCouponAmount).toBe(10_000);

    // 5. 模拟第 2 期行情反弹至 105% -> 触发敲出提前结束
    const prisma = app.get(PrismaService);
    expect(await prisma.lifecyclePosition.findUnique({where: {id: posId}}))
      .toMatchObject({currentPeriod: 0, kiTriggered: false, paidCouponAmount: 0, status: 'active'});
    const missing = await request(app.getHttpServer())
      .post(`/api/positions/${posId}/evaluate-market`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({asOfDate: '2026-12-30', forceNextPeriod: true})
      .expect(201);
    expect(missing.body).toMatchObject({missingDate: '2026-12-28', generatedEventsCount: 0});

    await request(app.getHttpServer())
      .post(`/api/positions/${posId}/observe`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({date: '2026-12-28', observedPricePct: 65, sourceRef: 'CALC-OBS-01'})
      .expect(201);

    const eval2 = await request(app.getHttpServer())
      .post(`/api/positions/${posId}/evaluate-market`)
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        asOfDate: '2027-02-01',
        forceNextPeriod: true,
        spotOverrides: {
          'NVDA.US': Number((initPrices['NVDA.US'] * 1.05).toFixed(2)),
          'AAPL.US': Number((initPrices['AAPL.US'] * 1.08).toFixed(2)),
        },
      })
      .expect(201);
    expect(eval2.body.position.status).toBe('knocked_out');
    expect(eval2.body.position.nextObservationDate).toBe('已结束');
    expect(await prisma.lifecyclePosition.findUnique({where: {id: posId}}))
      .toMatchObject({currentPeriod: 1, kiTriggered: true, paidCouponAmount: 10_000, status: 'active'});

    // 6. 买方无权调用全量跑批 (403)，分销台可正常跑批 (201)
    await request(app.getHttpServer())
      .post('/api/positions/run-batch')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({})
      .expect(403);

    const batchRes = await request(app.getHttpServer())
      .post('/api/positions/run-batch')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({asOfDate: '2026-12-02'})
      .expect(201);
    expect(batchRes.body.scannedActiveCount).toBeGreaterThanOrEqual(0);
  });

  it('正式 RFQ 交易：凭证门槛、原子审计、并发起息及官方观察幂等', async () => {
    const buyer = await loginAs('admin@helvetia-eam.ch');
    const desk = await loginAs('admin@easyconnect.io');
    const issuer = await loginAs('quoter@jpmorgan.com');
    const prisma = app.get(PrismaService);
    const sys = request(app.getHttpServer());
    const auth = (token: string) => `Bearer ${token}`;
    // 用真实 RFQ 下单命令；只为本测试复制一个已释放询价，不依赖外部行情或投行模拟。
    const fixture = await prisma.rfqRequest.findFirstOrThrow({
      where: {buyerOrgId: 'org-eam-1', issuerQuotes: {some: {issuerOrgId: 'org-jpm', status: 'released'}}},
      include: {issuerQuotes: {where: {issuerOrgId: 'org-jpm', status: 'released'}, take: 1}},
    });
    const {issuerQuotes: [fixtureQuote], seq: _seq, ...rfq} = fixture;
    const {id: _quoteId, rfqId: _rfqId, ...quote} = fixtureQuote;
    const rfqId = 'rfq-test-production-chain';
    const quoteId = 'quote-test-production-chain';
    const terms = {...rfq.terms as object, underlying: 'NVDA.US', tenor: '2', observationFrequency: '1', ko: '100'};
    await prisma.rfqRequest.create({data: {
      ...rfq, id: rfqId, code: 'RFQ-PROD-CHAIN', status: 'released', releasedQuoteId: quoteId,
      productCode: 'FCN', terms, underlying: 'NVDA.US',
      issuerQuotes: {create: {...quote, id: quoteId, validUntil: null}},
    }});

    const priorDemo = process.env.EC_DEMO_FEATURES;
    process.env.EC_DEMO_FEATURES = 'false';
    try {
      const attempts = await Promise.all([0, 1].map(() => sys.post('/api/orders/from-rfq')
        .set('Authorization', auth(buyer.token)).send({rfqId, quoteId, endClientId: 'ec-1', notional: 1_500_000})));
      const placed = attempts.find((response) => response.status === 201);
      expect(attempts.filter((response) => response.status === 201)).toHaveLength(1);
      expect(attempts.every((response) => [201, 400, 409].includes(response.status))).toBe(true);
      expect(await prisma.tradeOrder.count({where: {rfqId}})).toBe(1);
      await sys.post(`/api/rfqs/${rfqId}/release`).set('Authorization', auth(desk.token)).send({quoteId, ufPercent: 1}).expect(409);
      await sys.post(`/api/rfqs/${rfqId}/reask`).set('Authorization', auth(buyer.token)).send({}).expect(409);
      const orderId = placed!.body.id as string;
      const orderApi = `/api/orders/${orderId}`;
      expect(placed!.body.status).toBe('pending_approval');
      const approval = () => sys.post(`${orderApi}/approve`).set('Authorization', auth(buyer.token)).send({approved: true});
      const approvals = await Promise.all([approval(), approval()]);
      expect(approvals.filter((response) => response.status === 201)).toHaveLength(1);
      expect(approvals.every((response) => [201, 400, 409].includes(response.status))).toBe(true);
      expect(await prisma.auditLog.count({where: {targetId: orderId, action: 'ORDER_APPROVE'}})).toBe(1);
      await sys.post(`${orderApi}/last-look`).set('Authorization', auth(issuer.token)).send({action: 'confirm'}).expect(201);
      const settle = () => sys.post(`${orderApi}/settle`).set('Authorization', auth(desk.token)).send({});

      await settle().expect(400);
      const ts = {
        isin: 'XS2999887799', fixingPrices: {'NVDA.US': 142.1234},
        tradeDate: '2020-01-02', issueDate: '2020-01-03', finalValuationDate: '2020-03-05', maturityDate: '2020-03-09',
        officialSchedule: [
          {period: 1, scheduledDate: '2020-02-03', adjustedDate: '2020-02-05', koPct: 105},
          {period: 2, scheduledDate: '2020-03-03', adjustedDate: '2020-03-05', koPct: 100},
        ],
        finalTsDocument: {name: 'final-ts.pdf', url: 'https://example.test/final-ts.pdf'},
      };
      const confirm = (body: object) => sys.post(`${orderApi}/confirm-ts`).set('Authorization', auth(issuer.token)).send(body);
      await confirm({...ts, autoFetchMarketFixing: true}).expect(400);
      await confirm({...ts, fixingPrices: {}}).expect(400);
      await confirm({...ts, officialSchedule: ts.officialSchedule.slice(0, 1)}).expect(400);
      await confirm({...ts, finalTsDocument: {name: 'placeholder.pdf'}}).expect(400);
      await confirm(ts).expect(201);
      await settle().expect(400);
      const custodian = (body: object) => sys.patch(`${orderApi}/custodian`).set('Authorization', auth(desk.token)).send(body);
      await custodian({status: 'confirmed', note: 'CUST-RECEIPT-01'}).expect(400);
      await custodian({status: 'sent', note: 'CUST-SENT-01'}).expect(200);
      await custodian({status: 'confirmed', note: 'CUST-RECEIPT-01'}).expect(200);

      const failingAudit = vi.spyOn(app.get(AuditService), 'record').mockRejectedValueOnce(new Error('test audit failure'));
      try {
        await settle().expect(500);
      } finally {
        failingAudit.mockRestore();
      }
      expect(await prisma.tradeOrder.findUnique({where: {id: orderId}})).toMatchObject({status: 'ts_confirmed'});
      expect(await prisma.lifecyclePosition.count({where: {orderId}})).toBe(0);

      const [first, retry] = await Promise.all([settle().expect(201), settle().expect(201)]);
      const posId = first.body.id;
      expect(retry.body.id).toBe(posId);
      expect(first.body).toMatchObject({initialPrice: 142.1234, nextObservationDate: '2020-02-05'});
      await sys.post(`${orderApi}/settle`).set('Authorization', auth(desk.token)).send({isin: 'XS2999887800'}).expect(400);
      expect(await prisma.auditLog.count({where: {targetId: orderId, action: 'ORDER_SETTLE'}})).toBe(1);
      const observe = (body: object) => sys.post(`/api/positions/${posId}/observe`).set('Authorization', auth(issuer.token)).send(body);
      const reading = {date: '2020-02-05', observedPricePct: 102, sourceRef: 'CALC-RECEIPT-01'};
      await observe({...reading, date: '2020-02-03'}).expect(400);
      await observe({...reading, sourceRef: ''}).expect(400);
      const recorded = await Promise.all([observe(reading).expect(201), observe(reading).expect(201)]);
      for (const result of recorded) expect(result.body).toMatchObject({status: 'active', currentPeriod: 1, nextObservationDate: '2020-03-05'});
      await observe({...reading, observedPricePct: 103}).expect(409);
      expect(await prisma.positionObservation.count({where: {positionId: posId}})).toBe(1);
      expect(await prisma.auditLog.count({where: {targetId: posId, action: 'LIFECYCLE_OBS'}})).toBe(1);
    } finally {
      if (priorDemo === undefined) delete process.env.EC_DEMO_FEATURES;
      else process.env.EC_DEMO_FEATURES = priorDemo;
    }
  });

  it('订单全流程闭环：适当性/BestExec快照 -> 成交前改单与留痕 -> Last Look -> 录入Fixing/Final TS与官方日历 -> 托管推进 -> 起息继承', async () => {
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');
    const jpm = await loginAs('quoter@jpmorgan.com');
    const deskTrader = await loginAs('trader@easyconnect.io');

    // 1. 买方发起询价并自动获得多家发行商报价，选择 JPM 限价下单
    const rfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        endClientId: 'ec-1',
        productId: 'prod-fcn',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息 (Coupon p.a.)',
        solveSuffix: '%',
        notional: 600_000,
        currency: 'USD',
        autoQuote: true,
        terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70'},
      })
      .expect(201);

    const jpmQuote = rfqRes.body.issuerQuotes.find((q: {issuerOrgId: string}) => q.issuerOrgId === 'org-jpm');
    expect(jpmQuote).toBeTruthy();

    const ordRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        rfqId: rfqRes.body.id,
        quoteId: jpmQuote.id,
        endClientId: 'ec-1',
        notional: 600_000,
        denomination: 100_000,
        currency: 'USD',
        orderType: 'LIMIT_PRICE',
        limitUnderlying: 'NVDA.US',
        limitPrice: 138,
      })
      .expect(201);

    const ordId = ordRes.body.id as string;
    expect(ordRes.body.status).toBe('pending_last_look');
    expect(ordRes.body.placedByMode).toBe('agency');
    expect(ordRes.body.suitabilityStatus).toBe('passed');
    expect(Array.isArray(ordRes.body.bestExecutionSnapshot)).toBe(true);
    expect(ordRes.body.bestExecutionSnapshot.length).toBeGreaterThanOrEqual(1);
    expect(ordRes.body.modifications.length).toBe(1);

    // 2. 未成交前：买方修改限价并上传 Indicative TS
    const amendRes = await request(app.getHttpServer())
      .patch(`/api/orders/${ordId}/amend`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        reason: '盘中回调，客户要求下调限价至 135',
        limitPrice: 135,
      })
      .expect(200);
    expect(amendRes.body.limitPrice).toBe(135);
    expect(amendRes.body.modifications[0].reason).toContain('下调限价');
    expect(amendRes.body.modifications[0].changes.some((c: {field: string}) => c.field === 'limitPrice')).toBe(true);

    // 买方上传 Indicative TS 允许；买方上传 Final TS 必须 403 拦截
    await request(app.getHttpServer())
      .post(`/api/orders/${ordId}/documents`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({type: 'indicative_ts', name: 'Indicative_TS_FCN_NVDA.pdf', note: '已发客户审阅'})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/orders/${ordId}/documents`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({type: 'final_ts', name: 'Fake_Final_TS.pdf'})
      .expect(403);

    // 3. 发行商 Last Look 确认成交 -> 进入 confirmed（待定盘与出 TS）
    const confirmedRes = await request(app.getHttpServer())
      .post(`/api/orders/${ordId}/last-look`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({action: 'confirm'})
      .expect(201);
    expect(confirmedRes.body.status).toBe('confirmed');
    // 发行商视角隐藏 Best Execution 与客户名
    expect(confirmedRes.body.bestExecutionSnapshot).toBeUndefined();
    expect(confirmedRes.body.endClientName).toContain('匿名');

    // 4. 成交后禁止买方修改名义本金/限价（403）和撤单（400）
    await request(app.getHttpServer())
      .patch(`/api/orders/${ordId}/amend`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({reason: '试图改金额', notional: 800_000})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/orders/${ordId}/cancel`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({reason: '成交后试图撤单'})
      .expect(400);

    // 5. 发行商录入期初定盘价 Fixing、分配 ISIN/Valoren、上传 Final TS 并微调第 1 期官方观察日 -> ts_confirmed
    const tsRes = await request(app.getHttpServer())
      .post(`/api/orders/${ordId}/confirm-ts`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({
        isin: 'XS2999887766',
        valoren: '13998877',
        fixingPrices: {'NVDA.US': 140.5, 'AAPL.US': 230.2},
        tradeDate: '2026-12-03',
        issueDate: '2026-12-10',
        finalValuationDate: '2027-06-10',
        maturityDate: '2027-06-14',
        officialSchedule: [
          {period: 1, scheduledDate: '2027-01-10', adjustedDate: '2027-01-12', koPct: 100, note: 'Final TS 官方日历'},
        ],
        finalTsDocument: {
          name: 'Final_TS_XS2999887766.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 128_000,
        },
        reason: '正式出具 Final TS 与定盘价',
      })
      .expect(201);
    expect(tsRes.body.status).toBe('ts_confirmed');
    expect(tsRes.body.isin).toBe('XS2999887766');
    expect(tsRes.body.fixingPrices['NVDA.US']).toBe(140.5);
    expect(tsRes.body.documents.some((d: {type: string}) => d.type === 'final_ts')).toBe(true);

    // 6. 买方/分销台推进托管指令状态（not_sent -> sent -> confirmed）
    const custSent = await request(app.getHttpServer())
      .patch(`/api/orders/${ordId}/custodian`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({status: 'sent', note: '已发交割指令给 UBS CH'})
      .expect(200);
    expect(custSent.body.custodianStatus).toBe('sent');
    expect(custSent.body.custodianSentAt).toBeTruthy();

    const custConfirmed = await request(app.getHttpServer())
      .patch(`/api/orders/${ordId}/custodian`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({status: 'confirmed', note: 'UBS CH 确认扣款入券'})
      .expect(200);
    expect(custConfirmed.body.custodianStatus).toBe('confirmed');

    // 7. 起息入存续 -> 自动沿用 Final TS 锁定的定盘价 140.5 与官方首期观察日 2027-01-12
    const settleRes = await request(app.getHttpServer())
      .post(`/api/orders/${ordId}/settle`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({})
      .expect(201);
    expect(settleRes.body.isin).toBe('XS2999887766');
    expect(settleRes.body.initialPrice).toBe(140.5);
    expect(settleRes.body.nextObservationDate).toBe('2027-01-12');
  });

  it('母单拆分子单（Block Allocation）与存续提前平仓（Unwind）闭环', async () => {
    const deskTrader = await loginAs('trader@easyconnect.io');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');
    const jpm = await loginAs('quoter@jpmorgan.com');

    // 1. 补录一笔 100 万 USD 的已成交母单（未指定客户）
    const parentRes = await request(app.getHttpServer())
      .post('/api/orders/offline')
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({
        source: 'external',
        buyerOrgId: 'org-eam-1',
        issuerOrgId: 'org-jpm',
        productCode: 'FCN',
        productName: 'FCN',
        underlying: 'NVDA.US',
        tenor: '6',
        currency: 'USD',
        notional: 1_000_000,
        denomination: 100_000,
        clientPrice: 12.5,
        nakedPrice: 13.5,
        uf: 1.0,
        isin: 'XS2911002233',
      })
      .expect(201);
    const parentId = parentRes.body.id as string;

    // 总额不等于 100 万被拒 (400)
    await request(app.getHttpServer())
      .post(`/api/orders/${parentId}/split`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        allocations: [
          {endClientId: 'ec-1', notional: 500_000},
          {endClientId: 'ec-2', notional: 400_000},
        ],
      })
      .expect(400);

    // 正常拆分为 60 万 (ec-1) + 40 万 (ec-2)
    const splitRes = await request(app.getHttpServer())
      .post(`/api/orders/${parentId}/split`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        reason: '母单按客户出资比例拆分',
        allocations: [
          {endClientId: 'ec-1', notional: 600_000},
          {endClientId: 'ec-2', notional: 400_000},
        ],
      })
      .expect(201);
    expect(splitRes.body).toHaveLength(2);
    expect(splitRes.body[0].parentOrderId).toBe(parentId);
    expect(splitRes.body[0].isin).toBe('XS2911002233');

    // 已拆分的母单不可直接起息 (400)
    await request(app.getHttpServer())
      .post(`/api/orders/${parentId}/settle`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({})
      .expect(400);

    // 第一笔子单独立起息 -> 生成持仓
    const childPosRes = await request(app.getHttpServer())
      .post(`/api/orders/${splitRes.body[0].id}/settle`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({})
      .expect(201);
    const childPosId = childPosRes.body.id as string;
    expect(childPosRes.body.notional).toBe(600_000);

    // 2. 对该持仓发起提前平仓（Unwind）卖单 -> 发行商确认 -> 结算自动结清持仓为 early_redeemed
    const unwindOrd = await request(app.getHttpServer())
      .post('/api/orders/unwind')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        positionId: childPosId,
        notional: 600_000,
        unwindPrice: 98.8,
        reason: '客户提前止盈退出',
      })
      .expect(201);
    expect(unwindOrd.body.direction).toBe('unwind');
    expect(unwindOrd.body.status).toBe('pending_last_look');

    await request(app.getHttpServer())
      .post(`/api/orders/${unwindOrd.body.id}/last-look`)
      .set('Authorization', `Bearer ${jpm.token}`)
      .send({action: 'confirm'})
      .expect(201);

    const unwindSettledPos = await request(app.getHttpServer())
      .post(`/api/orders/${unwindOrd.body.id}/settle`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({})
      .expect(201);
    expect(unwindSettledPos.body.status).toBe('early_redeemed');
  });

  it('终端客户自主下单角色（buyer_end_client）数据硬隔离、自主下单/改限价/撤单与越权全面拦截', async () => {
    const endClientUser = await loginAs('zhang@familytrust.hk');
    expect(endClientUser.user.roleCode).toBe('buyer_end_client');
    expect(endClientUser.user.linkedEndClientId).toBe('ec-1');
    expect(endClientUser.user.canViewInternalPrice).toBe(false);

    // 1. bootstrap 仅见本人 ec-1，看不到同机构其他客户 ec-2
    const boot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .expect(200);
    expect(boot.body.endClients.map((c: {id: string}) => c.id)).toEqual(['ec-1']);
    expect(boot.body.orders.every((o: {endClientId: string}) => o.endClientId === 'ec-1')).toBe(true);
    expect(boot.body.positions.every((p: {endClientId: string}) => p.endClientId === 'ec-1')).toBe(true);

    // 2. 试图替他人客户 ec-2 发起询价 -> 403
    await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({
        endClientId: 'ec-2',
        productId: 'prod-fcn',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息 (Coupon p.a.)',
        solveSuffix: '%',
        notional: 300_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70'},
      })
      .expect(403);

    // 3. 自主发起本人询价并下单 -> 自动锁定 ec-1，placedByMode = 'self_directed'
    const selfRfq = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({
        productId: 'prod-fcn',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息 (Coupon p.a.)',
        solveSuffix: '%',
        notional: 300_000,
        currency: 'USD',
        autoQuote: true,
        terms: {underlying: 'NVDA.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70'},
      })
      .expect(201);
    expect(selfRfq.body.endClientId).toBe('ec-1');

    const quote = selfRfq.body.issuerQuotes[0];
    const selfOrd = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({
        rfqId: selfRfq.body.id,
        quoteId: quote.id,
        notional: 300_000,
        currency: 'USD',
        orderType: 'LIMIT_PRICE',
        limitUnderlying: 'NVDA.US',
        limitPrice: 130,
      })
      .expect(201);
    expect(selfOrd.body.endClientId).toBe('ec-1');
    expect(selfOrd.body.placedByMode).toBe('self_directed');
    expect(selfOrd.body.nakedPrice).toBe(0);

    // 4. 试图篡改终端客户、审批、拆单 -> 全部 403
    await request(app.getHttpServer())
      .patch(`/api/orders/${selfOrd.body.id}/amend`)
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({reason: '试图换客户', endClientId: 'ec-2'})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/orders/${selfOrd.body.id}/approve`)
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({approved: true})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/orders/${selfOrd.body.id}/split`)
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({allocations: [{endClientId: 'ec-1', notional: 150_000}, {endClientId: 'ec-2', notional: 150_000}]})
      .expect(403);

    // 5. 未成交前允许自己改限价并主动撤单
    const selfAmended = await request(app.getHttpServer())
      .patch(`/api/orders/${selfOrd.body.id}/amend`)
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({reason: '调整限价为 128', limitPrice: 128})
      .expect(200);
    expect(selfAmended.body.limitPrice).toBe(128);

    const selfCancelled = await request(app.getHttpServer())
      .post(`/api/orders/${selfOrd.body.id}/cancel`)
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({reason: '暂不交易，自行撤单'})
      .expect(201);
    expect(selfCancelled.body.status).toBe('cancelled');
  });

  it('无发行商人工登录闭环：自有直签合约由买方机构管理员代录/触发投行 API，平台分销合约严格仅限分销台推进', async () => {
    const endClientUser = await loginAs('zhang@familytrust.hk');
    const buyerAdvisor = await loginAs('alice.pm@helvetia-eam.ch');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');
    const deskTrader = await loginAs('trader@easyconnect.io');

    // 先准备一条同时包含「自有合约 (own)」与「平台合约 (platform)」报价的询价
    const rfqRes = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        endClientId: 'ec-1',
        productId: 'prod-fcn',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息 (Coupon p.a.)',
        solveSuffix: '%',
        notional: 300_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70'},
      })
      .expect(201);

    const quotes: Array<{id: string; contractId?: string}> = rfqRes.body.issuerQuotes || [];
    // 同一模式可能还有仅询价合约，不能依赖报价数组的数据库返回顺序。
    const ownQuote = quotes.find((q) => q.contractId === 'ctr-eam-own');
    const platformQuote = quotes.find((q) => q.contractId === 'ctr-eam-platform');
    expect(ownQuote).toBeTruthy();
    expect(platformQuote).toBeTruthy();

    // 1. 终端客户通过「自有直签合约 (own)」自主下单（低于审批阈值直接进入 pending_last_look）
    const ownOrderRes = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({rfqId: rfqRes.body.id, quoteId: ownQuote!.id, notional: 300_000, currency: 'USD'})
      .expect(201);
    expect(ownOrderRes.body.contractMode).toBe('own');
    expect(ownOrderRes.body.status).toBe('pending_last_look');

    // 1a. 终端客户本人和普通投顾尝试代录成交 / 模拟 API 均严格 403
    await request(app.getHttpServer())
      .post(`/api/orders/${ownOrderRes.body.id}/last-look`)
      .set('Authorization', `Bearer ${endClientUser.token}`)
      .send({action: 'confirm'})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/orders/${ownOrderRes.body.id}/last-look`)
      .set('Authorization', `Bearer ${buyerAdvisor.token}`)
      .send({action: 'confirm'})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/orders/${ownOrderRes.body.id}/simulate-issuer-api`)
      .set('Authorization', `Bearer ${buyerAdvisor.token}`)
      .send({step: 'fill'})
      .expect(403);

    // 1b. 买方机构管理员无需发行商登录，直接触发投行 API 自动回执成交 -> 自动定盘出 Final TS -> 确认起息
    const ownFilled = await request(app.getHttpServer())
      .post(`/api/orders/${ownOrderRes.body.id}/simulate-issuer-api`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({step: 'fill'})
      .expect(201);
    expect(ownFilled.body.status).toBe('confirmed');

    const ownTs = await request(app.getHttpServer())
      .post(`/api/orders/${ownOrderRes.body.id}/simulate-issuer-api`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({step: 'confirm_ts'})
      .expect(201);
    expect(ownTs.body.status).toBe('ts_confirmed');
    expect(ownTs.body.isin).toMatch(/^XS/);
    expect((ownTs.body.documents || []).some((d: {type: string}) => d.type === 'final_ts')).toBe(true);

    const ownSettled = await request(app.getHttpServer())
      .post(`/api/orders/${ownOrderRes.body.id}/settle`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({})
      .expect(201);
    expect(ownSettled.body.status).toBe('active');

    // 2. 买方机构通过「平台分销合约 (platform)」再下一单（新询价）
    const rfq2 = await request(app.getHttpServer())
      .post('/api/rfqs')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        endClientId: 'ec-1',
        productId: 'prod-fcn',
        productCode: 'FCN',
        productName: 'FCN',
        solveKey: 'couponPA',
        solveTitle: '年化票息 (Coupon p.a.)',
        solveSuffix: '%',
        notional: 250_000,
        currency: 'USD',
        terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6', strike: '80', ko: '100', kiType: 'AKI', ki: '70'},
      })
      .expect(201);
    const platQuote2 = (rfq2.body.issuerQuotes || []).find((q: {contractMode?: string}) => q.contractMode === 'platform');
    expect(platQuote2).toBeTruthy();

    const platOrder = await request(app.getHttpServer())
      .post('/api/orders/from-rfq')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({rfqId: rfq2.body.id, quoteId: platQuote2.id, endClientId: 'ec-1', notional: 250_000, currency: 'USD'})
      .expect(201);
    expect(platOrder.body.contractMode).toBe('platform');

    // 2a. 平台分销合约严禁买方机构管理员越权代录成交或模拟 API -> 403
    await request(app.getHttpServer())
      .post(`/api/orders/${platOrder.body.id}/last-look`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({action: 'confirm'})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/orders/${platOrder.body.id}/simulate-issuer-api`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({step: 'fill'})
      .expect(403);

    // 2b. 分销台交易员可人工代录外部凭证号（Bloomberg/Email）确认成交，买方随后尝试定盘仍 403
    const platFilled = await request(app.getHttpServer())
      .post(`/api/orders/${platOrder.body.id}/last-look`)
      .set('Authorization', `Bearer ${deskTrader.token}`)
      .send({action: 'confirm', externalRef: 'Bloomberg IB #88412'})
      .expect(201);
    expect(platFilled.body.status).toBe('confirmed');
    expect(
      (platFilled.body.modifications || []).some((m: {reason?: string}) => String(m.reason || '').includes('Bloomberg IB #88412')),
    ).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/orders/${platOrder.body.id}/confirm-ts`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({autoFetchMarketFixing: true})
      .expect(403);
  });

  it('大数据量服务端分页检索 + 自定义模板持久化 CRUD + 真 Excel(.xlsx)/CSV 导出与三边防泄露校验', async () => {
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');
    const deskAdmin = await loginAs('admin@easyconnect.io');

    // 1. 服务端分页检索询价与订单
    const rfqPage = await request(app.getHttpServer())
      .get('/api/rfqs?page=1&pageSize=2&keyword=FCN')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    expect(rfqPage.body.page).toBe(1);
    expect(rfqPage.body.pageSize).toBe(2);
    expect(rfqPage.body.items.length).toBeLessThanOrEqual(2);
    expect(rfqPage.body.total).toBeGreaterThanOrEqual(1);

    const ordPage = await request(app.getHttpServer())
      .get('/api/orders?page=1&pageSize=3')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .expect(200);
    expect(ordPage.body.items.length).toBeLessThanOrEqual(3);
    expect(ordPage.body.total).toBeGreaterThanOrEqual(1);

    // 2. 买方试图创建包含内部裸价的导出模板 -> 严格 403 拦截
    await request(app.getHttpServer())
      .post('/api/exports/templates')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        module: 'order',
        name: '违规模板',
        scope: 'personal',
        columns: [{key: 'code'}, {key: 'nakedPrice'}, {key: 'uf'}],
      })
      .expect(403);

    // 3. 买方创建合法自定义排序的机构共享模板（自定义中文/英文列头）
    const createdTpl = await request(app.getHttpServer())
      .post('/api/exports/templates')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        module: 'order',
        name: 'Helvetia 客户对账模板',
        scope: 'org',
        isDefault: true,
        columns: [
          {key: 'endClientName', label: 'Client Name'},
          {key: 'code', label: 'Order Code'},
          {key: 'clientPrice', label: 'Client Price'},
        ],
      })
      .expect(201);
    expect(createdTpl.body.isDefault).toBe(true);
    expect(createdTpl.body.columns[0]).toEqual({key: 'endClientName', label: 'Client Name'});

    // 4. 查询模板列表能看到新建模板和系统预设
    const tplList = await request(app.getHttpServer())
      .get('/api/exports/templates?module=order')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
    expect(tplList.body.templates.some((t: {id: string}) => t.id === createdTpl.body.id)).toBe(true);
    expect(tplList.body.fields.some((f: {key: string}) => f.key === 'nakedPrice')).toBe(false);

    // 5. 买方下载 CSV（按自定义列顺序）& 分销台下载真 Excel (.xlsx 含内部毛利列)
    const csvRes = await request(app.getHttpServer())
      .post('/api/exports/download')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        module: 'order',
        format: 'csv',
        columns: createdTpl.body.columns,
        templateName: createdTpl.body.name,
      })
      .expect(201);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Client Name,Order Code,Client Price');

    const xlsxRes = await request(app.getHttpServer())
      .post('/api/exports/download')
      .set('Authorization', `Bearer ${deskAdmin.token}`)
      .send({
        module: 'rfq',
        format: 'xlsx',
        columns: [{key: 'code'}, {key: 'productName'}, {key: 'bestClientPrice'}, {key: 'bestNakedPrice'}, {key: 'bestUf'}],
      })
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(201);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');
    // PK zip 文件头校验（真 xlsx 二进制）
    expect((xlsxRes.body as Buffer).subarray(0, 2).toString('utf8')).toBe('PK');

    // 6. 更新并删除模板
    await request(app.getHttpServer())
      .patch(`/api/exports/templates/${createdTpl.body.id}`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({name: 'Helvetia 客户对账模板 v2'})
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/exports/templates/${createdTpl.body.id}`)
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .expect(200);
  });

  it('workspace bootstrap 不拉全量列表；summary / rfqs / orders / positions 分页均返回 stats', async () => {
    const buyer = await loginAs('alice.pm@helvetia-eam.ch');

    const full = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);
    expect(Array.isArray(full.body.rfqs)).toBe(true);
    expect(Array.isArray(full.body.orders)).toBe(true);
    expect(Array.isArray(full.body.positions)).toBe(true);

    const lite = await request(app.getHttpServer())
      .get('/api/bootstrap?mode=workspace')
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);
    expect(lite.body.rfqs).toEqual([]);
    expect(lite.body.orders).toEqual([]);
    expect(lite.body.positions).toEqual([]);
    expect(Array.isArray(lite.body.orgs)).toBe(true);
    expect(lite.body.catalog).toBeTruthy();

    const summary = await request(app.getHttpServer())
      .get('/api/workspace/summary')
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);
    expect(summary.body.badges).toBeTruthy();
    expect(typeof summary.body.counts.rfqs).toBe('number');
    expect(typeof summary.body.counts.orders).toBe('number');
    expect(typeof summary.body.counts.positions).toBe('number');

    const rfqs = await request(app.getHttpServer())
      .get('/api/rfqs?page=1&pageSize=5')
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);
    expect(rfqs.body.items.length).toBeLessThanOrEqual(5);
    expect(rfqs.body.stats).toMatchObject({
      total: expect.any(Number),
      pending: expect.any(Number),
      quoted: expect.any(Number),
      ordered: expect.any(Number),
    });
    expect(rfqs.body.stats.total).toBeGreaterThanOrEqual(rfqs.body.total);

    const orders = await request(app.getHttpServer())
      .get('/api/orders?page=1&pageSize=5')
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);
    expect(orders.body.items.length).toBeLessThanOrEqual(5);
    expect(orders.body.stats.total).toBeGreaterThanOrEqual(0);
    expect(typeof orders.body.stats.pendingApproval).toBe('number');
    expect(typeof orders.body.stats.readyFixing).toBe('number');

    const positions = await request(app.getHttpServer())
      .get('/api/positions?page=1&pageSize=5')
      .set('Authorization', `Bearer ${buyer.token}`)
      .expect(200);
    expect(positions.body.items.length).toBeLessThanOrEqual(5);
    expect(positions.body.stats).toMatchObject({
      total: expect.any(Number),
      active: expect.any(Number),
      closed: expect.any(Number),
      notional: expect.any(Number),
    });
  });
});
