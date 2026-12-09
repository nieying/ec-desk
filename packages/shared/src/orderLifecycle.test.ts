import {describe, expect, it} from 'vitest';
import type {TradeOrder} from './types';
import {computeDefaultOrderDates} from './lifecycleEngine';
import {
  applyOrderCancellation,
  buildOrderFieldDiffs,
  calcOrderRevenue,
  canActAsIssuerExecution,
  evaluateOrderSuitability,
  formatOrderModDisplayValue,
  getEditableOrderFields,
  projectOrderForSession,
  resolveBuyerOrderNeedsApproval,
  validateSplitAllocations,
} from './workflow';

const sampleOrder: TradeOrder = {
  id: 'ord-test-1',
  code: 'ORD-261299',
  source: 'rfq',
  direction: 'buy',
  placedByMode: 'agency',
  buyerOrgId: 'org-eam-1',
  buyerOrgName: 'Helvetia EAM',
  endClientId: 'ec-1',
  endClientName: 'Zhang Family Trust',
  custodianOrgId: 'org-cust-ubs',
  custodianName: 'UBS CH',
  custodianStatus: 'not_sent',
  issuerOrgId: 'org-jpm',
  issuerName: 'JPM',
  productCode: 'FCN',
  productName: 'FCN',
  currency: 'USD',
  notional: 1_000_000,
  denomination: 100_000,
  orderType: 'LIMIT_PRICE',
  limitUnderlying: 'NVDA.US',
  limitPrice: 135,
  solveKey: 'couponPA',
  clientPrice: 13.5,
  nakedPrice: 14.5,
  uf: 1.0,
  grossMargin: 1.0,
  ibRebateBps: 20,
  terms: {underlying: 'NVDA.US, AAPL.US', tenor: '6'},
  approvalRequired: false,
  status: 'pending_last_look',
  bestExecutionSnapshot: [
    {issuerOrgId: 'org-jpm', issuerName: 'JPM', clientPrice: 13.5, selected: true},
    {issuerOrgId: 'org-gs', issuerName: 'GS', clientPrice: 13.1, selected: false},
  ],
  createdAt: '2026-12-03 10:00',
};

describe('订单全流程状态机、分阶段可改权限与多场景校验', () => {
  it('未成交前允许撤单（必填原因），已成交/已起息严禁撤单', () => {
    expect(() => applyOrderCancellation(sampleOrder, '  ')).toThrow('撤单必须填写原因');
    const cancelled = applyOrderCancellation(sampleOrder, '市场波动客户取消限价单');
    expect(cancelled.status).toBe('cancelled');

    const confirmedOrder: TradeOrder = {...sampleOrder, status: 'confirmed'};
    expect(() => applyOrderCancellation(confirmedOrder, '后悔了')).toThrow('订单已成交或已关闭');
  });

  it('分阶段修改字段边界：终端客户自助角色不可改客户，成交后买方不可改金额/限价，发行商仅可改定盘/TS', () => {
    const buyerPre = getEditableOrderFields(sampleOrder, 'buyer');
    expect(buyerPre).toContain('notional');
    expect(buyerPre).toContain('limitPrice');
    expect(buyerPre).toContain('endClientId');

    const selfClientPre = getEditableOrderFields(sampleOrder, 'buyer', {isSelfDirectedEndClient: true});
    expect(selfClientPre).toContain('limitPrice');
    expect(selfClientPre).not.toContain('endClientId');

    const confirmedOrder: TradeOrder = {...sampleOrder, status: 'confirmed'};
    const buyerPost = getEditableOrderFields(confirmedOrder, 'buyer');
    expect(buyerPost).toEqual(['endClientId', 'custodianOrgId']);
    expect(buyerPost).not.toContain('notional');
    expect(buyerPost).not.toContain('limitPrice');

    const issuerPost = getEditableOrderFields(confirmedOrder, 'issuer');
    expect(issuerPost).toContain('fixingPrices');
    expect(issuerPost).toContain('isin');
    expect(issuerPost).not.toContain('endClientId');

    const settledOrder: TradeOrder = {...sampleOrder, status: 'settled'};
    expect(getEditableOrderFields(settledOrder, 'buyer')).toEqual([]);
    expect(getEditableOrderFields(settledOrder, 'desk')).toEqual([]);
  });

  it('母单拆分子单严格校验状态、总额守恒与单张面额整除', () => {
    const confirmedOrder: TradeOrder = {...sampleOrder, status: 'confirmed'};

    const ok = validateSplitAllocations(confirmedOrder, [
      {endClientId: 'ec-1', notional: 600_000},
      {endClientId: 'ec-2', notional: 400_000},
    ]);
    expect(ok.valid).toBe(true);

    const badSum = validateSplitAllocations(confirmedOrder, [
      {endClientId: 'ec-1', notional: 600_000},
      {endClientId: 'ec-2', notional: 300_000},
    ]);
    expect(badSum.valid).toBe(false);
    expect(badSum.error).toContain('严格等于母单总额');

    const badDenom = validateSplitAllocations(confirmedOrder, [
      {endClientId: 'ec-1', notional: 550_000},
      {endClientId: 'ec-2', notional: 450_000},
    ]);
    expect(badDenom.valid).toBe(false);
    expect(badDenom.error).toContain('整数倍');

    const badStatus = validateSplitAllocations(sampleOrder, [
      {endClientId: 'ec-1', notional: 500_000},
      {endClientId: 'ec-2', notional: 500_000},
    ]);
    expect(badStatus.valid).toBe(false);
  });

  it('适当性校验能区分 PI 资质、缺失客户与复杂衍生品要求', () => {
    const pass = evaluateOrderSuitability({name: 'Zhang Family Trust', isPI: true, riskLevel: 'R4'}, 'AQ');
    expect(pass.status).toBe('passed');

    const nonPi = evaluateOrderSuitability({name: 'Retail Investor', isPI: false, riskLevel: 'R3'}, 'AQ');
    expect(nonPi.status).toBe('pending');
    expect(nonPi.note).toContain('非专业投资者');

    const noClient = evaluateOrderSuitability(null, 'FCN');
    expect(noClient.status).toBe('pending');
  });

  it('机构审批开关关闭时一律不触发内部审批；开启后按限额 / 复杂结构 / 适当性判定', () => {
    expect(
      resolveBuyerOrderNeedsApproval({
        orderApprovalEnabled: false,
        approvalThresholdUsd: 1_000_000,
        finalNotional: 5_000_000,
        productCode: 'STEP_SCN',
      }),
    ).toBe(false);

    expect(
      resolveBuyerOrderNeedsApproval({
        orderApprovalEnabled: true,
        approvalThresholdUsd: 1_000_000,
        finalNotional: 1_200_000,
        productCode: 'FCN',
      }),
    ).toBe(true);

    expect(
      resolveBuyerOrderNeedsApproval({
        orderApprovalEnabled: true,
        approvalThresholdUsd: 1_000_000,
        finalNotional: 100_000,
        productCode: 'STEP_SCN',
      }),
    ).toBe(true);

    expect(
      resolveBuyerOrderNeedsApproval({
        orderApprovalEnabled: true,
        approvalThresholdUsd: 0,
        finalNotional: 5_000_000,
        productCode: 'FCN',
        mode: 'threshold_only',
      }),
    ).toBe(false);
  });

  it('Modification Log 状态 / 下单方式展示为中文文案', () => {
    expect(formatOrderModDisplayValue('status', 'pending_approval')).toBe('待内部审批');
    expect(formatOrderModDisplayValue('status', 'pending_last_look')).toBe('委托执行 / Last Look');
    expect(formatOrderModDisplayValue('status', 'pending_approval（超限额重审）')).toBe('待内部审批（超限额重审）');
    expect(formatOrderModDisplayValue('orderType', 'MARKET_PRICE')).toContain('市价');
  });

  it('变更 Diff、发行商隐私隔离（隐藏客户与 Best Execution 比价）以及拆单母单不重复计收', () => {
    const diffs = buildOrderFieldDiffs(
      {notional: 1_000_000, limitPrice: 135, status: 'pending_approval'},
      {notional: 1_200_000, limitPrice: 132, status: 'pending_last_look'},
      {notional: '名义本金', limitPrice: '限价', status: '订单状态'},
    );
    expect(diffs).toHaveLength(3);
    expect(diffs[0]).toEqual({field: 'notional', label: '名义本金', oldValue: '1000000', newValue: '1200000'});
    expect(diffs.find((d) => d.field === 'status')).toEqual({
      field: 'status',
      label: '订单状态',
      oldValue: '待内部审批',
      newValue: '委托执行 / Last Look',
    });

    const issuerView = projectOrderForSession(sampleOrder, {
      side: 'issuer',
      buyerOrgId: '',
      issuerOrgId: 'org-jpm',
      deskSeat: '交易台',
    });
    expect(issuerView?.bestExecutionSnapshot).toBeUndefined();
    expect(issuerView?.endClientName).toContain('匿名');
    expect(issuerView?.uf).toBe(0);

    const tsConfirmed = {...sampleOrder, status: 'ts_confirmed' as const};
    expect(calcOrderRevenue(tsConfirmed).ufAmount).toBe(10_000);
    // 已拆分的母单不重复计入收入（由各子单合计计收）
    expect(calcOrderRevenue({...tsConfirmed, isSplitParent: true}).ufAmount).toBe(0);
    // 提前平仓卖单不重复计入首单发行 UF
    expect(calcOrderRevenue({...tsConfirmed, direction: 'unwind'}).ufAmount).toBe(0);
  });

  it('无发行商人工登录时的按合约分权：own 自有合约买方机构管理员可代录，platform 合约仅 Desk/Issuer 可推进', () => {
    const ownOrder = {...sampleOrder, contractMode: 'own' as const};
    const platformOrder = {...sampleOrder, contractMode: 'platform' as const};

    // 自有直签合约：买方非自助机构管理员允许代录，终端客户自助严格禁止
    expect(canActAsIssuerExecution(ownOrder, 'buyer')).toEqual({allowed: true, channel: 'buyer_own_proxy'});
    expect(canActAsIssuerExecution(ownOrder, 'buyer', {isSelfDirectedEndClient: true}).allowed).toBe(false);

    // 平台分销合约：买方严禁代录，Desk 与 Issuer 允许推进
    expect(canActAsIssuerExecution(platformOrder, 'buyer').allowed).toBe(false);
    expect(canActAsIssuerExecution(platformOrder, 'desk')).toEqual({allowed: true, channel: 'desk_proxy'});
    expect(canActAsIssuerExecution(platformOrder, 'issuer')).toEqual({allowed: true, channel: 'issuer_portal'});

    // 自有合约 + 具备定盘权限时，买方在 confirmed 阶段可录 ISIN 与定盘价；平台合约则不可
    const ownEditable = getEditableOrderFields(
      {status: 'confirmed', isSplitParent: false, contractMode: 'own'},
      'buyer',
      {canConfirmTs: true},
    );
    expect(ownEditable).toContain('isin');
    expect(ownEditable).toContain('fixingPrices');

    const platformEditable = getEditableOrderFields(
      {status: 'confirmed', isSplitParent: false, contractMode: 'platform'},
      'buyer',
      {canConfirmTs: true},
    );
    expect(platformEditable).not.toContain('isin');
    expect(platformEditable).not.toContain('fixingPrices');
  });

  it('关键交易日期自动推算：自动跳过交易所周末/节假日并按期限推算起息、估值与到期日', () => {
    // 2026-12-05 是周六，自动顺延到周一 2026-12-07
    const dates = computeDefaultOrderDates({
      underlying: '0700.HK',
      tenor: '6m',
      tradeDate: '2026-12-05',
    });
    expect(dates.tradeDate).toBe('2026-12-07');
    expect(dates.issueDate).toBe('2026-12-14');
    // 6 个月后 2027-06-14（周一），+3 天 2027-06-17（周四）
    expect(dates.finalValuationDate).toBe('2027-06-14');
    expect(dates.maturityDate).toBe('2027-06-17');

    // 支持 1y 期限与自定义起息日联动
    const yearly = computeDefaultOrderDates({
      underlying: 'NVDA.US',
      tenor: '1y',
      tradeDate: '2026-12-03',
      issueDate: '2026-12-10',
    });
    expect(yearly.tradeDate).toBe('2026-12-03');
    expect(yearly.issueDate).toBe('2026-12-10');
    expect(yearly.finalValuationDate).toBe('2027-12-10');
    expect(yearly.maturityDate).toBe('2027-12-13'); // 12-13 周一（12-13 跳过周末）
  });
});
