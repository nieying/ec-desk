import {defineStore} from 'pinia';
import type {LifecyclePosition} from '@ec-desk/shared';

/** 存续持仓域状态 */
export const useLifecycleDomainStore = defineStore('lifecycleDomain', {
  state: () => ({
    positions: [] as LifecyclePosition[],
  }),
  getters: {
    visiblePositions: (state) => state.positions,
  },
  actions: {
    replacePositions(items: LifecyclePosition[]) {
      this.positions = items;
    },
    clear() {
      this.positions = [];
    },
  },
});
