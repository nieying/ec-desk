import {expect, test} from '@playwright/test';
import {ACCOUNTS, API_URL, apiLogin, uiLogin} from './helpers';

for (const width of [1440, 375]) {
  test(`订单定盘可录入逐期官方日历（${width}px）`, async ({page, request}, testInfo) => {
    const token = await apiLogin(request, ACCOUNTS.deskAdmin);
    const order = await request.post(`${API_URL}/orders/offline`, {
      headers: {Authorization: `Bearer ${token}`},
      data: {
        source: 'external', buyerOrgId: 'org-eam-1', endClientId: 'ec-1', issuerOrgId: 'org-jpm',
        productCode: 'FCN', productName: 'FCN', underlying: 'NVDA.US', tenor: '2', currency: 'USD',
        notional: 100_000, clientPrice: 12, nakedPrice: 11, uf: 1,
      },
    });
    expect(order.ok()).toBe(true);
    const {id} = await order.json();

    await page.setViewportSize({width, height: 900});
    await uiLogin(page, ACCOUNTS.deskAdmin);
    await page.goto('/desk/orders');
    await page.getByTestId(`btn-order-detail-${id}`).click();
    await page.getByTestId('tab-order-ts').click();
    const calendar = page.getByPlaceholder('按期次每行填写：原定日,实际观察日,敲出水平（选填）');
    await expect(calendar).toBeVisible();
    const formDate = (label: string) => page.locator('.field').filter({has: page.getByText(label, {exact: true})})
      .locator('input').inputValue({timeout: 5000});
    const issueDate = await formDate('起息日 (Issue Date)');
    const finalDate = await formDate('最终估值日 (Final Valuation)');
    const first = new Date(`${issueDate}T00:00:00Z`);
    first.setUTCMonth(first.getUTCMonth() + 1);
    const scheduledDate = first.toISOString().slice(0, 10);
    first.setUTCDate(first.getUTCDate() + 1);
    const adjustedDate = first.toISOString().slice(0, 10);
    await calendar.fill(`${scheduledDate},${adjustedDate},105\n${finalDate}`);
    await page.getByTestId('input-final-ts-file').setInputFiles({
      name: 'final-ts-sample.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(128 * 1024, '%PDF-1.4\n'),
    });
    await expect(page.getByTitle('final-ts-sample.pdf')).toBeVisible({timeout: 5000});
    await calendar.scrollIntoViewIfNeeded();
    await page.screenshot({path: testInfo.outputPath(`official-calendar-${width}.png`)});

    const confirmation = page.waitForResponse((response) =>
      response.url().endsWith(`/orders/${id}/confirm-ts`) && response.request().method() === 'POST', {timeout: 10_000});
    await page.getByTestId('btn-confirm-ts').click();
    const confirmed = await confirmation;
    expect(confirmed.ok()).toBe(true);
    const body = await confirmed.json();
    expect(body.documents).toEqual(expect.arrayContaining([expect.objectContaining({name: 'final-ts-sample.pdf', sizeBytes: 128 * 1024})]));
    expect(body.officialSchedule).toEqual([
      {period: 1, scheduledDate, adjustedDate, koPct: 105},
      {period: 2, scheduledDate: finalDate, adjustedDate: finalDate},
    ]);

    await page.goto('/desk/lifecycle');
    const active = page.locator(width === 375 ? 'article.pos-card' : 'tr.pos-tr')
      .filter({has: page.getByTestId(/^btn-eval-market-/)}).first();
    if (width === 375) await active.getByRole('button', {name: /^观察记录\(\d+\)$/}).click();
    else await active.getByTitle('展开观察记录').click();
    const source = page.getByPlaceholder('计算代理回执来源');
    await expect(source).toBeVisible();
    await expect(page.getByTestId('btn-record-obs')).toBeDisabled();
    await source.scrollIntoViewIfNeeded();
    await page.screenshot({path: testInfo.outputPath(`observation-evidence-${width}.png`)});
  });
}
