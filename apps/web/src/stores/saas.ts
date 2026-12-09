import {defineStore} from 'pinia';
import {api, getAccessToken, type WorkspaceSummary} from '@/api/client';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useLifecycleDomainStore} from '@/stores/domains/lifecycleDomain';
import {useOrderDomainStore} from '@/stores/domains/orderDomain';
import {useRfqDomainStore} from '@/stores/domains/rfqDomain';
import {
  type ActiveSession,
  type BatchOrgContractInput,
  type BuyerOrgType,
  type ClearingSystem,
  type DailyQuoteItem,
  type DelistReason,
  type EndClient,
  type IssuerQuoteChannel,
  type LifecyclePosition,
  type MarketplaceListing,
  type OrderExecutionType,
  type OrgContract,
  type OrgContractInput,
  type Organization,
  type OrgRoleType,
  orgShortLabel,
  resolveOrgShortLabel,
  type OrderSource,
  type RfqRequest,
  type SettlementType,
  type TradeOrder,
} from '@ec-desk/shared';

interface BackendStatus {
  connected: boolean;
  db: string;
  redis: string;
  loading: boolean;
  error?: string;
  /** 与 API EC_DEMO_FEATURES 对齐：重置库 / 模拟报价等 */
  demoFeatures: boolean;
}

type WorkspaceDomain = 'rfq' | 'order' | 'position';
const WORKSPACE_DOMAINS: WorkspaceDomain[] = ['rfq', 'order', 'position'];

interface SaasState {
  backend: BackendStatus;
  orgs: Organization[];
  contracts: OrgContract[];
  endClients: EndClient[];
  rfqs: RfqRequest[];
  dailyQuotes: DailyQuoteItem[];
  listings: MarketplaceListing[];
  orders: TradeOrder[];
  positions: LifecyclePosition[];
  /** 导航角标 / 待办计数（轻量，不依赖全量列表） */
  workspaceSummary: WorkspaceSummary | null;
  workspaceRevision: Record<WorkspaceDomain, number>;
}

const LIST_CACHE_PAGE_SIZE = 200;

let liveEventsSource: EventSource | null = null;
let liveEventsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let liveEventsConnecting = false;
let workspaceEpoch = 0;
const cacheRequest = {rfq: 0, order: 0, position: 0};
let summaryRequest = 0;
let bootstrapPromise: Promise<void> | null = null;

export const useSaasStore = defineStore('saas', {
  state: (): SaasState => ({
    backend: {
      connected: false,
      db: 'postgresql',
      redis: 'connecting',
      loading: false,
      demoFeatures: import.meta.env.DEV,
    },
    orgs: [],
    contracts: [],
    endClients: [],
    rfqs: [],
    dailyQuotes: [],
    listings: [],
    orders: [],
    positions: [],
    workspaceSummary: null,
    workspaceRevision: {rfq: 0, order: 0, position: 0},
  }),
  getters: {
    /** 由真实登录用户派生的只读会话上下文（不再支持前端伪造切视角） */
    session(): ActiveSession {
      const user = useAuthStore().user;
      const seatMap: Record<string, ActiveSession['deskSeat']> = {
        desk_trader: '交易台',
        desk_admin: '交易台',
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
    activeOrgContracts(state): OrgContract[] {
      const u = useAuthStore().user;
      if (!u) return [];
      return state.contracts.filter((c) => c.status === 'active' && (u.side === 'desk' || c.orgId === u.orgId));
    },
    /** 统一按机构简称展示（优先 shortCode，无简称回退 name）；修改机构简称后全站实时联动 */
    issuerLabel: (state) => (orgId?: string | null, fallbackName?: string) =>
      resolveOrgShortLabel(state.orgs, orgId, fallbackName),
    custodianLabel: (state) => (orgId?: string | null, fallbackName?: string) =>
      resolveOrgShortLabel(state.orgs, orgId, fallbackName),
    orgLabel: () => (org: Pick<Organization, 'name' | 'shortCode'> | null | undefined, fallback = '-') =>
      orgShortLabel(org, fallback),
    orgFullName: (state) => (orgId?: string | null, fallbackName?: string) =>
      state.orgs.find((o) => o.id === orgId)?.name || fallbackName || '',
  },
  actions: {
    syncDomainStores() {
      useRfqDomainStore().replaceRfqs(this.rfqs);
      useRfqDomainStore().replaceDailyQuotes(this.dailyQuotes);
      useRfqDomainStore().replaceListings(this.listings);
      useOrderDomainStore().replaceOrders(this.orders);
      useLifecycleDomainStore().replacePositions(this.positions);
    },

    clearData() {
      this.disconnectLiveEvents();
      bootstrapPromise = null;
      this.backend.loading = false;
      this.orgs = [];
      this.contracts = [];
      this.endClients = [];
      this.rfqs = [];
      this.dailyQuotes = [];
      this.listings = [];
      this.orders = [];
      this.positions = [];
      this.workspaceSummary = null;
      useRfqDomainStore().clear();
      useOrderDomainStore().clear();
      useLifecycleDomainStore().clear();
    },

    disconnectLiveEvents() {
      workspaceEpoch++;
      if (liveEventsReconnectTimer) {
        clearTimeout(liveEventsReconnectTimer);
        liveEventsReconnectTimer = null;
      }
      if (liveEventsSource) {
        liveEventsSource.close();
        liveEventsSource = null;
      }
      liveEventsConnecting = false;
    },

    /** SSE 只发台账失效信号；首次连接/重连后按当前授权回填。 */
    async connectLiveEvents() {
      if (!getAccessToken() || typeof EventSource === 'undefined' || liveEventsConnecting ||
          liveEventsSource || liveEventsReconnectTimer) return;
      const epoch = workspaceEpoch;
      const retry = () => {
        if (epoch !== workspaceEpoch || !getAccessToken() || liveEventsReconnectTimer) return;
        liveEventsReconnectTimer = setTimeout(() => {
          liveEventsReconnectTimer = null;
          void this.connectLiveEvents();
        }, 3000);
      };
      liveEventsConnecting = true;
      try {
        const {ticket} = await api.createEventsTicket();
        if (epoch !== workspaceEpoch || !getAccessToken()) return;
        const url = `/api/events/stream?ticket=${encodeURIComponent(ticket)}`;
        const es = new EventSource(url);
        liveEventsSource = es;
        es.onmessage = (ev) => {
          if (epoch !== workspaceEpoch || liveEventsSource !== es) return;
          try {
            const data = JSON.parse(String(ev.data || '{}')) as {type?: string; domains?: unknown[]};
            if (data.type !== 'workspace.changed' && data.type !== 'workspace.ready') return;
            const domains = WORKSPACE_DOMAINS.filter(domain => Array.isArray(data.domains) && data.domains.includes(domain));
            for (const domain of domains) this.workspaceRevision[domain]++;
            void Promise.all([this.hydrateListCaches(domains, data.type === 'workspace.ready'), this.refreshSummary()]);
          } catch {
            // ignore malformed
          }
        };
        es.onerror = () => {
          // ticket 一次性：关掉后延迟重新签发，避免用失效 URL 空转重连
          es.close();
          if (epoch !== workspaceEpoch || liveEventsSource !== es) return;
          liveEventsSource = null;
          retry();
        };
      } catch {
        retry();
      } finally {
        if (epoch === workspaceEpoch) liveEventsConnecting = false;
      }
    },

    applyBootstrapPayload(payload: Awaited<ReturnType<typeof api.bootstrap>>) {
      useAuthStore().setUser(payload.user);
      this.orgs = payload.orgs;
      this.contracts = payload.contracts || [];
      this.endClients = payload.endClients;
      // workspace 模式下列表为空，保留旧缓存直至 hydrateListCaches 覆盖；full 模式直接写入
      if (payload.rfqs.length || payload.orders.length || payload.positions.length) {
        this.rfqs = payload.rfqs;
        this.orders = payload.orders;
        this.positions = payload.positions;
      } else if (payload.rfqs.length === 0 && payload.orders.length === 0 && payload.positions.length === 0) {
        // 明确空壳：先清空，避免展示过期数据；随后 hydrate
        this.rfqs = [];
        this.orders = [];
        this.positions = [];
      }
      this.dailyQuotes = payload.dailyQuotes;
      this.listings = payload.listings;
      useCatalog().hydrate(payload.catalog);
      this.syncDomainStores();
    },

    async refreshSummary() {
      const epoch = workspaceEpoch;
      const request = ++summaryRequest;
      try {
        const summary = await api.workspaceSummary();
        if (epoch === workspaceEpoch && request === summaryRequest) this.workspaceSummary = summary;
      } catch {
        // 角标失败不阻断主流程
      }
    },

    /** 用分页 API 回填列表缓存（有上限），供尚未切服务端分页的 Desk/Issuer 视图过渡 */
    async hydrateListCaches(domains: WorkspaceDomain[] = WORKSPACE_DOMAINS, resetUnauthorized = false) {
      const epoch = workspaceEpoch;
      const filters = {page: 1, pageSize: LIST_CACHE_PAGE_SIZE};
      const run = async <T>(domain: WorkspaceDomain, load: () => Promise<{items: T[]}>, apply: (rows: T[]) => void) => {
        const request = ++cacheRequest[domain];
        if (!domains.includes(domain)) {
          if (resetUnauthorized) apply([]);
          return;
        }
        try {
          const res = await load();
          if (epoch === workspaceEpoch && request === cacheRequest[domain]) apply(res.items);
        } catch {
          // 由独立台账显示查询错误，不阻断工作台。
        }
      };
      await Promise.all([
        ...(domains.includes('rfq') || resetUnauthorized ? [run('rfq', () => api.queryRfqs(filters), rows => {
          this.rfqs = rows;
          useRfqDomainStore().replaceRfqs(rows);
        })] : []),
        ...(domains.includes('order') || resetUnauthorized ? [run('order', () => api.queryOrders(filters), rows => {
          this.orders = rows;
          useOrderDomainStore().replaceOrders(rows);
        })] : []),
        ...(domains.includes('position') || resetUnauthorized ? [run('position', () => api.queryPositions(filters), rows => {
          this.positions = rows;
          useLifecycleDomainStore().replacePositions(rows);
        })] : []),
      ]);
    },

    /**
     * 写操作后的选择性刷新。
     * - lists：仅刷新分页缓存 + 角标（默认，最快）
     * - shell：workspace bootstrap（机构/合约/客户/拼单/每日报价）+ 列表缓存 + 角标
     */
    async refreshAfterWrite(scope: 'lists' | 'shell' = 'lists') {
      if (scope === 'shell') {
        await this.bootstrap();
        return;
      }
      await Promise.all([this.hydrateListCaches(), this.refreshSummary()]);
    },

    async bootstrap() {
      if (bootstrapPromise) return bootstrapPromise;
      const auth = useAuthStore();
      if (!auth.isAuthenticated) return;
      const epoch = workspaceEpoch;
      bootstrapPromise = (async () => {
        this.backend.loading = true;
        try {
          const [data, health] = await Promise.all([api.bootstrap('workspace'), api.health()]);
          if (epoch !== workspaceEpoch) return;
          this.applyBootstrapPayload(data);
          await Promise.all([this.hydrateListCaches(), this.refreshSummary()]);
          if (epoch !== workspaceEpoch) return;
          await this.connectLiveEvents();
          if (epoch !== workspaceEpoch) return;
          this.backend = {
            connected: Boolean(health.ok),
            db: health.db,
            redis: health.redis,
            loading: false,
            demoFeatures: Boolean(health.demoFeatures),
          };
        } catch (err) {
          if (epoch !== workspaceEpoch) return;
          this.backend = {
            connected: false,
            db: 'offline',
            redis: 'offline',
            loading: false,
            demoFeatures: false,
            error: err instanceof Error ? err.message : '连接后端失败',
          };
          throw err;
        } finally {
          if (epoch === workspaceEpoch) bootstrapPromise = null;
        }
      })();
      return bootstrapPromise;
    },

    /** 路由门控用：确保机构配置已拉取后再判断业务模块 */
    async ensureWorkspaceLoaded() {
      const auth = useAuthStore();
      if (!auth.isAuthenticated) return;
      if (this.orgs.length > 0 && !this.backend.loading) return;
      await this.bootstrap();
    },

    async resetDemo() {
      const data = await api.resetAll();
      this.applyBootstrapPayload(data);
      await this.refreshSummary();
    },

    // ==================== 1. End Client 管理 ====================
    async addEndClient(client: Omit<EndClient, 'id'>) {
      const created = await api.addClient(client);
      await this.bootstrap();
      return created;
    },

    // ==================== 2. 买方发起询价 ====================
    async createRfq(input: {
      endClientId?: string;
      discloseEndClient?: boolean;
      contractId?: string;
      contractIds?: string[];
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
        endClientId: input.endClientId || undefined,
        discloseEndClient: Boolean(input.endClientId && input.discloseEndClient),
        contractId: input.contractId,
        contractIds: input.contractIds,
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
      payload: {nakedValue?: number; validUntil?: string; rejectReason?: string; quoteId?: string},
    ) {
      await api.replyRfq(rfqId, {
        issuerOrgId,
        quoteId: payload.quoteId,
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

    async unreleaseQuoteFromBuyer(rfqId: string, issuerQuoteId: string) {
      await api.unreleaseRfq(rfqId, issuerQuoteId);
      await this.bootstrap();
    },

    async simulateIssuerQuotes(rfqId: string) {
      await api.simulateRfqQuotes(rfqId);
      await this.bootstrap();
    },

    // ==================== 4. 下单 ====================
    async placeOrderFromRfq(
      rfqId: string,
      options?: {
        quoteId?: string;
        endClientId?: string;
        currency?: string;
        orderType?: OrderExecutionType;
        limitUnderlying?: string;
        limitPrice?: number;
        settlementType?: SettlementType;
        notional?: number;
        sharesPerDay?: number;
        totalShares?: number;
        referenceSpotPrice?: number;
        denomination?: number;
      },
    ) {
      const ord = await api.orderFromRfq(rfqId, options);
      await this.bootstrap();
      return ord;
    },

    async placeOrderFromDailyQuote(
      dailyId: string,
      endClientId?: string,
      notional?: number,
      options?: {
        currency?: string;
        orderType?: OrderExecutionType;
        limitUnderlying?: string;
        limitPrice?: number;
        settlementType?: SettlementType;
        sharesPerDay?: number;
        totalShares?: number;
        referenceSpotPrice?: number;
        denomination?: number;
      },
    ) {
      const ord = await api.orderFromDaily(dailyId, endClientId, notional, options);
      await this.bootstrap();
      return ord;
    },

    async createOfflineOrSecondaryOrder(input: {
      source: OrderSource;
      buyerOrgId: string;
      endClientId?: string;
      custodianOrgId?: string;
      contractId?: string;
      issuerOrgId: string;
      productCode: string;
      productName: string;
      solveKey?: string;
      currency: string;
      notional: number;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      settlementType?: SettlementType;
      sharesPerDay?: number;
      totalShares?: number;
      referenceSpotPrice?: number;
      denomination?: number;
      clientPrice: number;
      nakedPrice: number;
      uf: number;
      isin?: string;
      valoren?: string;
      underlying: string;
      tenor: string;
      terms?: Record<string, string>;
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
      config: {quoteId?: string; denomination: number; minSize: number; maxSize: number; deadline: string},
    ) {
      const rfq = this.rfqs.find((r) => r.id === rfqId);
      const quote =
        (config.quoteId ? rfq?.issuerQuotes.find((q) => q.id === config.quoteId) : undefined) ??
        rfq?.issuerQuotes.find((q) => q.id === rfq.releasedQuoteId) ??
        rfq?.issuerQuotes.find((q) => q.status === 'released');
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

    async launchListingFromOrder(
      orderId: string,
      config: {denomination: number; minSize: number; maxSize: number; deadline: string; clientNotePrice: number},
    ) {
      const created = await api.createListing({
        orderId,
        ...config,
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

    // ==================== 6. 订单全流程、修改、定盘/TS、托管、拆单、平仓与起息 ====================
    async approveOrder(orderId: string, approved: boolean, reason?: string) {
      await api.approveOrder(orderId, approved, reason);
      await this.bootstrap();
    },

    async lastLookOrder(
      orderId: string,
      action: 'confirm' | 'reprice' | 'decline',
      newClientPrice?: number,
      reason?: string,
      externalRef?: string,
    ) {
      await api.lastLookOrder(orderId, action, newClientPrice, reason, externalRef);
      await this.bootstrap();
    },

    async simulateIssuerApi(orderId: string, step?: 'fill' | 'confirm_ts') {
      const updated = await api.simulateIssuerApi(orderId, step);
      await this.bootstrap();
      return updated;
    },

    async buyerRespondReprice(orderId: string, accept: boolean, reason?: string) {
      await api.replyReprice(orderId, accept, reason);
      await this.bootstrap();
    },

    async amendOrder(orderId: string, body: Parameters<typeof api.amendOrder>[1]) {
      const updated = await api.amendOrder(orderId, body);
      await this.bootstrap();
      return updated;
    },

    async cancelOrder(orderId: string, reason: string) {
      const updated = await api.cancelOrder(orderId, reason);
      await this.bootstrap();
      return updated;
    },

    async confirmOrderTs(orderId: string, body: Parameters<typeof api.confirmOrderTs>[1]) {
      const updated = await api.confirmOrderTs(orderId, body);
      await this.bootstrap();
      return updated;
    },

    async addOrderDocument(orderId: string, body: Parameters<typeof api.addOrderDocument>[1]) {
      const updated = await api.addOrderDocument(orderId, body);
      await this.bootstrap();
      return updated;
    },

    async updateOrderCustodian(orderId: string, status: Parameters<typeof api.updateOrderCustodian>[1], note?: string) {
      const updated = await api.updateOrderCustodian(orderId, status, note);
      await this.bootstrap();
      return updated;
    },

    async splitOrder(orderId: string, allocations: Parameters<typeof api.splitOrder>[1], reason?: string) {
      const children = await api.splitOrder(orderId, allocations, reason);
      await this.bootstrap();
      return children;
    },

    async createUnwindOrder(body: Parameters<typeof api.createUnwindOrder>[0]) {
      const ord = await api.createUnwindOrder(body);
      await this.bootstrap();
      return ord;
    },

    async assignIsinAndSettle(orderId: string, isin: string, valoren: string) {
      await api.settleOrder(orderId, isin, valoren);
      await this.bootstrap();
    },

    // ==================== 7. 存续观察事件记录 & 行情自动评估 ====================
    async recordObservation(positionId: string, observedPricePct: number, date: string, sourceRef: string, periodHighPct?: number) {
      await api.observePosition(positionId, observedPricePct, date, sourceRef, periodHighPct);
      await this.bootstrap();
    },

    async evaluatePositionWithMarket(
      positionId: string,
      options?: {asOfDate?: string; forceNextPeriod?: boolean; spotOverrides?: Record<string, number>},
    ) {
      return api.evaluatePositionMarket(positionId, options);
    },

    async runLifecycleBatch(asOfDate?: string) {
      return api.runLifecycleBatch(asOfDate);
    },

    // ==================== 8. 每日报价、机构准入与机构合约 ====================
    async toggleDailyQuotePublish(id: string) {
      await api.toggleDailyQuote(id);
      await this.bootstrap();
    },

    async updateDailyQuoteUf(id: string, uf: number) {
      await api.updateDailyQuoteUf(id, uf);
      await this.bootstrap();
    },

    async createOrganization(input: {
      name: string;
      shortCode?: string;
      roleType: OrgRoleType;
      buyerType?: BuyerOrgType;
      dailyRfqLimit?: number;
      orderApprovalEnabled?: boolean;
      approvalThresholdUsd?: number;
      buyerBusinessModules?: Organization['buyerBusinessModules'];
      creditLimitUsd?: number;
      creditRating?: string;
      quoteChannel?: IssuerQuoteChannel;
      supportedProducts?: string[];
      swiftBic?: string;
      clearingSystem?: ClearingSystem;
      settlementEmail?: string;
      jurisdiction?: string;
      supportedCurrencies?: string[];
      allowedProducts?: string[];
      allowedIssuers?: string[];
      contactEmail: string;
      initialAdmin?: {displayName: string; email: string};
    }) {
      const res = await api.createOrganization(input);
      await this.bootstrap();
      return res;
    },

    async updateOrganization(
      orgId: string,
      input: {
        name?: string;
        shortCode?: string;
        buyerType?: BuyerOrgType;
        dailyRfqLimit?: number;
        orderApprovalEnabled?: boolean;
        approvalThresholdUsd?: number;
        buyerBusinessModules?: Organization['buyerBusinessModules'];
        creditLimitUsd?: number;
        creditRating?: string;
        quoteChannel?: IssuerQuoteChannel;
        supportedProducts?: string[];
        swiftBic?: string;
        clearingSystem?: ClearingSystem;
        settlementEmail?: string;
        jurisdiction?: string;
        supportedCurrencies?: string[];
        allowedProducts?: string[];
        allowedIssuers?: string[];
        contactEmail?: string;
        status?: 'active' | 'suspended';
      },
    ) {
      const updated = await api.updateOrganization(orgId, input);
      await this.bootstrap();
      return updated;
    },

    async toggleOrgProduct(orgId: string, productCode: string) {
      await api.toggleOrgProduct(orgId, productCode);
      await this.bootstrap();
    },

    async toggleOrgIssuer(orgId: string, issuerOrgId: string) {
      await api.toggleOrgIssuer(orgId, issuerOrgId);
      await this.bootstrap();
    },

    async createContract(input: OrgContractInput) {
      const created = await api.createContract(input);
      await this.bootstrap();
      return created;
    },

    async batchUpsertContracts(input: BatchOrgContractInput) {
      const list = await api.batchUpsertContracts(input);
      await this.bootstrap();
      return list;
    },

    async updateContract(id: string, input: Partial<OrgContractInput>) {
      const updated = await api.updateContract(id, input);
      await this.bootstrap();
      return updated;
    },

    async deleteContract(id: string) {
      const res = await api.deleteContract(id);
      await this.bootstrap();
      return res;
    },
  },
});
