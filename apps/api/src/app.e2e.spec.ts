import 'reflect-metadata';
import {INestApplication} from '@nestjs/common';
import {Test} from '@nestjs/testing';
import request from 'supertest';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {AppModule} from './app.module';
import {generateTotpCode} from './modules/auth/crypto.util';
import {DEFAULT_SEED_PASSWORD, SeedService} from './modules/system/seed.service';

describe('EasyConnect 生产认证、TOTP 2FA、多岗位 RBAC 与三边隔离 (PostgreSQL E2E)', () => {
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

  it('行级与岗位权限边界隔离：投顾仅见名下客户、买方管理员不可越权、财务不可报价、覆盖销售不见内部价', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const cio = await loginAs('cio@helvetia-eam.ch');
    const buyerAdmin = await loginAs('admin@helvetia-eam.ch');
    const sales = await loginAs('sales@easyconnect.io');
    const finance = await loginAs('finance@easyconnect.io');

    // Alice (buyer_advisor, dataScope=self) 只看到 ec-1，看不到同事 Ben 的 ec-2
    const aliceBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);
    expect(aliceBoot.body.endClients.map((c: {id: string}) => c.id)).toEqual(['ec-1']);
    expect(aliceBoot.body.rfqs.some((r: {endClientId: string}) => r.endClientId === 'ec-2')).toBe(false);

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

    // Victor CIO (dataScope=org) 看到全机构 ec-1 和 ec-2
    const cioBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${cio.token}`)
      .expect(200);
    expect(cioBoot.body.endClients.map((c: {id: string}) => c.id).sort()).toEqual(['ec-1', 'ec-2']);

    // 买方机构管理员不可开通产品白名单 (403)，不可跨机构建号 (403)
    await request(app.getHttpServer())
      .post('/api/orgs/org-eam-1/toggle-product')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({productCode: 'SHARKFIN'})
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${buyerAdmin.token}`)
      .send({
        email: 'hack@cathaypb.hk',
        displayName: 'Cross Org',
        orgId: 'org-pb-2',
        roleCode: 'buyer_advisor',
      })
      .expect(403);

    // 覆盖销售仅见所覆盖机构 org-eam-1 且看不到内部裸价/UF
    const salesBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${sales.token}`)
      .expect(200);
    expect(salesBoot.body.rfqs.every((r: {buyerOrgId: string}) => r.buyerOrgId === 'org-eam-1')).toBe(true);
    const salesRfq101 = salesBoot.body.rfqs.find((r: {id: string}) => r.id === 'rfq-101');
    expect(salesRfq101.issuerQuotes[0].nakedValue).toBeUndefined();
    expect(salesRfq101.issuerQuotes[0].uf).toBeUndefined();

    // 财务岗位可见订单内部价与 UF，但无权释放报价 (403)
    const finBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${finance.token}`)
      .expect(200);
    expect(finBoot.body.orders.length).toBeGreaterThan(0);
    expect(finBoot.body.orders[0].uf).toBeGreaterThan(0);

    await request(app.getHttpServer())
      .post('/api/rfqs/rfq-101/release')
      .set('Authorization', `Bearer ${finance.token}`)
      .send({quoteId: 'iq-101-jpm', ufPercent: 1.0})
      .expect(403);
  });

  it('真实多角色账号跑通全业务闭环：投顾询价 -> 交易台拆单 -> 报价员回价 -> 交易台加UF释放 -> 投顾下单 -> CIO审批 -> 报价员Last Look -> 发行运营起息 -> 计算代理人敲出', async () => {
    const alice = await loginAs('alice.pm@helvetia-eam.ch');
    const cio = await loginAs('cio@helvetia-eam.ch');
    const trader = await loginAs('trader@easyconnect.io');
    const jpmQuoter = await loginAs('quoter@jpmorgan.com');
    const jpmOps = await loginAs('ops@jpmorgan.com');
    const jpmCalc = await loginAs('calc@jpmorgan.com');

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

    // 3. JPM 报价员查看收件箱（隐去终端客户）并回传裸价 15.0%
    const quoterBoot = await request(app.getHttpServer())
      .get('/api/bootstrap')
      .set('Authorization', `Bearer ${jpmQuoter.token}`)
      .expect(200);
    const jpmRfq = quoterBoot.body.rfqs.find((r: {id: string}) => r.id === rfqId);
    expect(jpmRfq.endClientName).toBe('（未披露终端客户）');
    expect(jpmRfq.issuerQuotes).toHaveLength(1);

    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/reply`)
      .set('Authorization', `Bearer ${jpmQuoter.token}`)
      .send({issuerOrgId: 'org-jpm', action: 'quote', nakedValue: 15.0, validUntil: '2026-12-01 18:00'})
      .expect(201);

    // 4. 分销台交易台加 1.5% UF 释放对客价 12.0%
    await request(app.getHttpServer())
      .post(`/api/rfqs/${rfqId}/release`)
      .set('Authorization', `Bearer ${trader.token}`)
      .send({quoteId: jpmRfq.issuerQuotes[0].id, ufPercent: 1.5})
      .expect(201);

    // 5. Alice 下单（1.2M 触发审批）-> Alice 无审批权(403) -> CIO 审批通过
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
      .set('Authorization', `Bearer ${cio.token}`)
      .send({approved: true})
      .expect(201);

    // 6. JPM 报价员 Last Look 确认 -> JPM 发行运营赋 ISIN 并起息（报价员无起息权限 403）
    await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/last-look`)
      .set('Authorization', `Bearer ${jpmQuoter.token}`)
      .send({action: 'confirm'})
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/settle`)
      .set('Authorization', `Bearer ${jpmQuoter.token}`)
      .send({isin: 'XS2900999888', valoren: '13999888'})
      .expect(403);

    const posRes = await request(app.getHttpServer())
      .post(`/api/orders/${orderId}/settle`)
      .set('Authorization', `Bearer ${jpmOps.token}`)
      .send({isin: 'XS2900999888', valoren: '13999888'})
      .expect(201);
    const posId = posRes.body.id as string;
    expect(posRes.body.isin).toBe('XS2900999888');
    expect(posRes.body.buyerOrgName).toBe('（保密）');

    // 7. JPM 计算代理人记录 103% 观察 -> 敲出（发行运营无存续观察权 403）
    await request(app.getHttpServer())
      .post(`/api/positions/${posId}/observe`)
      .set('Authorization', `Bearer ${jpmOps.token}`)
      .send({observedPricePct: 103, date: '2027-01-01'})
      .expect(403);

    const obsRes = await request(app.getHttpServer())
      .post(`/api/positions/${posId}/observe`)
      .set('Authorization', `Bearer ${jpmCalc.token}`)
      .send({observedPricePct: 103, date: '2027-01-01'})
      .expect(201);
    expect(obsRes.body.status).toBe('knocked_out');

    // 8. 平台管理员可在审计日志中追溯全链路个人操作记录
    const admin = await loginAs('admin@easyconnect.io');
    const logs = await request(app.getHttpServer())
      .get('/api/audit-logs?limit=20')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(logs.body.some((l: {action: string; actorEmail?: string}) => l.action === 'LIFECYCLE_OBS' && l.actorEmail === 'calc@jpmorgan.com')).toBe(true);
  });
});
