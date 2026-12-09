import type {
  AuditLogRecord,
  AuthUser,
  BatchOrgContractInput,
  BuyerOrgType,
  Catalog,
  ClearingSystem,
  CustodianStatus,
  DailyQuoteItem,
  DataScope,
  DelistReason,
  DeskRevenuePage,
  DeskRevenueQuery,
  EndClient,
  ExportColumnConfig,
  ExportFieldDef,
  ExportFormat,
  ExportModule,
  ExportTemplateRecord,
  ExportTemplateScope,
  IssuerQuoteChannel,
  LifecyclePosition,
  LoginResponse,
  MarketHolidayItem,
  MarketplaceListing,
  OrderDocumentType,
  OrderExecutionType,
  OrderScheduleOverride,
  OrgContract,
  OrgContractInput,
  Organization,
  OrgRoleType,
  ParamAtom,
  Permission,
  PositionScheduleOverview,
  ProductDef,
  RfqRequest,
  RoleCode,
  RoleDef,
  SettlementType,
  Side,
  SplitAllocationItem,
  StockQuote,
  StockSearchItem,
  TotpSetupResponse,
  TradeOrder,
  UserRecord,
} from '@ec-desk/shared';

export interface BootstrapPayload {
  user: AuthUser;
  orgs: Organization[];
  contracts: OrgContract[];
  endClients: EndClient[];
  catalog: Catalog;
  rfqs: RfqRequest[];
  dailyQuotes: DailyQuoteItem[];
  listings: MarketplaceListing[];
  orders: TradeOrder[];
  positions: LifecyclePosition[];
}

export interface WorkspaceSummary {
  badges: {
    pendingBuyerOrders: number;
    pendingDeskRfqs: number;
    pendingDeskOrders: number;
    pendingIssuerRfqs: number;
    pendingIssuerOrders: number;
  };
  counts: {
    rfqs: number;
    orders: number;
    positions: number;
    positionsActive: number;
    positionsKi: number;
  };
}

export interface OrderListStats {
  total: number;
  pendingApproval: number;
  pendingLastLook: number;
  repriced: number;
  lastLookGroup: number;
  pendingFlow: number;
  confirmed: number;
  tsConfirmed: number;
  settled: number;
  activeDone: number;
  readyFixing: number;
  rejected: number;
}

export interface PositionListStats {
  total: number;
  active: number;
  closed: number;
  knockedOut: number;
  ki: number;
  notional: number;
}

export interface HealthPayload {
  demoFeatures?: boolean;
  env?: string;
  ok: boolean;
  db: string;
  redis: string;
}

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function registerUnauthorizedHandler(handler: () => void) {
  onUnauthorizedHandler = handler;
}

async function rawFetch(path: string, init: RequestInit = {}, tokenOverride?: string | null) {
  const headers = new Headers(init.headers);
  const tok = tokenOverride !== undefined ? tokenOverride : accessToken;
  if (tok) {
    headers.set('Authorization', `Bearer ${tok}`);
  }
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });
}

async function trySilentRefresh(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await rawFetch('/auth/refresh', {method: 'POST'}, null);
        if (!res.ok) return null;
        const data = (await res.json()) as {accessToken: string; user: AuthUser};
        accessToken = data.accessToken;
        return data.accessToken;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function request<T>(path: string, init: RequestInit = {}, allowRetry = true): Promise<T> {
  let res = await rawFetch(path, init);

  // Access Token 过期时自动静默刷新一次并重放原请求
  if (res.status === 401 && allowRetry && !path.startsWith('/auth/')) {
    const nextToken = await trySilentRefresh();
    if (nextToken) {
      res = await rawFetch(path, init, nextToken);
    } else {
      accessToken = null;
      onUnauthorizedHandler?.();
    }
  }

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const payload = (await res.json()) as {message?: string | string[]};
      if (Array.isArray(payload.message)) message = payload.message.join('; ');
      else if (payload.message) message = payload.message;
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // ======================== Auth ========================
  login: (body: {email: string; password?: string; totpCode?: string; challengeToken?: string}) =>
    request<LoginResponse>('/auth/login', {method: 'POST', body: JSON.stringify(body)}, false),

  refresh: () =>
    request<{accessToken: string; user: AuthUser}>('/auth/refresh', {method: 'POST'}, false),

  logout: () => request<{ok: boolean}>('/auth/logout', {method: 'POST'}, false),

  me: () => request<AuthUser>('/auth/me'),

  changePassword: (oldPassword: string, newPassword: string) =>
    request<{ok: boolean; user: AuthUser}>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({oldPassword, newPassword}),
    }),

  setupTotp: () => request<TotpSetupResponse>('/auth/2fa/setup', {method: 'POST'}),

  enableTotp: (code: string) =>
    request<{ok: boolean; user: AuthUser}>('/auth/2fa/enable', {
      method: 'POST',
      body: JSON.stringify({code}),
    }),

  disableTotp: (password: string, code: string) =>
    request<{ok: boolean; user: AuthUser}>('/auth/2fa/disable', {
      method: 'POST',
      body: JSON.stringify({password, code}),
    }),

  // ======================== Users, Roles & Audit ========================
  listRoles: () => request<RoleDef[]>('/roles'),

  createRole: (body: {
    code: string;
    side: Side;
    name: string;
    description?: string;
    permissions: Permission[];
    canViewInternalPrice: boolean;
    defaultDataScope: DataScope;
  }) =>
    request<RoleDef>('/roles', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateRole: (
    code: string,
    body: {
      name: string;
      description?: string;
      permissions: Permission[];
      canViewInternalPrice: boolean;
      defaultDataScope: DataScope;
    },
  ) =>
    request<RoleDef>(`/roles/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  resetRole: (code: string) =>
    request<RoleDef>(`/roles/${encodeURIComponent(code)}/reset`, {
      method: 'POST',
    }),

  deleteRole: (code: string) =>
    request<{ok: boolean}>(`/roles/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }),

  listUsers: () => request<UserRecord[]>('/users'),

  createUser: (body: {
    email: string;
    displayName: string;
    orgId?: string;
    roleCode: RoleCode;
    dataScope?: DataScope;
    coveredOrgIds?: string[];
    linkedEndClientId?: string;
  }) =>
    request<{user: UserRecord; tempPassword: string}>('/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateUser: (
    id: string,
    body: {
      displayName?: string;
      roleCode?: RoleCode;
      dataScope?: DataScope;
      coveredOrgIds?: string[];
      linkedEndClientId?: string | null;
      status?: 'active' | 'disabled';
    },
  ) =>
    request<UserRecord>(`/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  resetUserPassword: (id: string) =>
    request<{ok: boolean; tempPassword: string}>(`/users/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
    }),

  resetUserTotp: (id: string) =>
    request<{ok: boolean}>(`/users/${encodeURIComponent(id)}/reset-2fa`, {method: 'POST'}),

  listAuditLogs: (params: {limit?: number; page?: number; keyword?: string; action?: string; targetType?: string; actorSide?: string} | number = 100) => {
    const qs = new URLSearchParams();
    if (typeof params === 'number') {
      qs.set('limit', String(params));
    } else {
      if (params.limit) qs.set('limit', String(params.limit));
      if (params.page) qs.set('page', String(params.page));
      if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim());
      if (params.action?.trim()) qs.set('action', params.action.trim());
      if (params.targetType?.trim()) qs.set('targetType', params.targetType.trim());
      if (params.actorSide?.trim()) qs.set('actorSide', params.actorSide.trim());
    }
    return request<{
      items: AuditLogRecord[];
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
    }>(`/audit-logs?${qs.toString()}`);
  },

  // ======================== System ========================
  health: () => request<HealthPayload>('/health', {}, false),
  createEventsTicket: () =>
    request<{ticket: string; expiresIn: number}>('/events/ticket', {method: 'POST'}),
  /** mode=workspace：壳层数据（默认）；mode=full：兼容 E2E 全量快照 */
  bootstrap: (mode: 'workspace' | 'full' = 'workspace') =>
    request<BootstrapPayload>(`/bootstrap?mode=${mode}`),
  workspaceSummary: () => request<WorkspaceSummary>('/workspace/summary'),
  resetAll: () => request<BootstrapPayload>('/system/reset', {method: 'POST'}),

  // ======================== Catalog ========================
  saveParam: (param: ParamAtom) =>
    request<ParamAtom>('/catalog/params', {method: 'POST', body: JSON.stringify(param)}),
  removeParam: (id: string) =>
    request<{ok: boolean}>(`/catalog/params/${encodeURIComponent(id)}`, {method: 'DELETE'}),
  resetCatalog: () => request<Catalog>('/catalog/params/reset', {method: 'POST'}),
  saveProduct: (product: ProductDef) =>
    request<ProductDef>('/catalog/products', {method: 'POST', body: JSON.stringify(product)}),
  removeProduct: (id: string) =>
    request<{ok: boolean}>(`/catalog/products/${encodeURIComponent(id)}`, {method: 'DELETE'}),

  // ======================== Orgs, Contracts & EndClients ========================
  createOrganization: (body: {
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
  }) =>
    request<{org: Organization; adminUser?: UserRecord; tempPassword?: string}>('/orgs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateOrganization: (
    orgId: string,
    body: {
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
  ) =>
    request<Organization>(`/orgs/${encodeURIComponent(orgId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  toggleOrgProduct: (orgId: string, productCode: string) =>
    request<Organization>(`/orgs/${encodeURIComponent(orgId)}/toggle-product`, {
      method: 'POST',
      body: JSON.stringify({productCode}),
    }),
  toggleOrgIssuer: (orgId: string, issuerOrgId: string) =>
    request<Organization>(`/orgs/${encodeURIComponent(orgId)}/toggle-issuer`, {
      method: 'POST',
      body: JSON.stringify({issuerOrgId}),
    }),
  listContracts: (orgId?: string) =>
    request<OrgContract[]>(orgId ? `/contracts?orgId=${encodeURIComponent(orgId)}` : '/contracts'),
  createContract: (body: OrgContractInput) =>
    request<OrgContract>('/contracts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  batchUpsertContracts: (body: BatchOrgContractInput) =>
    request<OrgContract[]>('/contracts/batch', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateContract: (id: string, body: Partial<OrgContractInput>) =>
    request<OrgContract>(`/contracts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteContract: (id: string) =>
    request<{deleted: true; id: string}>(`/contracts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  addClient: (input: Omit<EndClient, 'id'>) =>
    request<EndClient>('/clients', {method: 'POST', body: JSON.stringify(input)}),

  // ======================== RFQs ========================
  submitRfq: (input: {
    endClientId?: string;
    discloseEndClient?: boolean;
    contractId?: string;
    contractIds?: string[];
    productId: string;
    productCode: string;
    productName: string;
    solveKey: string;
    solveTitle: string;
    solveSuffix: string;
    notional: number;
    currency: string;
    terms: Record<string, string>;
  }) => request<RfqRequest>('/rfqs', {method: 'POST', body: JSON.stringify(input)}),

  dispatchRfq: (rfqId: string, issuerOrgIds: string[], discloseEndClient: boolean) =>
    request<RfqRequest>(`/rfqs/${encodeURIComponent(rfqId)}/dispatch`, {
      method: 'POST',
      body: JSON.stringify({issuerOrgIds, discloseEndClient}),
    }),

  replyRfq: (
    rfqId: string,
    body: {
      issuerOrgId: string;
      quoteId?: string;
      action: 'quote' | 'reject';
      nakedValue?: number;
      validUntil?: string;
      reason?: string;
    },
  ) =>
    request<RfqRequest>(`/rfqs/${encodeURIComponent(rfqId)}/reply`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  releaseRfq: (rfqId: string, quoteId: string, ufPercent: number) =>
    request<RfqRequest>(`/rfqs/${encodeURIComponent(rfqId)}/release`, {
      method: 'POST',
      body: JSON.stringify({quoteId, ufPercent}),
    }),

  unreleaseRfq: (rfqId: string, quoteId: string) =>
    request<RfqRequest>(`/rfqs/${encodeURIComponent(rfqId)}/unrelease`, {
      method: 'POST',
      body: JSON.stringify({quoteId}),
    }),

  simulateRfqQuotes: (rfqId: string) =>
    request<RfqRequest>(`/rfqs/${encodeURIComponent(rfqId)}/simulate-quotes`, {
      method: 'POST',
    }),

  reaskRfq: (rfqId: string) =>
    request<RfqRequest>(`/rfqs/${encodeURIComponent(rfqId)}/reask`, {method: 'POST'}),

  // ======================== Daily Quotes ========================
  toggleDailyQuote: (id: string) =>
    request<DailyQuoteItem>(`/daily-quotes/${encodeURIComponent(id)}/toggle`, {method: 'POST'}),
  updateDailyQuoteUf: (id: string, uf: number) =>
    request<DailyQuoteItem>(`/daily-quotes/${encodeURIComponent(id)}/uf`, {
      method: 'PATCH',
      body: JSON.stringify({uf}),
    }),

  // ======================== Marketplace / Tap-on ========================
  createListing: (input: {
    rfqId?: string;
    orderId?: string;
    quoteId?: string;
    denomination: number;
    minSize: number;
    maxSize: number;
    deadline: string;
    clientNotePrice: number;
  }) => request<MarketplaceListing>('/listings', {method: 'POST', body: JSON.stringify(input)}),

  joinListing: (listingId: string, amount: number, endClientId?: string) =>
    request<MarketplaceListing>(`/listings/${encodeURIComponent(listingId)}/join`, {
      method: 'POST',
      body: JSON.stringify({amount, endClientId}),
    }),

  reviewJoin: (
    listingId: string,
    joinId: string,
    body: {decision: 'accept' | 'reject'; reasonType?: 'price_changed' | 'other'; note?: string},
  ) =>
    request<MarketplaceListing>(
      `/listings/${encodeURIComponent(listingId)}/joins/${encodeURIComponent(joinId)}/review`,
      {method: 'POST', body: JSON.stringify(body)},
    ),

  confirmListing: (listingId: string) =>
    request<MarketplaceListing>(`/listings/${encodeURIComponent(listingId)}/confirm`, {method: 'POST'}),

  updateListingTerms: (listingId: string, clientNotePrice: number, denomination: number) =>
    request<MarketplaceListing>(`/listings/${encodeURIComponent(listingId)}/terms`, {
      method: 'PATCH',
      body: JSON.stringify({clientNotePrice, denomination}),
    }),

  delistListing: (listingId: string, reason: DelistReason, note = '') =>
    request<MarketplaceListing>(`/listings/${encodeURIComponent(listingId)}/delist`, {
      method: 'POST',
      body: JSON.stringify({reason, note}),
    }),

  // ======================== Orders ========================
  orderFromRfq: (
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
  ) =>
    request<TradeOrder>('/orders/from-rfq', {
      method: 'POST',
      body: JSON.stringify({rfqId, ...options}),
    }),

  orderFromDaily: (
    dailyQuoteId: string,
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
  ) =>
    request<TradeOrder>('/orders/from-daily', {
      method: 'POST',
      body: JSON.stringify({dailyQuoteId, endClientId: endClientId || undefined, notional, ...options}),
    }),

  createOfflineOrder: (input: {
    source: 'external' | 'secondary';
    buyerOrgId: string;
    endClientId?: string;
    custodianOrgId?: string;
    contractId?: string;
    issuerOrgId: string;
    productCode: string;
    productName: string;
    solveKey?: string;
    underlying: string;
    tenor?: string;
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
    terms?: Record<string, string>;
  }) => request<TradeOrder>('/orders/offline', {method: 'POST', body: JSON.stringify(input)}),

  approveOrder: (orderId: string, approved: boolean, reason?: string) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({approved, reason}),
    }),

  lastLookOrder: (
    orderId: string,
    action: 'confirm' | 'reprice' | 'decline',
    newClientPrice?: number,
    reason?: string,
    externalRef?: string,
  ) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/last-look`, {
      method: 'POST',
      body: JSON.stringify({action, newClientPrice, reason, externalRef}),
    }),

  simulateIssuerApi: (orderId: string, step?: 'fill' | 'confirm_ts') =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/simulate-issuer-api`, {
      method: 'POST',
      body: JSON.stringify({step}),
    }),

  replyReprice: (orderId: string, accept: boolean, reason?: string) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/reprice-reply`, {
      method: 'POST',
      body: JSON.stringify({accept, reason}),
    }),

  amendOrder: (
    orderId: string,
    body: {
      reason: string;
      notional?: number;
      sharesPerDay?: number;
      totalShares?: number;
      denomination?: number | null;
      currency?: string;
      orderType?: OrderExecutionType;
      limitUnderlying?: string;
      limitPrice?: number;
      endClientId?: string;
      custodianOrgId?: string;
      isin?: string;
      valoren?: string;
      fixingPrices?: Record<string, number>;
      tradeDate?: string;
      issueDate?: string;
      finalValuationDate?: string;
      maturityDate?: string;
    },
  ) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/amend`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  cancelOrder: (orderId: string, reason: string) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({reason}),
    }),

  confirmOrderTs: (
    orderId: string,
    body: {
      isin?: string;
      valoren?: string;
      fixingPrices?: Record<string, number>;
      autoFetchMarketFixing?: boolean;
      tradeDate?: string;
      issueDate?: string;
      finalValuationDate?: string;
      maturityDate?: string;
      officialSchedule?: OrderScheduleOverride[];
      finalTsDocument?: {
        name: string;
        mimeType?: string;
        sizeBytes?: number;
        contentBase64?: string;
        url?: string;
        note?: string;
      };
      reason?: string;
    },
  ) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/confirm-ts`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  addOrderDocument: (
    orderId: string,
    body: {
      type: OrderDocumentType;
      name: string;
      mimeType?: string;
      sizeBytes?: number;
      contentBase64?: string;
      url?: string;
      note?: string;
    },
  ) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/documents`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateOrderCustodian: (orderId: string, status: CustodianStatus, note?: string) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/custodian`, {
      method: 'PATCH',
      body: JSON.stringify({status, note}),
    }),

  splitOrder: (orderId: string, allocations: SplitAllocationItem[], reason?: string) =>
    request<TradeOrder[]>(`/orders/${encodeURIComponent(orderId)}/split`, {
      method: 'POST',
      body: JSON.stringify({allocations, reason}),
    }),

  createUnwindOrder: (body: {positionId: string; notional: number; unwindPrice: number; reason?: string}) =>
    request<TradeOrder>('/orders/unwind', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  settleOrder: (orderId: string, isin?: string, valoren?: string) =>
    request<LifecyclePosition>(`/orders/${encodeURIComponent(orderId)}/settle`, {
      method: 'POST',
      body: JSON.stringify({isin, valoren}),
    }),

  // ======================== Market Data (免费股票搜索 / 实时行情 / 节假日) ========================
  searchStocks: (q: string) =>
    request<StockSearchItem[]>(`/market/search?q=${encodeURIComponent(q)}`),

  getMarketQuotes: (symbols: string[]) =>
    request<Record<string, StockQuote>>(
      `/market/quotes?symbols=${encodeURIComponent(symbols.join(','))}`,
    ),

  getMarketHolidays: (markets: string[], year?: number) =>
    request<MarketHolidayItem[]>(
      `/market/holidays?markets=${encodeURIComponent(markets.join(','))}${year ? `&year=${year}` : ''}`,
    ),

  // ======================== Lifecycle ========================
  getPositionSchedule: (posId: string, asOfDate?: string) =>
    request<PositionScheduleOverview>(
      `/positions/${encodeURIComponent(posId)}/schedule${asOfDate ? `?asOfDate=${encodeURIComponent(asOfDate)}` : ''}`,
    ),

  evaluatePositionMarket: (
    posId: string,
    body?: {asOfDate?: string; forceNextPeriod?: boolean; spotOverrides?: Record<string, number>},
  ) =>
    request<{position: LifecyclePosition; generatedEventsCount: number; missingDate?: string}>(
      `/positions/${encodeURIComponent(posId)}/evaluate-market`,
      {method: 'POST', body: JSON.stringify(body || {})},
    ),

  runLifecycleBatch: (asOfDate?: string) =>
    request<{
      asOfDate: string;
      scannedActiveCount: number;
      evaluatedPositions: number;
      generatedEventsCount: number;
      missingDataCount: number;
      details: Array<{positionId: string; code: string; generated: number; status: string}>;
    }>('/positions/run-batch', {
      method: 'POST',
      body: JSON.stringify(asOfDate ? {asOfDate} : {}),
    }),

  observePosition: (posId: string, observedPricePct: number, date: string, sourceRef: string, periodHighPct?: number) =>
    request<LifecyclePosition>(`/positions/${encodeURIComponent(posId)}/observe`, {
      method: 'POST',
      body: JSON.stringify({observedPricePct, date, sourceRef, periodHighPct}),
    }),

  // ======================== Paginated Query & Custom Export ========================
  queryRfqs: (params: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    status?: string;
    productCode?: string;
    dateFrom?: string;
    dateTo?: string;
    onlyQuotable?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim());
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.productCode && params.productCode !== 'all') qs.set('productCode', params.productCode);
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    if (params.onlyQuotable) qs.set('onlyQuotable', '1');
    return request<{
      items: RfqRequest[];
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
      stats: {
        total: number;
        pending: number;
        submitted: number;
        inquiring: number;
        released: number;
        quoted: number;
        ordered: number;
        expired: number;
        closed: number;
      };
    }>(`/rfqs?${qs.toString()}`);
  },

  queryOrders: (params: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    status?: string;
    productCode?: string;
    dateFrom?: string;
    dateTo?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim());
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.productCode && params.productCode !== 'all') qs.set('productCode', params.productCode);
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    return request<{
      items: TradeOrder[];
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
      stats: OrderListStats;
    }>(`/orders?${qs.toString()}`);
  },

  queryDeskRevenue: (params: DeskRevenueQuery, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.pageSize !== undefined) qs.set('pageSize', String(params.pageSize));
    if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim());
    if (params.currency) qs.set('currency', params.currency);
    if (params.status) qs.set('status', params.status);
    if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params.dateTo) qs.set('dateTo', params.dateTo);
    return request<DeskRevenuePage>(`/finance/revenue?${qs}`, {signal});
  },

  queryPositions: (params: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    status?: string;
    endClientId?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.keyword?.trim()) qs.set('keyword', params.keyword.trim());
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.endClientId) qs.set('endClientId', params.endClientId);
    return request<{
      items: LifecyclePosition[];
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
      stats: PositionListStats;
    }>(`/positions?${qs.toString()}`);
  },

  listExportTemplates: (module: ExportModule) =>
    request<{
      module: ExportModule;
      fields: ExportFieldDef[];
      presets: ExportTemplateRecord[];
      templates: ExportTemplateRecord[];
    }>(`/exports/templates?module=${encodeURIComponent(module)}`),

  createExportTemplate: (body: {
    module: ExportModule;
    name: string;
    scope?: ExportTemplateScope;
    isDefault?: boolean;
    columns: ExportColumnConfig[];
  }) =>
    request<ExportTemplateRecord>('/exports/templates', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateExportTemplate: (
    id: string,
    body: {
      name?: string;
      scope?: ExportTemplateScope;
      isDefault?: boolean;
      columns?: ExportColumnConfig[];
    },
  ) =>
    request<ExportTemplateRecord>(`/exports/templates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteExportTemplate: (id: string) =>
    request<{deleted: boolean; id: string}>(`/exports/templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  downloadExportFile: async (body: {
    module: ExportModule;
    format: ExportFormat;
    columns: ExportColumnConfig[];
    ids?: string[];
    filters?: Record<string, unknown>;
    templateName?: string;
  }): Promise<{filename: string; rowCount: number}> => {
    let res = await rawFetch('/exports/download', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      const nextToken = await trySilentRefresh();
      if (nextToken) {
        res = await rawFetch('/exports/download', {
          method: 'POST',
          body: JSON.stringify(body),
        }, nextToken);
      } else {
        if (onUnauthorizedHandler) onUnauthorizedHandler();
        throw new Error('登录已过期，请重新登录');
      }
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error((errBody as {message?: string}).message || `导出失败 (${res.status})`);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const mUtf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const mPlain = /filename="?([^";]+)"?/i.exec(disposition);
    const filename = mUtf8
      ? decodeURIComponent(mUtf8[1])
      : mPlain
        ? mPlain[1]
        : `export.${body.format === 'csv' ? 'csv' : 'xlsx'}`;
    const rowCount = Number(res.headers.get('X-Export-Row-Count') || '0');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return {filename, rowCount};
  },
};
