import {DESK_REVENUE_STATUSES, hasPermission, type AuthUser} from '@ec-desk/shared';
import {Prisma} from '@prisma/client';

export type WorkspaceDomain = 'rfq' | 'order' | 'position';
type Db = Prisma.TransactionClient;
type AudienceRow = {buyerOrgId: string; endClientId: string; createdByUserId: string | null};
type OrderAudience = AudienceRow & {direction: string; status: string; isSplitParent: boolean};

const key = (domain: WorkspaceDomain, ...audience: string[]) => JSON.stringify([domain, ...audience]);

export function workspaceKeys(user: AuthUser): Map<string, WorkspaceDomain> {
  const keys = new Map<string, WorkspaceDomain>();
  const domains: WorkspaceDomain[] = [];
  if (hasPermission(user, 'rfq:read')) domains.push('rfq');
  if (hasPermission(user, 'order:read')) domains.push('order');
  else if (user.side === 'desk' && user.canViewInternalPrice && hasPermission(user, 'finance:read')) {
    if (user.dataScope === 'covered_orgs') {
      for (const org of user.coveredOrgIds) keys.set(key('order', 'finance', org), 'order');
    } else {
      keys.set(key('order', 'finance'), 'order');
    }
  }
  if (hasPermission(user, 'lifecycle:read')) domains.push('position');

  for (const domain of domains) {
    const add = (...audience: string[]) => keys.set(key(domain, ...audience), domain);
    if (user.side === 'desk') {
      if (user.dataScope === 'covered_orgs') {
        for (const org of user.coveredOrgIds) add('covered', org);
      } else {
        add('desk');
      }
    } else if (user.side === 'issuer') {
      add('issuer', user.orgId);
    } else if (user.linkedEndClientId) {
      add('client', user.orgId, user.linkedEndClientId);
    } else if (user.dataScope === 'self') {
      add('advisor', user.orgId, user.id);
      add('unassigned', user.orgId);
    } else {
      add('buyer', user.orgId);
    }
  }
  return keys;
}

async function rowKeys(
  db: Db, domain: WorkspaceDomain, row: AudienceRow,
  buyerVisible: boolean, issuerIds: string[],
): Promise<string[]> {
  const org = row.buyerOrgId;
  const keys = [key(domain, 'desk'), key(domain, 'covered', org)];
  for (const issuer of issuerIds) if (issuer) keys.push(key(domain, 'issuer', issuer));
  if (!buyerVisible) return keys;

  keys.push(key(domain, 'buyer', org));
  if (row.endClientId) {
    keys.push(key(domain, 'client', org, row.endClientId));
    const client = await db.endClient.findUnique({
      where: {id: row.endClientId}, select: {buyerOrgId: true, advisorUserId: true},
    });
    if (client?.buyerOrgId === org) {
      keys.push(client.advisorUserId
        ? key(domain, 'advisor', org, client.advisorUserId)
        : key(domain, 'unassigned', org));
    }
  } else {
    keys.push(row.createdByUserId
      ? key(domain, 'advisor', org, row.createdByUserId)
      : key(domain, 'unassigned', org));
  }
  return keys;
}

const audience = {buyerOrgId: true, endClientId: true, createdByUserId: true} as const;
type ChangeContext = {previousOrder?: OrderAudience; changedIssuerIds?: string[]; buyerQuoteWasVisible?: boolean};

function isRevenueOrder(row: OrderAudience) {
  return row.direction === 'buy' && !row.isSplitParent && DESK_REVENUE_STATUSES.some(status => status === row.status);
}

/** 把可读台账的失效版本写入业务事务；按固定顺序锁键，避免跨域更新顺序互反。 */
export async function reviseWorkspace(
  db: Db, action: string, target: string, id: string, context?: ChangeContext,
) {
  const groups: string[][] = [];
  async function rfq(rfqId: string, buyerVisible: boolean, issuerIds?: string[]) {
    const row = await db.rfqRequest.findUnique({
      where: {id: rfqId},
      select: {...audience, issuerQuotes: {select: {issuerOrgId: true}, distinct: ['issuerOrgId']}},
    });
    if (row) groups.push(await rowKeys(db, 'rfq', row, buyerVisible, issuerIds ?? row.issuerQuotes.map(q => q.issuerOrgId)));
  }
  async function position(where: Prisma.LifecyclePositionWhereUniqueInput) {
    const row = await db.lifecyclePosition.findUnique({where, select: {...audience, calcAgentOrgId: true}});
    if (row) groups.push(await rowKeys(db, 'position', row, true, [row.calcAgentOrgId]));
  }

  if (target === 'rfq') {
    await rfq(id, action !== 'RFQ_SIMULATE_QUOTES', context?.changedIssuerIds);
  } else if (target === 'issuer_quote') {
    const quote = await db.issuerQuote.findUnique({where: {id}, select: {rfqId: true, issuerOrgId: true}});
    if (quote) await rfq(quote.rfqId, Boolean(context?.buyerQuoteWasVisible), [quote.issuerOrgId]);
  } else if (target === 'order') {
    const rows = await db.tradeOrder.findMany({
      where: action === 'ORDER_SPLIT' ? {OR: [{id}, {parentOrderId: id}]} : {id},
      select: {...audience, issuerOrgId: true, rfqId: true, unwindPositionId: true, direction: true, status: true, isSplitParent: true},
    });
    const financeKeys = (org: string) => [key('order', 'finance'), key('order', 'finance', org)];
    for (const row of rows) {
      groups.push(await rowKeys(db, 'order', row, true, [row.issuerOrgId]));
      if (isRevenueOrder(row)) groups.push(financeKeys(row.buyerOrgId));
    }
    if (context?.previousOrder) {
      const previous = context.previousOrder;
      if (rows[0]?.endClientId !== previous.endClientId || rows[0]?.buyerOrgId !== previous.buyerOrgId) {
        groups.push(await rowKeys(db, 'order', previous, true, []));
      }
      if (isRevenueOrder(previous)) groups.push(financeKeys(previous.buyerOrgId));
    }
    if (action === 'ORDER_CREATE' && rows[0]?.rfqId) await rfq(rows[0].rfqId, true);
    if (action === 'ORDER_SETTLE') await position({orderId: id});
    if (action === 'ORDER_UNWIND_SETTLE' && rows[0]?.unwindPositionId) await position({id: rows[0].unwindPositionId});
  } else if (target === 'position') {
    await position({id});
  }

  const keys = [...new Set(groups.flat())].sort();
  if (keys.length) {
    await db.$executeRaw`
      INSERT INTO "WorkspaceRevision" ("key")
      SELECT key FROM unnest(ARRAY[${Prisma.join(keys)}]::text[]) AS t(key) ORDER BY key
      ON CONFLICT ("key") DO UPDATE SET "revision" = "WorkspaceRevision"."revision" + 1
    `;
  }
}
