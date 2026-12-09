import {defineStore} from 'pinia';
import type {DailyQuoteItem, MarketplaceListing, RfqRequest} from '@ec-desk/shared';

/** 询价 / 每日报价 / 拼单域状态（从 saas 单体拆出的第一刀） */
export const useRfqDomainStore = defineStore('rfqDomain', {
  state: () => ({
    rfqs: [] as RfqRequest[],
    dailyQuotes: [] as DailyQuoteItem[],
    listings: [] as MarketplaceListing[],
  }),
  getters: {
    visibleRfqs: (state) => state.rfqs,
  },
  actions: {
    replaceRfqs(items: RfqRequest[]) {
      this.rfqs = items;
    },
    replaceDailyQuotes(items: DailyQuoteItem[]) {
      this.dailyQuotes = items;
    },
    replaceListings(items: MarketplaceListing[]) {
      this.listings = items;
    },
    clear() {
      this.rfqs = [];
      this.dailyQuotes = [];
      this.listings = [];
    },
  },
});
