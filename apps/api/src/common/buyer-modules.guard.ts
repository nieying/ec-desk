import {ForbiddenException} from '@nestjs/common';
import {
  orgHasBuyerFeature,
  orgHasBuyerModule,
  type BuyerBusinessModuleKey,
  type Organization,
} from '@ec-desk/shared';
import type {AuthenticatedSession} from './session';

/**
 * 买方机构业务模块二次校验。分销台 / 发行商会话直接放行。
 * 调用方需已加载买方 Organization（或 null，null 时按「全开」处理）。
 */
export function assertBuyerModule(
  session: AuthenticatedSession,
  buyerOrg: Pick<Organization, 'buyerBusinessModules' | 'roleType'> | null | undefined,
  module: BuyerBusinessModuleKey,
  feature?: string,
): void {
  if (session.side !== 'buyer') return;
  if (!orgHasBuyerModule(buyerOrg ?? {roleType: 'buyer'}, module)) {
    throw new ForbiddenException(`本机构未开通业务模块：${module}`);
  }
  if (feature && !orgHasBuyerFeature(buyerOrg ?? {roleType: 'buyer'}, module, feature)) {
    throw new ForbiddenException(`本机构未开通功能：${module}.${feature}`);
  }
}
