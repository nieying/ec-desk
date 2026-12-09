import {BadRequestException} from '@nestjs/common';
import {parseUnderlyings, type TradeOrder} from '@ec-desk/shared';
import {isDemoFeaturesEnabled, isProductionEnv} from '../../common/runtime-config';

export function useDemoSettlement(): boolean {
  return !isProductionEnv() && isDemoFeaturesEnabled();
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function observationTerms(order: Pick<TradeOrder, 'productCode' | 'terms'>) {
  const daily = order.productCode === 'AQ' || order.productCode === 'DQ';
  const frequency = Math.max(1, Number(String(order.terms.observationFrequency || order.terms.couponPaymentFrequency || '1').replace(/\D/g, '')) || 1);
  const periods = daily
    ? Number(String(order.terms.totalDays || '60').replace(/\D/g, '')) || 60
    : Math.max(1, Math.round((Number(String(order.terms.tenor || '6').replace(/\D/g, '')) || 6) / frequency));
  return {daily, frequency, periods};
}

export function assertOfficialTerms(order: TradeOrder) {
  if (!order.isin?.trim()) throw new BadRequestException('请录入正式 ISIN');
  const symbols = order.terms.underlying?.trim() ? parseUnderlyings(order.terms.underlying) : [];
  if (!symbols.length || symbols.some(({code}) => {
    const price = order.fixingPrices?.[code];
    return typeof price !== 'number' || !Number.isFinite(price) || price <= 0;
  })) throw new BadRequestException('请录入所有标的的正式期初定盘价');
  if (!order.documents?.some((doc) =>
    doc.type === 'final_ts' && doc.name?.trim() && (doc.contentBase64?.trim() || /^https:\/\//i.test(doc.url || '')),
  )) throw new BadRequestException('请归档实际 Final TS 附件或 HTTPS 文件链接');

  const {tradeDate, issueDate, finalValuationDate, maturityDate} = order;
  if (!isIsoDate(tradeDate) || !isIsoDate(issueDate) || !isIsoDate(finalValuationDate) || !isIsoDate(maturityDate) ||
      tradeDate > issueDate || issueDate > finalValuationDate || finalValuationDate > maturityDate) {
    throw new BadRequestException('请核对交易日、起息日、最终估值日及到期日');
  }

  const {periods} = observationTerms(order);
  const schedule = order.officialSchedule;
  if (!Array.isArray(schedule) || schedule.length !== periods) {
    throw new BadRequestException(`请录入完整官方观察日历（${periods} 期）`);
  }
  let previousDate = issueDate;
  for (const [index, item] of schedule.entries()) {
    if (!item || item.period !== index + 1 || !isIsoDate(item.scheduledDate) || !isIsoDate(item.adjustedDate) ||
        item.adjustedDate <= previousDate || item.adjustedDate > maturityDate ||
        (item.koPct != null && (!Number.isFinite(item.koPct) || item.koPct < 0))) {
      throw new BadRequestException(`第 ${index + 1} 期官方观察日历无效`);
    }
    previousDate = item.adjustedDate;
  }
  if (previousDate !== finalValuationDate) throw new BadRequestException('最后一个官方观察日必须与最终估值日一致');
}

export function assertSettlementReady(order: TradeOrder, evidenceConfirmed: boolean, today: string) {
  if (order.custodianStatus !== 'confirmed' || !order.custodianConfirmedAt) {
    throw new BadRequestException('托管交割未确认，不能完成交割');
  }
  if (order.direction === 'unwind') return;
  if (order.status !== 'ts_confirmed' || !evidenceConfirmed) {
    throw new BadRequestException('请先核验逐标的定盘、Final TS 和官方日历');
  }
  assertOfficialTerms(order);
  if (order.issueDate! > today) throw new BadRequestException('未到起息日，不能转入存续');
}
