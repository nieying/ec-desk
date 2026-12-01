import {defineStore} from 'pinia';
import {api} from '@/api/client';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {
  type ActiveSession,
  type DailyQuoteItem,
  type DelistReason,
  type EndClient,
  type LifecyclePosition,
  type MarketplaceListing,
  type Organization,
  type OrderSource,
  type RfqRequest,
  type TradeOrder,
} from '@ec-desk/shared';

interface BackendStatus {
  connected: boolean;
  db: string;
  redis: string;
  loading: boolean;
  error?: string;
}

interface SaasState {
  backend: BackendStatus;
  orgs: Organization[];
  endClients: EndClient[];
  rfqs: RfqRequest[];
  dailyQuotes: DailyQuoteItem[];
  listings: MarketplaceListing[];
  orders: TradeOrder[];
  positions: LifecyclePosition[];
}

export const useSaasStore = defineStore('saas', {
  state: (): SaasState => ({
    backend: {connected: false, db: 'postgresql', redis: 'connecting', loading: false},
    orgs: [],
    endClients: [],
    rfqs: [],
    dailyQuotes: [],
    listings: [],
    orders: [],
    positions: [],
  }),
  getters: {
    /** 由真实登录用户派生的只读会话上下文（不再支持前端伪造切视角） */
    session(): ActiveSession {
      const user = useAuthStore().user;
      const seatMap: Record<string, ActiveSession['deskSeat']> = {
        desk_trader: '交易台',
        desk_sales: '覆盖销售',
        desk_ops: '存续运营',
        desk_control: '合规风控',
        desk_finance: '收入财务',
      };
      return {
        side: user?.side ?? 'buyer',
        buyerOrgId: user?.side === 'buyer' ? user.orgId : '',
        issuerOrgId: user?.side === 'issuer' ? user.orgId : '',
        deskSeat: (user ? seatMap[user.roleCode] : undefined) || '交易台',
      };
    },
    buyerOrgs: (state) => state.orgs.filter((o) => o.roleType === 'buyer'),
    issuerOrgs: (state) => state.orgs.filter((o) => o.roleType === 'issuer'),
    custodianOrgs: (state) => state.orgs.filter((o) => o.roleType === 'custodian'),
    ibOrgs: (state) => state.orgs.filter((o) => o.roleType === 'ib'),
    currentBuyerOrg(state): Organization | undefined {
      const u = useAuthStore().user;
      return u?.side === 'buyer' ? state.orgs.find((o) => o.id === u.orgId) : undefined;
    },
    currentIssuerOrg(state): Organization | undefined {
      const u = useAuthStore().user;
      return u?.side === 'issuer' ? state.orgs.find((o) => o.id === u.orgId) : undefined;
    },
    /** 服务端已完成按角色、机构、投顾数据范围与两档价格的严格裁剪 */
    visibleEndClients: (state) => state.endClients,
    visibleRfqs: (state) => state.rfqs,
    visibleOrders: (state) => state.orders,
    visiblePositions: (state) => state.positions,
  },
  actions: {
    clearData() {
      this.orgs = [];
      this.endClients = [];
      this.rfqs = [];
      this.dailyQuotes = [];
      this.listings = [];
      this.orders = [];
      this.positions = [];
    },

    applyBootstrapPayload(payload: Awaited<ReturnType<typeof api.bootstrap>>) {
      useAuthStore().setUser(payload.user);
      this.orgs = payload.orgs;
      this.endClients = payload.endClients;
      this.rfqs = payload.rfqs;
      this.dailyQuotes = payload.dailyQuotes;
      this.listings = payload.listings;
      this.orders = payload.orders;
      this.positions = payload.positions;
      useCatalog().hydrate(payload.catalog);
    },

    async bootstrap() {
      const auth = useAuthStore();
      if (!auth.isAuthenticated) return;
      this.backend.loading = true;
      try {
        const [data, health] = await Promise.all([api.bootstrap(), api.health()]);
        this.applyBootstrapPayload(data);
        this.backend = {
          connected: Boolean(health.ok),
          db: health.db,
          redis: health.redis,
          loading: false,
        };
      } catch (err) {
        this.backend = {
          connected: false,
          db: 'offline',
          redis: 'offline',
          loading: false,
          error: err instanceof Error ? err.message : '连接后端失败',
        };
        throw err;
      }
    },

    async resetDemo() {
      const data = await api.resetAll();
      this.applyBootstrapPayload(data);
    },

    // ==================== 1. End Client 管理 ====================
    async addEndClient(client: Omit<EndClient, 'id'>) {
      const created = await api.addClient(client);
      await this.bootstrap();
      return created;
    },

    // ==================== 2. 买方发起询价 ====================
    async createRfq(input: {
      endClientId: string;
      discloseEndClient: boolean;
      productId: string;
      solveKey: string;
      notional: number;
      terms: Record<string, string>;
    }) {
      const catalog = useCatalog();
      const prod = catalog.products.find((p) => p.id === input.productId);
      if (!prod) throw new Error('未找到对应产品');
      const solveAtom = catalog.params.find((a) => a.key === input.solveKey);
      const created = await api.submitRfq({
        endClientId: input.endClientId,
        discloseEndClient: input.discloseEndClient,
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        solveKey: input.solveKey,
        solveTitle: solveAtom?.title || input.solveKey,
        solveSuffix: solveAtom?.suffix || '%',
        notional: input.notional,
        currency: input.terms.currency || 'USD',
        terms: {...input.terms},
      });
      await this.bootstrap();
      return created;
    },

    // ==================== 3. 分销台认领、拆发、加 UF 释放 ====================
    async claimAndDispatchRfq(rfqId: string, issuerOrgIds: string[], discloseEndClient: boolean) {
      if (!issuerOrgIds.length) throw new Error('至少选择一家发行商');
      await api.dispatchRfq(rfqId, issuerOrgIds, discloseEndClient);
      await this.bootstrap();
    },

    async submitIssuerQuote(
      rfqId: string,
      issuerOrgId: string,
      action: 'quote' | 'reject',
      payload: {nakedValue?: number; validUntil?: string; rejectReason?: string},
    ) {
      await api.replyRfq(rfqId, {
        issuerOrgId,
        action,
        nakedValue: payload.nakedValue,
        validUntil: payload.validUntil,
        reason: payload.rejectReason,
      });
      await this.bootstrap();
    },

    async releaseQuoteToBuyer(rfqId: string, issuerQuoteId: string, ufPercent: number) {
      await api.releaseRfq(rfqId, issuerQuoteId, ufPercent);
      await this.bootstrap();
    },

    // ==================== 4. 下单 ====================
    async placeOrderFromRfq(rfqId: string) {
      const ord = await api.orderFromRfq(rfqId);
      await this.bootstrap();
      return ord;
    },

    async placeOrderFromDailyQuote(dailyId: string, endClientId: string, notional: number) {
      const ord = await api.orderFromDaily(dailyId, endClientId, notional);
      await this.bootstrap();
      return ord;
    },

    async createOfflineOrSecondaryOrder(input: {
      source: OrderSource;
      buyerOrgId: string;
      endClientId: string;
      issuerOrgId: string;
      productCode: string;
      productName: string;
      currency: string;
      notional: number;
      clientPrice: number;
      nakedPrice: number;
      uf: number;
      isin?: string;
      underlying: string;
      tenor: string;
    }) {
      if (input.source !== 'external' && input.source !== 'secondary') {
        throw new Error('线下/二级补录仅支持 external 或 secondary');
      }
      const ord = await api.createOfflineOrder({
        ...input,
        source: input.source,
      });
      await this.bootstrap();
      return ord;
    },

    // ==================== 5. Marketplace 跟单与拼单 ====================
    async launchListingFromRfq(
      rfqId: string,
      config: {denomination: number; minSize: number; maxSize: number; deadline: string},
    ) {
      const rfq = this.rfqs.find((r) => r.id === rfqId);
      const quote = rfq?.issuerQuotes.find((q) => q.id === rfq.releasedQuoteId);
      const notePrice =
        rfq?.solveKey === 'notePrice' && quote?.clientPrice != null
          ? quote.clientPrice
          : Number(rfq?.terms.notePrice || 99);
      const created = await api.createListing({
        rfqId,
        ...config,
        clientNotePrice: notePrice,
      });
      await this.bootstrap();
      return created;
    },

    async submitJoinOrder(listingId: string, endClientId: string, amount: number) {
      await api.joinListing(listingId, amount, endClientId);
      await this.bootstrap();
    },

    async reviewJoin(
      listingId: string,
      joinId: string,
      decision: 'accept' | 'reject',
      rejectDetail?: {reasonType: 'price_changed' | 'other'; note?: string},
    ) {
      await api.reviewJoin(listingId, joinId, {
        decision,
        reasonType: rejectDetail?.reasonType,
        note: rejectDetail?.note,
      });
      await this.bootstrap();
    },

    async confirmListing(listingId: string) {
      await api.confirmListing(listingId);
      await this.bootstrap();
    },

    async changeListingDenomination(listingId: string, newDenom: number) {
      const target = this.listings.find((l) => l.id === listingId);
      if (!target) throw new Error('跟单不存在');
      await api.updateListingTerms(listingId, target.clientNotePrice, newDenom);
      await this.bootstrap();
    },

    async changeListingPrice(listingId: string, newPrice: number) {
      const target = this.listings.find((l) => l.id === listingId);
      if (!target) throw new Error('跟单不存在');
      await api.updateListingTerms(listingId, newPrice, target.denomination);
      await this.bootstrap();
    },

    async delistListing(listingId: string, reason: DelistReason, note = '') {
      await api.delistListing(listingId, reason, note);
      await this.bootstrap();
    },

    // ==================== 6. 订单审批、Last Look 与起息入存续 ====================
    async approveOrder(orderId: string, approved: boolean) {
      await api.approveOrder(orderId, approved);
      await this.bootstrap();
    },

    async lastLookOrder(orderId: string, action: 'confirm' | 'reprice' | 'decline', newClientPrice?: number) {
      await api.lastLookOrder(orderId, action, newClientPrice);
      await this.bootstrap();
    },

    async buyerRespondReprice(orderId: string, accept: boolean) {
      await api.replyReprice(orderId, accept);
      await this.bootstrap();
    },

    async assignIsinAndSettle(orderId: string, isin: string, valoren: string) {
      await api.settleOrder(orderId, isin, valoren);
      await this.bootstrap();
    },

    // ==================== 7. 存续观察事件记录 ====================
    async recordObservation(positionId: string, observedPricePct: number, date: string) {
      await api.observePosition(positionId, observedPricePct, date);
      await this.bootstrap();
    },

    // ==================== 8. 每日报价 & 机构准入 ====================
    async toggleDailyQuotePublish(id: string) {
      await api.toggleDailyQuote(id);
      await this.bootstrap();
    },

    async updateDailyQuoteUf(id: string, uf: number) {
      await api.updateDailyQuoteUf(id, uf);
      await this.bootstrap();
    },

    async toggleOrgProduct(orgId: string, productCode: string) {
      await api.toggleOrgProduct(orgId, productCode);
      await this.bootstrap();
    },
  },
});
