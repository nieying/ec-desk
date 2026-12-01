import type {
  AuditLogRecord,
  AuthUser,
  Catalog,
  DailyQuoteItem,
  DataScope,
  DelistReason,
  EndClient,
  LifecyclePosition,
  LoginResponse,
  MarketplaceListing,
  Organization,
  ParamAtom,
  ProductDef,
  RfqRequest,
  RoleCode,
  RoleDef,
  TotpSetupResponse,
  TradeOrder,
  UserRecord,
} from '@ec-desk/shared';

export interface BootstrapPayload {
  user: AuthUser;
  orgs: Organization[];
  endClients: EndClient[];
  catalog: Catalog;
  rfqs: RfqRequest[];
  dailyQuotes: DailyQuoteItem[];
  listings: MarketplaceListing[];
  orders: TradeOrder[];
  positions: LifecyclePosition[];
}

export interface HealthPayload {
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

  listUsers: () => request<UserRecord[]>('/users'),

  createUser: (body: {
    email: string;
    displayName: string;
    orgId?: string;
    roleCode: RoleCode;
    dataScope?: DataScope;
    coveredOrgIds?: string[];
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

  listAuditLogs: (limit = 100) => request<AuditLogRecord[]>(`/audit-logs?limit=${limit}`),

  // ======================== System ========================
  health: () => request<HealthPayload>('/health', {}, false),
  bootstrap: () => request<BootstrapPayload>('/bootstrap'),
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

  // ======================== Orgs & EndClients ========================
  toggleOrgProduct: (orgId: string, productCode: string) =>
    request<Organization>(`/orgs/${encodeURIComponent(orgId)}/toggle-product`, {
      method: 'POST',
      body: JSON.stringify({productCode}),
    }),
  addClient: (input: Omit<EndClient, 'id'>) =>
    request<EndClient>('/clients', {method: 'POST', body: JSON.stringify(input)}),

  // ======================== RFQs ========================
  submitRfq: (input: {
    endClientId: string;
    discloseEndClient: boolean;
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

  // ======================== Marketplace ========================
  createListing: (input: {
    rfqId: string;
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
  orderFromRfq: (rfqId: string, notional?: number) =>
    request<TradeOrder>('/orders/from-rfq', {
      method: 'POST',
      body: JSON.stringify({rfqId, notional}),
    }),

  orderFromDaily: (dailyQuoteId: string, endClientId: string, notional: number) =>
    request<TradeOrder>('/orders/from-daily', {
      method: 'POST',
      body: JSON.stringify({dailyQuoteId, endClientId, notional}),
    }),

  createOfflineOrder: (input: {
    source: 'external' | 'secondary';
    buyerOrgId: string;
    endClientId: string;
    issuerOrgId: string;
    productCode: string;
    productName: string;
    underlying: string;
    tenor?: string;
    currency: string;
    notional: number;
    clientPrice: number;
    nakedPrice: number;
    uf: number;
    isin?: string;
  }) => request<TradeOrder>('/orders/offline', {method: 'POST', body: JSON.stringify(input)}),

  approveOrder: (orderId: string, approved: boolean) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({approved}),
    }),

  lastLookOrder: (orderId: string, action: 'confirm' | 'reprice' | 'decline', newClientPrice?: number) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/last-look`, {
      method: 'POST',
      body: JSON.stringify({action, newClientPrice}),
    }),

  replyReprice: (orderId: string, accept: boolean) =>
    request<TradeOrder>(`/orders/${encodeURIComponent(orderId)}/reprice-reply`, {
      method: 'POST',
      body: JSON.stringify({accept}),
    }),

  settleOrder: (orderId: string, isin?: string, valoren?: string) =>
    request<LifecyclePosition>(`/orders/${encodeURIComponent(orderId)}/settle`, {
      method: 'POST',
      body: JSON.stringify({isin, valoren}),
    }),

  // ======================== Lifecycle ========================
  observePosition: (posId: string, observedPricePct: number, date: string) =>
    request<LifecyclePosition>(`/positions/${encodeURIComponent(posId)}/observe`, {
      method: 'POST',
      body: JSON.stringify({observedPricePct, date}),
    }),
};
