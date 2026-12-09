import {BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {
  type ActiveSession,
  computeClientPrice,
  computeGrossMargin,
  isSettlementSelectableProduct,
  normalizeSettlementType,
  normalizeTerms,
  orgShortLabel,
  parseUnderlyings,
  projectRfqForSession,
  round2,
  simulateIssuerNakedQuote,
  TERMS_SCHEMA_VERSION,
} from '@ec-desk/shared';
import {AuditService} from '../../common/audit.service';
import {assertBuyerModule} from '../../common/buyer-modules.guard';
import {mapDaily, mapOrg, mapRfq, nowLabel} from '../../common/mappers';
import {assertDemoFeaturesEnabled} from '../../common/runtime-config';
import {requireSide, type AuthenticatedSession} from '../../common/session';
import {PrismaService} from '../../infra/prisma.service';

@Injectable()
export class RfqService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async submitBuyerRfq(
    session: AuthenticatedSession,
    input: {
      endClientId?: string;
      discloseEndClient?: boolean;
      contractId?: string;
      contractIds?: string[];
      autoQuote?: boolean;
      productId: string;
      productCode: string;
      productName: string;
      solveKey: string;
      solveTitle: string;
      solveSuffix: string;
      notional: number;
      currency: string;
      terms: Record<string, string>;
    },
  ) {
    requireSide(session, 'buyer');
    const buyer = await this.prisma.organization.findUnique({where: {id: session.buyerOrgId}});
    if (!buyer) throw new NotFoundException('买方机构不存在');
    assertBuyerModule(session, mapOrg(buyer), 'rfq', 'create');
    if (buyer.status !== 'active') {
      throw new ForbiddenException('当前机构已被暂停，暂不允许发起新询价');
    }
    if (buyer.dailyRfqLimit != null && buyer.dailyRfqLimit > 0) {
      const todayPrefix = nowLabel().slice(0, 10);
      const todayRfqCount = await this.prisma.rfqRequest.count({
        where: {
          buyerOrgId: buyer.id,
          createdAt: {startsWith: todayPrefix},
        },
      });
      if (todayRfqCount >= buyer.dailyRfqLimit) {
        throw new BadRequestException(
          `已达到本机构每日询价次数上限（${buyer.dailyRfqLimit} 次/日），如需提高配额请联系平台管理员`,
        );
      }
    }
    const allowed = Array.isArray(buyer.allowedProducts) ? (buyer.allowedProducts as string[]) : [];
    if (allowed.length && !allowed.includes(input.productCode)) {
      throw new ForbiddenException(`机构未开通产品 ${input.productCode} 的询价准入权限`);
    }

    // 校验并关联机构合约通道（支持同时多选平台合约 + 自有合约）
    const orgContracts = await this.prisma.orgContract.findMany({
      where: {orgId: buyer.id},
      orderBy: {seq: 'asc'},
    });
    const requestedIds = Array.isArray(input.contractIds) && input.contractIds.length
      ? Array.from(new Set(input.contractIds.filter(Boolean)))
      : input.contractId
        ? [input.contractId]
        : [];

    let selectedContracts: typeof orgContracts = [];
    if (requestedIds.length) {
      for (const cid of requestedIds) {
        const found = orgContracts.find((c) => c.id === cid);
        if (!found) {
          throw new ForbiddenException('所选合约不存在或不属于当前机构');
        }
        if (found.status !== 'active') {
          throw new BadRequestException(`所选合约（${found.name}）已停用，无法用于询价`);
        }
        if (found.allowQuote === false) {
          throw new ForbiddenException(`所选发行商合约（${found.name}）未开启询价权限`);
        }
        selectedContracts.push(found);
      }
    } else {
      // 未指定合约时，默认同时走本机构所有生效且开启询价权限的发行商合约（平台分销 + 自有直签）
      selectedContracts = orgContracts.filter((c) => c.status === 'active' && c.allowQuote !== false);
    }

    // 过滤出实际支持当前产品的生效合约；若用户显式选了合约但全部不支持该产品，则拒绝
    let applicableContracts = selectedContracts;
    if (selectedContracts.length) {
      applicableContracts = selectedContracts.filter((c) => {
        const prods = Array.isArray(c.productCodes) ? (c.productCodes as string[]) : [];
        return !prods.length || prods.includes(input.productCode);
      });
      if (!applicableContracts.length) {
        const names = selectedContracts.map((c) => c.name).join('、');
        throw new ForbiddenException(
          `所选合约（${names}）均未配置产品 ${input.productCode}，请联系本机构管理员调整合约`,
        );
      }
    }

    // 终端客户自主下单账号（linkedEndClientId 非空）：强制绑定本人档案，严禁替其他客户询价
    const linkedEcId = (session.user.linkedEndClientId || '').trim();
    const rawClientId = linkedEcId || (input.endClientId || '').trim();
    if (linkedEcId && input.endClientId && input.endClientId.trim() !== linkedEcId) {
      throw new ForbiddenException('终端客户自主账号仅可为本人账户发起询价');
    }
    let resolvedClientId = '';
    let resolvedClientName = '未指定客户（待分享）';
    let resolvedAdvisorName = session.user.displayName || '投资顾问';
    let resolvedDisclose = false;
    if (rawClientId) {
      const client = await this.prisma.endClient.findUnique({where: {id: rawClientId}});
      if (!client || client.buyerOrgId !== buyer.id) {
        throw new BadRequestException('终端客户不属于当前买方机构');
      }
      if (!linkedEcId && session.user.dataScope === 'self' && client.advisorUserId && client.advisorUserId !== session.user.id) {
        throw new ForbiddenException('投顾无权代同事名下的终端客户发起询价');
      }
      resolvedClientId = client.id;
      resolvedClientName = client.name;
      resolvedAdvisorName = linkedEcId ? `${client.name} (自主)` : (client.advisorName || resolvedAdvisorName);
      resolvedDisclose = Boolean(input.discloseEndClient);
    }

    const primaryUnderlying = parseUnderlyings(input.terms?.underlying)[0];
    const resolvedCurrency = input.currency?.trim() || input.terms?.currency?.trim() || primaryUnderlying.quoteCurrency || 'USD';
    const normalized = normalizeTerms({
      ...input.terms,
      currency: resolvedCurrency,
    });
    const nextTerms: Record<string, string> = {...normalized.terms};
    if (isSettlementSelectableProduct(input.productCode) && !nextTerms.settlementType) {
      nextTerms.settlementType = normalizeSettlementType(input.terms?.settlementType) === 'Cash' ? '0' : '1';
    }
    const primaryContract = applicableContracts[0];
    const contractIdsVal = applicableContracts.map((c) => c.id);
    const contractSummaryName = applicableContracts.map((c) => c.name).join(' + ') || null;
    const shouldAutoQuote = input.autoQuote !== false;

    // 自动电子直连（模拟 FIX / API / Email）：按已选生效合约 × 活跃发行商自动路由、尊重发行商支持产品与报价通道
    const autoQuotesData: Array<{
      id: string;
      issuerOrgId: string;
      issuerName: string;
      contractId: string | null;
      contractName: string | null;
      contractMode: string | null;
      contractUfBps: number | null;
      status: string;
      nakedValue: number | null;
      uf: number | null;
      grossMargin: number | null;
      clientPrice: number | null;
      validUntil: string | null;
      updatedAt: string;
    }> = [];

    if (shouldAutoQuote) {
      const allowedIssuers = Array.isArray(buyer.allowedIssuers) ? (buyer.allowedIssuers as string[]) : [];
      const activeIssuers = await this.prisma.organization.findMany({
        where: {roleType: 'issuer', status: 'active'},
      });
      const issuerMap = new Map(activeIssuers.map((i) => [i.id, i]));
      const tenorNum = Number(nextTerms.tenor || 6);
      const validUntil = '18:30';
      const now = nowLabel();
      const seenKeys = new Set<string>();

      const pushSimulatedQuote = (
        iss: (typeof activeIssuers)[number],
        ctr?: (typeof applicableContracts)[number],
      ) => {
        const dedupKey = `${iss.id}::${ctr?.id ?? 'default'}`;
        if (seenKeys.has(dedupKey)) return;
        // 发行商若配置了支持产品清单且不包含当前产品，跳过自动路由
        const supported = Array.isArray(iss.supportedProducts) ? (iss.supportedProducts as string[]) : [];
        if (supported.length && !supported.includes(input.productCode)) {
          return;
        }
        seenKeys.add(dedupKey);

        // 非 FIX_API 通道（EMAIL / MANUAL）建出待回价单，等待发行商报价员回复或交易台代录
        if (iss.quoteChannel === 'EMAIL' || iss.quoteChannel === 'MANUAL') {
          autoQuotesData.push({
            id: `iq-${Date.now()}-${iss.id.slice(-3)}-${Math.random().toString(36).slice(2, 6)}`,
            issuerOrgId: iss.id,
            issuerName: orgShortLabel(iss),
            contractId: ctr?.id ?? null,
            contractName: ctr?.name ?? null,
            contractMode: ctr?.mode ?? null,
            contractUfBps: ctr ? ctr.defaultUfBps : 60,
            status: 'pending',
            nakedValue: null,
            uf: null,
            grossMargin: null,
            clientPrice: null,
            validUntil: null,
            updatedAt: now,
          });
          return;
        }

        const nakedValue = simulateIssuerNakedQuote(input.solveKey, nextTerms, iss.id);
        const ufPercent = round2((ctr ? ctr.defaultUfBps : 60) / 100);
        const clientPrice = computeClientPrice(input.solveKey, nakedValue, ufPercent, tenorNum);
        const grossMargin = computeGrossMargin(input.solveKey, nakedValue, clientPrice, ufPercent);
        autoQuotesData.push({
          id: `iq-${Date.now()}-${iss.id.slice(-3)}-${Math.random().toString(36).slice(2, 6)}`,
          issuerOrgId: iss.id,
          issuerName: orgShortLabel(iss),
          contractId: ctr?.id ?? null,
          contractName: ctr?.name ?? null,
          contractMode: ctr?.mode ?? null,
          contractUfBps: ctr ? ctr.defaultUfBps : 60,
          status: 'released',
          nakedValue,
          uf: ufPercent,
          grossMargin,
          clientPrice,
          validUntil,
          updatedAt: now,
        });
      };

      if (applicableContracts.length) {
        for (const ctr of applicableContracts) {
          const ctrIssuerIds = ctr.issuerOrgId
            ? [ctr.issuerOrgId]
            : Array.isArray(ctr.issuerOrgIds)
              ? (ctr.issuerOrgIds as string[])
              : [];
          for (const iid of ctrIssuerIds) {
            const iss = issuerMap.get(iid);
            if (iss) pushSimulatedQuote(iss, ctr);
          }
        }
      } else {
        const fallbackIssuers = allowedIssuers.length
          ? activeIssuers.filter((i) => allowedIssuers.includes(i.id))
          : activeIssuers;
        for (const iss of fallbackIssuers) {
          pushSimulatedQuote(iss);
        }
      }
    }

    // 选出最优对客价作为默认 releasedQuoteId（票息越高越好，执行价/发行价越低越好）
    const higherIsBetter = input.solveKey.toLowerCase().includes('coupon');
    const releasedAutoQuotes = autoQuotesData.filter(
      (q): q is typeof q & {clientPrice: number} => q.status === 'released' && q.clientPrice !== null,
    );
    let bestAutoQuoteId: string | null = null;
    if (releasedAutoQuotes.length) {
      const sorted = [...releasedAutoQuotes].sort((a, b) =>
        higherIsBetter ? b.clientPrice - a.clientPrice : a.clientPrice - b.clientPrice,
      );
      bestAutoQuoteId = sorted[0].id;
    }

    const rfqStatus = releasedAutoQuotes.length
      ? 'released'
      : autoQuotesData.length
        ? 'routed'
        : 'submitted';

    const data = {
        buyerOrgId: buyer.id,
        buyerOrgName: buyer.name,
        advisorName: resolvedAdvisorName,
        createdByUserId: session.user.id,
        endClientId: resolvedClientId,
        endClientName: resolvedClientName,
        discloseEndClient: resolvedDisclose,
        productId: input.productId,
        productCode: input.productCode,
        productName: input.productName,
        solveKey: input.solveKey,
        solveTitle: input.solveTitle,
        solveSuffix: input.solveSuffix,
        contractIds: (contractIdsVal.length ? contractIdsVal : null) as unknown as object,
        contractId: primaryContract?.id ?? null,
        contractName: contractSummaryName,
        contractMode: primaryContract?.mode ?? null,
        notional: input.notional,
        currency: resolvedCurrency,
        underlying: normalized.searchable.underlying || null,
        termsSchemaVersion: TERMS_SCHEMA_VERSION,
        terms: nextTerms as unknown as object,
        status: rfqStatus,
        claimedByDesk: autoQuotesData.length ? '自动电子路由 (FIX / API)' : null,
        releasedQuoteId: bestAutoQuoteId,
        createdAt: nowLabel(),
        ...(autoQuotesData.length ? {issuerQuotes: {create: autoQuotesData}} : {}),
    };
    const row = await this.prisma.$transaction(async tx => {
      const [{seq}] = await tx.$queryRaw<{seq: number}[]>`
        SELECT nextval(pg_get_serial_sequence('"RfqRequest"', 'seq'))::integer AS seq`;
      const submitted = await tx.rfqRequest.create({
        data: {...data, id: `rfq-live-${seq}`, code: `RFQ-LIVE-${seq}`, seq},
        include: {issuerQuotes: true},
      });
      await this.audit.record(
        tx, session, 'RFQ_SUBMIT', 'rfq', submitted.id,
        `${submitted.code} (${submitted.productCode}${contractIdsVal.length ? ` / ${contractIdsVal.length}条合约` : ''}${autoQuotesData.length ? ` / 自动直连回价 ${autoQuotesData.length} 条` : ''}${resolvedClientId ? '' : ' / 未指定客户'})`,
      );
      return submitted;
    });
    return projectRfqForSession(mapRfq(row), session);
  }

  async dispatchRfq(session: ActiveSession, rfqId: string, issuerOrgIds: string[], discloseEndClient: boolean) {
    requireSide(session, 'desk');
    const existing = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!existing) throw new NotFoundException('询价单不存在');

    const issuers = await this.prisma.organization.findMany({
      where: {id: {in: issuerOrgIds}, roleType: 'issuer'},
    });

    // 加载该询价单绑定的生效合约（支持多合约同时拆发，区分平台分销 vs 自有合约）
    const boundContractIds = Array.isArray(existing.contractIds)
      ? (existing.contractIds as string[])
      : existing.contractId
        ? [existing.contractId]
        : [];
    const boundContracts = boundContractIds.length
      ? await this.prisma.orgContract.findMany({
          where: {id: {in: boundContractIds}, status: 'active'},
          orderBy: {seq: 'asc'},
        })
      : [];

    let createdCount = 0;
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.rfqRequest.updateMany({
        where: {id: rfqId, status: {equals: existing.status, notIn: ['ordered', 'closed']}},
        data: {
          claimedByDesk: 'Jason Li (交易台)',
          discloseEndClient: existing.endClientId ? discloseEndClient : false,
          status: 'inquiring',
        },
      });
      if (changed.count !== 1) throw new ConflictException('询价状态已变更，不能重新拆发');
      for (const iss of issuers) {
        const matchedContracts = boundContracts.filter((c) => {
          const ids = Array.isArray(c.issuerOrgIds) ? (c.issuerOrgIds as string[]) : [];
          return ids.includes(iss.id);
        });

        if (matchedContracts.length) {
          for (const ctr of matchedContracts) {
            if (existing.issuerQuotes.some((q) => q.issuerOrgId === iss.id && q.contractId === ctr.id)) {
              continue;
            }
            await tx.issuerQuote.create({
              data: {
                id: `iq-${Date.now()}-${iss.id.slice(-3)}-${Math.random().toString(36).slice(2, 6)}`,
                rfqId,
                issuerOrgId: iss.id,
                issuerName: orgShortLabel(iss),
                contractId: ctr.id,
                contractName: ctr.name,
                contractMode: ctr.mode,
                contractUfBps: ctr.defaultUfBps,
                status: 'pending',
                updatedAt: nowLabel(),
              },
            });
            createdCount += 1;
          }
        } else {
          if (existing.issuerQuotes.some((q) => q.issuerOrgId === iss.id && !q.contractId)) continue;
          await tx.issuerQuote.create({
            data: {
              id: `iq-${Date.now()}-${iss.id.slice(-3)}-${Math.random().toString(36).slice(2, 6)}`,
              rfqId,
              issuerOrgId: iss.id,
              issuerName: orgShortLabel(iss),
              status: 'pending',
              updatedAt: nowLabel(),
            },
          });
          createdCount += 1;
        }
      }
      await this.audit.record(tx, session, 'RFQ_DISPATCH', 'rfq', rfqId, `拆发 ${createdCount || issuers.length} 条发行商合约通道`);
    });
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return mapRfq(updated!);
  }

  async replyIssuerQuote(
    session: ActiveSession,
    rfqId: string,
    issuerOrgId: string,
    payload:
      | {action: 'quote'; nakedValue: number; validUntil: string; quoteId?: string}
      | {action: 'reject'; reason: string; quoteId?: string},
  ) {
    requireSide(session, 'issuer', 'desk');
    const targetIssuerId = session.side === 'issuer' ? session.issuerOrgId : issuerOrgId;
    const iq = payload.quoteId
      ? await this.prisma.issuerQuote.findFirst({
          where: {id: payload.quoteId, rfqId, ...(session.side === 'issuer' ? {issuerOrgId: targetIssuerId} : {})},
        })
      : await this.prisma.issuerQuote.findFirst({
          where: {rfqId, issuerOrgId: targetIssuerId},
        });
    if (!iq) throw new NotFoundException('该发行商未收到此询价');

    const data = payload.action === 'reject'
          ? {
              status: 'rejected',
              rejectReason: payload.reason || '无法报价',
              updatedAt: nowLabel(),
            }
          : {
              status: 'quoted',
              nakedValue: round2(payload.nakedValue),
              validUntil: payload.validUntil,
              rejectReason: null,
              updatedAt: nowLabel(),
            };
    await this.prisma.$transaction(async tx => {
      // 自动直连报价可以更新。若旧报价已对客可见，同事务撤下旧价并刷新买方。
      const buyerQuoteWasVisible = iq.status === 'released' && iq.clientPrice != null;
      if (iq.status === 'released') {
        const [rfq] = await tx.$queryRaw<{status: string; releasedQuoteId: string | null}[]>`
          SELECT "status", "releasedQuoteId" FROM "RfqRequest" WHERE "id" = ${rfqId} FOR UPDATE`;
        if (!rfq || ['ordered', 'closed'].includes(rfq.status)) throw new ConflictException('询价已结束');
        if (rfq.releasedQuoteId === iq.id) {
          const next = await tx.issuerQuote.findFirst({
            where: {rfqId, id: {not: iq.id}, status: 'released', clientPrice: {not: null}},
            orderBy: {id: 'asc'}, select: {id: true},
          });
          await tx.rfqRequest.update({
            where: {id: rfqId},
            data: {releasedQuoteId: next?.id ?? null, status: !next && rfq.status === 'released' ? 'inquiring' : rfq.status},
          });
        }
      }
      const updated = await tx.issuerQuote.updateMany({
        where: {id: iq.id, status: iq.status},
        data,
      });
      if (updated.count !== 1) throw new ConflictException('报价状态已变更，请刷新后重试');
      await this.audit.record(tx, session, 'ISSUER_REPLY', 'issuer_quote', iq.id, payload.action, {buyerQuoteWasVisible});
    });
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return projectRfqForSession(mapRfq(updated!), session);
  }

  async releaseQuoteToBuyer(session: ActiveSession, rfqId: string, quoteId: string, ufPercent: number) {
    requireSide(session, 'desk');
    const rfq = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!rfq) throw new NotFoundException('询价单不存在');
    const iq = rfq.issuerQuotes.find((q) => q.id === quoteId);
    if (!iq || iq.nakedValue == null) throw new BadRequestException('发行商尚未报出有效内部价');

    const terms = rfq.terms as Record<string, string>;
    const tenor = Number(terms.tenor || 6);
    const clientPrice = computeClientPrice(rfq.solveKey, iq.nakedValue, ufPercent, tenor);
    const grossMargin = computeGrossMargin(rfq.solveKey, iq.nakedValue, clientPrice, ufPercent);

    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.rfqRequest.updateMany({
        where: {id: rfqId, status: {equals: rfq.status, notIn: ['ordered', 'closed']}},
        data: {releasedQuoteId: iq.id, status: 'released'},
      });
      if (changed.count !== 1) throw new ConflictException('询价状态已变更，不能释放报价');
      const released = await tx.issuerQuote.updateMany({
        where: {id: iq.id, status: iq.status, nakedValue: iq.nakedValue},
        data: {
          uf: round2(ufPercent),
          grossMargin,
          clientPrice,
          status: 'released',
          updatedAt: nowLabel(),
        },
      });
      if (released.count !== 1) throw new ConflictException('报价已更新，请刷新后释放');
      await this.audit.record(tx, session, 'RFQ_RELEASE', 'rfq', rfqId, `${iq.issuerName} UF=${ufPercent}% -> 对客价=${clientPrice}`);
    });

    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return mapRfq(updated!);
  }

  async unreleaseQuote(session: AuthenticatedSession, rfqId: string, quoteId: string) {
    requireSide(session, 'desk');
    const rfq = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!rfq) throw new NotFoundException('询价单不存在');
    if (rfq.status === 'ordered') throw new BadRequestException('该询价已下单，不可撤回释放');
    const iq = rfq.issuerQuotes.find((q) => q.id === quoteId);
    if (!iq || iq.status !== 'released') throw new BadRequestException('该报价未处于已释放状态');

    const remainingReleased = rfq.issuerQuotes.filter((q) => q.id !== quoteId && q.status === 'released');

    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.rfqRequest.updateMany({
        where: {id: rfqId, status: rfq.status, releasedQuoteId: rfq.releasedQuoteId},
        data: {
          status: remainingReleased.length ? 'released' : 'inquiring',
          releasedQuoteId: remainingReleased[0]?.id ?? null,
        },
      });
      if (changed.count !== 1) throw new ConflictException('询价状态已变更，不能撤回报价');
      const unreleased = await tx.issuerQuote.updateMany({
        where: {id: iq.id, status: 'released'},
        data: {status: 'quoted', updatedAt: nowLabel()},
      });
      if (unreleased.count !== 1) throw new ConflictException('报价已被其他操作更新');
      await this.audit.record(tx, session, 'RFQ_UNRELEASE', 'rfq', rfqId, `撤回释放 ${iq.issuerName}`);
    });

    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return mapRfq(updated!);
  }

  async simulateIssuerQuotes(session: AuthenticatedSession, rfqId: string) {
    assertDemoFeaturesEnabled('模拟发行商报价');
    requireSide(session, 'desk');
    let rfq = await this.prisma.rfqRequest.findUnique({
      where: {id: rfqId},
      include: {issuerQuotes: true},
    });
    if (!rfq) throw new NotFoundException('询价单不存在');
    if (rfq.status === 'ordered' || rfq.status === 'closed') {
      throw new BadRequestException('当前询价已结束，无法模拟报价');
    }

    // 若尚未拆发，优先按绑定的多条合约（平台合约 + 自有合约）汇总生效发行商并按合约通道拆发
    if (!rfq.issuerQuotes.length) {
      let targetIssuerIds: string[] = [];
      const boundContractIds = Array.isArray(rfq.contractIds)
        ? (rfq.contractIds as string[])
        : rfq.contractId
          ? [rfq.contractId]
          : [];
      if (boundContractIds.length) {
        const contracts = await this.prisma.orgContract.findMany({
          where: {id: {in: boundContractIds}, status: 'active'},
        });
        const idSet = new Set<string>();
        for (const c of contracts) {
          if (Array.isArray(c.issuerOrgIds)) {
            for (const iid of c.issuerOrgIds as string[]) idSet.add(iid);
          }
        }
        targetIssuerIds = Array.from(idSet);
      }
      const allIssuers = await this.prisma.organization.findMany({
        where: {
          roleType: 'issuer',
          status: 'active',
          ...(targetIssuerIds.length ? {id: {in: targetIssuerIds}} : {}),
        },
      });
      await this.dispatchRfq(
        session,
        rfqId,
        allIssuers.map((i) => i.id),
        rfq.discloseEndClient,
      );
      rfq = (await this.prisma.rfqRequest.findUnique({
        where: {id: rfqId},
        include: {issuerQuotes: true},
      }))!;
    }

    const terms = (rfq.terms as Record<string, string>) || {};
    const pendingQuotes = rfq.issuerQuotes.filter((q) => q.status === 'pending');
    if (!pendingQuotes.length) {
      return mapRfq(rfq);
    }

    const validUntil = '18:30';
    await this.prisma.$transaction(async tx => {
      const changedIssuerIds: string[] = [];
      for (const q of pendingQuotes) {
        const simulated = simulateIssuerNakedQuote(rfq!.solveKey, terms, q.issuerOrgId);
        const updated = await tx.issuerQuote.updateMany({
          where: {id: q.id, status: 'pending'},
          data: {
            status: 'quoted',
            nakedValue: simulated,
            validUntil,
            rejectReason: null,
            updatedAt: nowLabel(),
          },
        });
        if (updated.count) changedIssuerIds.push(q.issuerOrgId);
      }
      if (changedIssuerIds.length) {
        await this.audit.record(tx, session, 'RFQ_SIMULATE_QUOTES', 'rfq', rfqId,
          `模拟生成 ${changedIssuerIds.length} 条发行商内部报价`, {changedIssuerIds});
      }
    });
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return mapRfq(updated!);
  }

  async reaskExpiredRfq(session: ActiveSession, rfqId: string) {
    requireSide(session, 'buyer', 'desk');
    const rfq = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}});
    if (!rfq) throw new NotFoundException('询价单不存在');
    if (session.side === 'buyer' && rfq.buyerOrgId !== session.buyerOrgId) {
      throw new ForbiddenException('无权操作其他机构询价');
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.rfqRequest.updateMany({
        where: {id: rfqId, status: {equals: rfq.status, notIn: ['ordered', 'closed']}},
        data: {status: 'inquiring', releasedQuoteId: null},
      });
      if (changed.count !== 1) throw new ConflictException('询价已处理，不能重新询价');
      await tx.issuerQuote.updateMany({
        where: {rfqId, status: {in: ['released', 'quoted']}},
        data: {status: 'pending'},
      });
      await this.audit.record(tx, session, 'RFQ_REASK', 'rfq', rfqId, rfq.code);
    });
    const updated = await this.prisma.rfqRequest.findUnique({where: {id: rfqId}, include: {issuerQuotes: true}});
    return projectRfqForSession(mapRfq(updated!), session);
  }

  async toggleDailyQuotePublish(session: ActiveSession, id: string) {
    requireSide(session, 'desk');
    const row = await this.prisma.dailyQuote.findUnique({where: {id}});
    if (!row) throw new NotFoundException('每日报价不存在');
    const updated = await this.prisma.dailyQuote.update({
      where: {id},
      data: {published: !row.published},
    });
    return mapDaily(updated);
  }

  async updateDailyQuoteUf(session: ActiveSession, id: string, uf: number) {
    requireSide(session, 'desk');
    const row = await this.prisma.dailyQuote.findUnique({where: {id}});
    if (!row) throw new NotFoundException('每日报价不存在');
    const tenorMonths = Number(String(row.tenor || '6').replace(/\D/g, '')) || 6;
    const clientPrice = computeClientPrice(row.solveKey, row.nakedValue, uf, tenorMonths);
    const updated = await this.prisma.dailyQuote.update({
      where: {id},
      data: {uf: round2(uf), clientPrice},
    });
    return mapDaily(updated);
  }
}
