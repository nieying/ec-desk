import {defineStore} from 'pinia';
import type {TradeOrder} from '@ec-desk/shared';

/** 订单域状态 */
export const useOrderDomainStore = defineStore('orderDomain', {
  state: () => ({
    orders: [] as TradeOrder[],
  }),
  getters: {
    visibleOrders: (state) => state.orders,
  },
  actions: {
    replaceOrders(items: TradeOrder[]) {
      this.orders = items;
    },
    clear() {
      this.orders = [];
    },
  },
});
