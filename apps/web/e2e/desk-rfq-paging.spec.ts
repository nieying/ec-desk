import {expect, test} from '@playwright/test';
import {ACCOUNTS, API_URL, apiLogin, uiLogin} from './helpers';

test('分销台询价翻页选单、写入刷新、搜索乱序与错误重试', async ({page, request}) => {
  const token = await apiLogin(request, ACCOUNTS.deskAdmin);
  const firstPage = await request.get(`${API_URL}/rfqs?pageSize=1`, {headers: {Authorization: `Bearer ${token}`}});
  expect(firstPage.ok()).toBe(true);
  const [sample] = (await firstPage.json()).items;
  expect(sample).toBeTruthy();

  await uiLogin(page, ACCOUNTS.deskAdmin);
  const stats = {total: 11, pending: 11, submitted: 10, inquiring: 1, released: 0, quoted: 0, ordered: 0, expired: 0, closed: 0};
  const head = {...sample, id: 'stage3-rfq-head', code: 'RFQ-STAGE3-FIRST', status: 'submitted', issuerQuotes: []};
  const deep = {...head, id: 'stage3-rfq-deep', code: 'RFQ-STAGE3-DEEP'};
  const released = {
    ...deep, status: 'released', solveKey: 'notePrice', releasedQuoteId: 'deep-quote',
    issuerQuotes: [{id: 'deep-quote', issuerOrgId: 'org-jpm', issuerName: 'JPM', clientPrice: 97.25, status: 'released'}],
  };
  let dispatches = 0;
  let fail = true;
  let releaseSlowResponse!: () => void;
  const slowResponse = new Promise<void>((resolve) => { releaseSlowResponse = resolve; });
  let sawSlowRequest!: () => void;
  const slowRequest = new Promise<void>((resolve) => { sawSlowRequest = resolve; });
  await page.route(/\/api\/rfqs\?/, async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('pageSize') !== '10') return route.continue();
    const pageNumber = Number(params.get('page'));
    const keyword = params.get('keyword');
    if (keyword === 'slow') {
      sawSlowRequest();
      await slowResponse;
    }
    if (keyword === 'retry' && fail) {
      fail = false;
      return route.fulfill({status: 503, json: {message: '询价队列暂时无法访问'}});
    }
    const result = keyword === 'marketplace' ? released : dispatches ? {...deep, status: 'inquiring'} : deep;
    const items = keyword === 'slow' || (!keyword && pageNumber === 1) ? [head] : [result];
    return route.fulfill({json: {items, page: pageNumber, pageSize: 10, total: keyword ? 1 : 11, stats}});
  });
  await page.route('**/api/rfqs/stage3-rfq-deep/dispatch', (route) => {
    dispatches++;
    return route.fulfill({status: 201, json: {...deep, status: 'inquiring'}});
  });

  await page.goto('/desk/rfq');
  await expect(page.getByRole('heading', {name: /RFQ-STAGE3-FIRST/})).toBeVisible();
  await page.locator('.el-pager .number').filter({hasText: /^2$/}).click();
  await expect(page.getByRole('heading', {name: /RFQ-STAGE3-DEEP/})).toBeVisible();
  await expect(page.getByRole('heading', {name: /RFQ-STAGE3-FIRST/})).toHaveCount(0);
  await page.getByTestId('btn-dispatch-rfq').click();
  await expect(page.locator('.row-card')).toContainText('询价中');
  expect(dispatches).toBe(1);

  const keyword = page.getByPlaceholder(/搜单号/);
  await keyword.fill('slow');
  await slowRequest;
  await keyword.fill('fast');
  const firstPageRequest = await page.waitForRequest((req) => new URL(req.url()).searchParams.get('keyword') === 'fast');
  expect(new URL(firstPageRequest.url()).searchParams.get('page')).toBe('1');
  await expect(page.getByRole('heading', {name: /RFQ-STAGE3-DEEP/})).toBeVisible();
  const slowFinished = page.waitForResponse((response) => new URL(response.url()).searchParams.get('keyword') === 'slow');
  releaseSlowResponse();
  await (await slowFinished).finished();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByRole('heading', {name: /RFQ-STAGE3-DEEP/})).toBeVisible();
  await expect(page.getByRole('heading', {name: /RFQ-STAGE3-FIRST/})).toHaveCount(0);
  await expect(page.getByText('1 / 11 笔', {exact: true})).toBeVisible();

  await keyword.fill('retry');
  await expect(page.getByRole('alert').filter({hasText: '询价队列暂时无法访问'})).toBeVisible();
  await page.getByRole('button', {name: '重新加载'}).click();
  await expect(page.getByRole('heading', {name: /RFQ-STAGE3-DEEP/})).toBeVisible();
  await expect(page.getByRole('button', {name: '重新加载'})).toHaveCount(0);

  await page.route('**/api/listings', (route) => route.fulfill({status: 201, json: {code: 'MKT-RFQ-STAGE3'}}));
  await keyword.fill('marketplace');
  await page.getByRole('button', {name: '挂出 Marketplace 跟单'}).click();
  const launch = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/listings' && req.method() === 'POST');
  await page.getByRole('button', {name: '确认上架'}).click();
  expect((await launch).postDataJSON()).toMatchObject({
    rfqId: deep.id, quoteId: 'deep-quote', clientNotePrice: 97.25,
  });
  await expect(page).toHaveURL(/\/desk\/marketplace$/);
});
