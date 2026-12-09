import {computed, type ComputedRef} from 'vue';
import {
  orgHasBuyerFeature,
  orgHasBuyerModule,
  type BuyerBusinessModuleKey,
  type Organization,
} from '@ec-desk/shared';
import {useSaasStore} from '@/stores/saas';

/** 买方机构业务模块 / 子功能门控（与岗位权限取交集时由调用方再加 auth.can） */
export function useBuyerModules() {
  const saas = useSaasStore();
  const buyerOrg: ComputedRef<Organization | undefined> = computed(() => saas.currentBuyerOrg);

  /** 始终读 computed，保证模板 / computed 依赖追踪到机构配置变更 */
  function hasModule(module: BuyerBusinessModuleKey): boolean {
    return orgHasBuyerModule(buyerOrg.value, module);
  }

  function hasFeature(module: BuyerBusinessModuleKey, feature: string): boolean {
    return orgHasBuyerFeature(buyerOrg.value, module, feature);
  }

  return {buyerOrg, hasModule, hasFeature};
}
