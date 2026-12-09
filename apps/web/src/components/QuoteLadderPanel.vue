<template>
  <div class="ql-root">
    <!-- 顶部比价工具条：通道快筛 + 发行商检索 + 视图切换 -->
    <div class="ql-toolbar">
      <div class="ql-filters">
        <button
          type="button"
          class="ql-pill"
          :class="{on: channelFilter === 'all'}"
          @click="channelFilter = 'all'"
        >
          全部报价 <b class="mono">{{ sortedAllQuotes.length }}</b>
        </button>
        <button
          v-if="ownCount > 0 && platformCount > 0"
          type="button"
          class="ql-pill is-own"
          :class="{on: channelFilter === 'own'}"
          @click="channelFilter = 'own'"
        >
          自有直签 <b class="mono">{{ ownCount }}</b>
        </button>
        <button
          v-if="ownCount > 0 && platformCount > 0"
          type="button"
          class="ql-pill is-plat"
          :class="{on: channelFilter === 'platform'}"
          @click="channelFilter = 'platform'"
        >
          平台分销 <b class="mono">{{ platformCount }}</b>
        </button>
        <input
          v-if="sortedAllQuotes.length > 6"
          v-model.trim="issuerSearch"
          type="search"
          class="ql-search"
          placeholder="筛发行商 / 合约…"
        />
      </div>

      <div class="ql-right">
        <span v-if="bestQuote" class="ql-best-hint">
          最优 <strong class="mono teal">{{ bestQuote.clientPrice }}{{ rfq.solveSuffix }}</strong>
          <small>· {{ saas.issuerLabel(bestQuote.issuerOrgId, bestQuote.issuerName) }}</small>
        </span>

        <div class="ql-mode-switch" role="group" aria-label="报价展示模式">
          <button
            type="button"
            :class="{on: mode === 'ladder'}"
            title="紧凑阶梯榜（推荐多发行商比价）"
            @click="mode = 'ladder'"
          >
            阶梯榜
          </button>
          <button
            type="button"
            :class="{on: mode === 'grid'}"
            title="网格卡片对比"
            @click="mode = 'grid'"
          >
            网格
          </button>
        </div>
      </div>
    </div>

    <!-- 模式 1：专业多行报价阶梯榜（Quote Ladder，轻松驾驭 20~30+ 家发行商） -->
    <div v-if="mode === 'ladder'" class="ql-ladder-wrap" :class="{'is-scrollable': showAll && filteredQuotes.length > 8}">
      <table class="ql-table">
        <thead>
          <tr>
            <th style="width: 44px">#</th>
            <th>发行商与合约通道</th>
            <th style="text-align: right">对客 {{ rfq.solveTitle }}</th>
            <th style="width: 84px; text-align: right">相对最优</th>
            <th style="width: 78px">有效期</th>
            <th style="text-align: right">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(q, idx) in visibleQuotes"
            :key="q.id"
            class="ql-row"
            :class="{
              'is-best': isBest(q),
              'is-ordered': isSelectedOrder(q),
            }"
            :data-testid="`buyer-quote-${q.issuerOrgId}`"
          >
            <td class="mono ql-rank">
              <span class="ql-rank-badge" :class="{top: idx === 0}">{{ idx + 1 }}</span>
            </td>

            <td>
              <div class="ql-issuer-cell">
                <strong
                  class="ql-issuer-name"
                  :title="saas.orgFullName(q.issuerOrgId, q.issuerName)"
                >
                  {{ saas.issuerLabel(q.issuerOrgId, q.issuerName) }}
                </strong>
                <span class="ql-ch-tag" :class="q.contractMode === 'own' ? 'own' : 'platform'">
                  {{ q.contractMode === 'own' ? '自有' : '平台' }}
                </span>
                <span class="ql-ch-name" :title="q.contractName || rfq.contractName || ''">
                  {{ shortContractName(q) }}
                </span>
                <span v-if="!quoteOrderAllowed(q)" class="ql-inquiry-only">仅询价</span>
                <span v-if="isSelectedOrder(q)" class="badge ink ql-tiny-badge">已选成交</span>
              </div>
            </td>

            <td class="mono ql-price-cell">
              <strong :class="{teal: isBest(q)}">{{ q.clientPrice }}{{ rfq.solveSuffix }}</strong>
              <div class="ql-mobile-spread">
                <span v-if="isBest(q)" class="teal">最优</span>
                <span v-else>{{ formatSpread(q) }}</span>
              </div>
            </td>

            <td class="mono ql-spread-cell">
              <span v-if="isBest(q)" class="ql-best-pill">最优</span>
              <span v-else class="ql-spread-val">{{ formatSpread(q) }}</span>
            </td>

            <td class="mono ql-valid-cell">{{ q.validUntil || '18:30' }}</td>

            <td class="ql-ops-cell">
              <div class="ql-ops">
                <button
                  v-if="rfq.status === 'released' && canPlaceOrder"
                  class="teal-btn ql-btn"
                  type="button"
                  data-testid="btn-place-order"
                  :disabled="!canOrderFn(rfq, q.id).allowed"
                  :title="canOrderFn(rfq, q.id).reason || ''"
                  @click="emit('place-order', rfq, q)"
                >
                  {{ quoteOrderAllowed(q) ? '下单' : '仅询价' }}
                </button>
                <button
                  v-if="rfq.status === 'released' && canCreateListing"
                  class="ghost ql-btn"
                  type="button"
                  data-testid="btn-open-listing"
                  @click="emit('open-listing', rfq, q)"
                >
                  Tap-on
                </button>
                <button
                  v-if="canShareQuote && q.status === 'released' && q.clientPrice != null"
                  class="ghost ql-btn share-btn"
                  type="button"
                  data-testid="btn-ladder-share-quote"
                  title="生成该报价对客分享图"
                  @click="emit('share-quote', rfq, q.id)"
                >
                  <ActionIcon name="share" :size="11" />
                  <span>分享</span>
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="!visibleQuotes.length" class="ql-empty">当前筛选条件下暂无匹配报价</div>
    </div>

    <!-- 模式 2：紧凑网格卡片（默认用于 ≤4 家报价或手动切换） -->
    <div v-else class="ql-grid">
      <div
        v-for="(q, idx) in visibleQuotes"
        :key="q.id"
        class="ql-card"
        :class="{best: isBest(q)}"
        :data-testid="`buyer-quote-${q.issuerOrgId}`"
      >
        <div class="ql-card-top">
          <div class="ql-card-issuer">
            <span class="ql-rank-badge" :class="{top: idx === 0}">#{{ idx + 1 }}</span>
            <strong :title="saas.orgFullName(q.issuerOrgId, q.issuerName)">
              {{ saas.issuerLabel(q.issuerOrgId, q.issuerName) }}
            </strong>
          </div>
          <span v-if="isBest(q)" class="badge teal">最优</span>
          <span v-else-if="isSelectedOrder(q)" class="badge ink">已选成交</span>
          <span v-else class="mono ql-spread-val">{{ formatSpread(q) }}</span>
        </div>

        <div class="ql-card-ch">
          <span class="ql-ch-tag" :class="q.contractMode === 'own' ? 'own' : 'platform'">
            {{ q.contractMode === 'own' ? '自有' : '平台' }}
          </span>
          <span class="ql-ch-name">{{ shortContractName(q) }}</span>
        </div>

        <div class="ql-card-price">
          <strong class="mono" :class="{teal: isBest(q)}">{{ q.clientPrice }}{{ rfq.solveSuffix }}</strong>
          <span class="mono ql-valid-cell">至 {{ q.validUntil || '18:30' }}</span>
        </div>

        <div class="ql-ops" style="justify-content: flex-start; margin-top: 8px">
          <button
            v-if="rfq.status === 'released' && canPlaceOrder"
            class="teal-btn ql-btn"
            type="button"
            data-testid="btn-place-order"
            :disabled="!canOrderFn(rfq, q.id).allowed"
            :title="canOrderFn(rfq, q.id).reason || ''"
            @click="emit('place-order', rfq, q)"
          >
            {{ quoteOrderAllowed(q) ? '选此下单' : '仅询价' }}
          </button>
          <button
            v-if="rfq.status === 'released' && canCreateListing"
            class="ghost ql-btn"
            type="button"
            data-testid="btn-open-listing"
            @click="emit('open-listing', rfq, q)"
          >
            Tap-on
          </button>
          <button
            v-if="canShareQuote && q.status === 'released' && q.clientPrice != null"
            class="ghost ql-btn share-btn"
            type="button"
            data-testid="btn-ladder-share-quote"
            @click="emit('share-quote', rfq, q.id)"
          >
            <ActionIcon name="share" :size="11" />
            <span>分享图</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 超过默认折叠数时，底部优雅展开/收起按钮（避免 20+ 家报价把整页撑爆） -->
    <div v-if="hiddenCount > 0 || (showAll && filteredQuotes.length > collapseLimit)" class="ql-expand-bar">
      <button type="button" class="ql-expand-btn" @click="showAll = !showAll">
        <template v-if="!showAll">
          展开其余 <strong>{{ hiddenCount }}</strong> 家报价（按最优价排序，共 {{ filteredQuotes.length }} 家）▾
        </template>
        <template v-else>
          收起，仅看前 {{ collapseLimit }} 名最优报价 ▴
        </template>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue';
import {
  getBestReleasedQuoteId,
  isHigherBetterSolveKey,
  type IssuerQuote,
  type RfqRequest,
} from '@ec-desk/shared';
import ActionIcon from '@/components/ActionIcon.vue';
import {useSaasStore} from '@/stores/saas';

const props = withDefaults(
  defineProps<{
    rfq: RfqRequest;
    canPlaceOrder: boolean;
    canCreateListing: boolean;
    /** 机构未开通询价分享时隐藏阶梯/卡片内分享按钮 */
    canShareQuote?: boolean;
    quoteOrderAllowed: (q: IssuerQuote) => boolean;
    canOrderFn: (rfq: RfqRequest, quoteId?: string) => {allowed: boolean; reason?: string};
  }>(),
  {canShareQuote: true},
);

const emit = defineEmits<{
  'place-order': [rfq: RfqRequest, q: IssuerQuote];
  'open-listing': [rfq: RfqRequest, q: IssuerQuote];
  'share-quote': [rfq: RfqRequest, quoteId: string];
}>();

const saas = useSaasStore();

const channelFilter = ref<'all' | 'own' | 'platform'>('all');
const issuerSearch = ref('');
// 超过 4 家报价自动启用高密度阶梯榜，≤4 家默认紧凑网格
const mode = ref<'ladder' | 'grid'>(props.rfq.issuerQuotes.length > 4 ? 'ladder' : 'grid');
const showAll = ref(false);

const collapseLimit = computed(() => (mode.value === 'ladder' ? 5 : 4));

const higherBetter = computed(() => isHigherBetterSolveKey(props.rfq.solveKey));
const bestId = computed(() => getBestReleasedQuoteId(props.rfq));

// 自动按对客最优价排序（有效价排前面，冠军永远排第 1）
const sortedAllQuotes = computed(() => {
  return [...props.rfq.issuerQuotes].sort((a, b) => {
    const pa = a.clientPrice;
    const pb = b.clientPrice;
    if (pa == null && pb == null) return 0;
    if (pa == null) return 1;
    if (pb == null) return -1;
    return higherBetter.value ? pb - pa : pa - pb;
  });
});

const ownCount = computed(() => sortedAllQuotes.value.filter((q) => q.contractMode === 'own').length);
const platformCount = computed(() => sortedAllQuotes.value.filter((q) => q.contractMode !== 'own').length);

const bestQuote = computed(() => {
  if (bestId.value) {
    return sortedAllQuotes.value.find((q) => q.id === bestId.value) || sortedAllQuotes.value[0] || null;
  }
  return sortedAllQuotes.value.find((q) => q.clientPrice != null) || null;
});

const filteredQuotes = computed(() => {
  const kw = issuerSearch.value.toLowerCase();
  return sortedAllQuotes.value.filter((q) => {
    if (channelFilter.value === 'own' && q.contractMode !== 'own') return false;
    if (channelFilter.value === 'platform' && q.contractMode === 'own') return false;
    if (kw) {
      const label = saas.issuerLabel(q.issuerOrgId, q.issuerName).toLowerCase();
      const full = saas.orgFullName(q.issuerOrgId, q.issuerName).toLowerCase();
      const ch = (q.contractName || '').toLowerCase();
      if (!label.includes(kw) && !full.includes(kw) && !ch.includes(kw)) return false;
    }
    return true;
  });
});

const visibleQuotes = computed(() => {
  if (showAll.value || filteredQuotes.value.length <= collapseLimit.value) {
    return filteredQuotes.value;
  }
  return filteredQuotes.value.slice(0, collapseLimit.value);
});

const hiddenCount = computed(() =>
  showAll.value ? 0 : Math.max(0, filteredQuotes.value.length - collapseLimit.value),
);

function isBest(q: IssuerQuote) {
  return sortedAllQuotes.value.length > 1 && bestQuote.value?.id === q.id;
}

function isSelectedOrder(q: IssuerQuote) {
  return props.rfq.status === 'ordered' && props.rfq.releasedQuoteId === q.id;
}

function shortContractName(q: IssuerQuote) {
  const raw = q.contractName || props.rfq.contractName || '默认通道';
  // 去掉开头重复的发行商缩写，如 "BNP · 自有直签（仅询价）" -> "自有直签（仅询价）"
  const issuerShort = saas.issuerLabel(q.issuerOrgId, q.issuerName);
  const cleaned = raw.replace(new RegExp(`^${issuerShort}\\s*[·\\-–]\\s*`, 'i'), '').trim();
  return cleaned || raw;
}

function formatSpread(q: IssuerQuote) {
  const best = bestQuote.value?.clientPrice;
  const cur = q.clientPrice;
  if (best == null || cur == null) return '-';
  const diff = Number((cur - best).toFixed(2));
  if (diff === 0) return '持平';
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff}${props.rfq.solveSuffix || ''}`;
}
</script>

<style scoped>
.ql-root {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ql-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ql-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ql-pill {
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--muted);
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 11.5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: all 0.14s ease;
}

.ql-pill:hover {
  border-color: var(--muted);
  color: var(--ink);
}

.ql-pill.on {
  background: var(--teal-soft);
  border-color: var(--teal);
  color: var(--teal);
  font-weight: 600;
}

.ql-pill.is-own.on {
  background: var(--indigo-soft);
  border-color: var(--indigo);
  color: var(--indigo);
}

.ql-search {
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--ink);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 11.5px;
  width: 138px;
  outline: none;
}

.ql-search:focus {
  border-color: var(--teal);
}

.ql-right {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.ql-best-hint {
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}

.ql-best-hint small {
  color: var(--muted);
  margin-left: 2px;
}

.ql-mode-switch {
  display: inline-flex;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 2px;
}

.ql-mode-switch button {
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 5px;
  cursor: pointer;
}

.ql-mode-switch button.on {
  background: var(--card);
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}

/* ==================== 紧凑报价阶梯榜（支持 20+ 家发行商） ==================== */
.ql-ladder-wrap {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow-x: auto;
  background: var(--card);
}

.ql-ladder-wrap.is-scrollable {
  max-height: 410px;
  overflow-y: auto;
}

.ql-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.ql-table th {
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 7px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
  text-align: left;
  white-space: nowrap;
}

.ql-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line-soft);
  vertical-align: middle;
}

.ql-row:last-child td {
  border-bottom: 0;
}

.ql-row:hover {
  background: var(--surface-2);
}

.ql-row.is-best {
  background: var(--teal-soft);
}

.ql-rank-badge {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  background: var(--surface-2);
  color: var(--muted);
}

.ql-rank-badge.top {
  background: var(--teal);
  color: #ffffff;
}

html.dark .ql-rank-badge.top {
  color: #06211d;
}

.ql-issuer-cell {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ql-issuer-name {
  font-size: 13px;
  color: var(--ink);
  min-width: 42px;
}

.ql-ch-tag {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  white-space: nowrap;
}

.ql-ch-tag.own {
  background: var(--indigo-soft);
  color: var(--indigo);
}

.ql-ch-tag.platform {
  background: var(--teal-soft);
  color: var(--teal);
}

.ql-ch-name {
  font-size: 11.5px;
  color: var(--muted);
  max-width: 180px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ql-inquiry-only {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  border: 1px solid var(--line);
  color: var(--muted);
}

.ql-tiny-badge {
  font-size: 10.5px;
  padding: 1px 6px;
}

.ql-price-cell {
  text-align: right;
  white-space: nowrap;
}

.ql-price-cell strong {
  font-size: 15px;
  color: var(--ink);
}

.ql-mobile-spread {
  display: none;
  font-size: 10.5px;
  color: var(--muted);
  margin-top: 1px;
}

.ql-spread-cell {
  text-align: right;
  white-space: nowrap;
}

.ql-best-pill {
  display: inline-block;
  font-size: 10.5px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--teal);
  color: #ffffff;
}

html.dark .ql-best-pill {
  color: #06211d;
}

.ql-spread-val {
  font-size: 11.5px;
  color: var(--muted);
}

.ql-valid-cell {
  font-size: 11.5px;
  color: var(--muted);
  white-space: nowrap;
}

.ql-ops-cell {
  text-align: right;
  white-space: nowrap;
}

.ql-ops {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  flex-wrap: wrap;
}

.ql-btn {
  padding: 3px 8px;
  font-size: 11.5px;
  border-radius: 999px;
}

/* ==================== 紧凑网格卡片模式（≤4 家） ==================== */
.ql-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(215px, 1fr));
  gap: 8px;
}

.ql-card {
  padding: 10px 12px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: var(--card);
  transition: border-color 0.14s ease;
}

.ql-card.best {
  border-color: var(--teal);
  background: var(--teal-soft);
}

.ql-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ql-card-issuer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ql-card-issuer strong {
  font-size: 13.5px;
  color: var(--ink);
}

.ql-card-ch {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
}

.ql-card-price {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  margin-top: 6px;
}

.ql-card-price strong {
  font-size: 19px;
  color: var(--ink);
}

.ql-expand-bar {
  display: flex;
  justify-content: center;
}

.ql-expand-btn {
  width: 100%;
  border: 1px dashed var(--line);
  background: var(--surface-2);
  color: var(--muted);
  border-radius: 8px;
  padding: 6px 12px;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
}

.ql-expand-btn:hover {
  border-color: var(--teal);
  color: var(--teal);
  background: var(--teal-soft);
}

.ql-empty {
  padding: 16px;
  text-align: center;
  font-size: 12px;
  color: var(--muted);
}

@media (max-width: 640px) {
  .ql-best-hint {
    display: none;
  }
  .ql-ch-name {
    max-width: 96px;
  }
  .ql-table th,
  .ql-table td {
    padding: 7px 6px;
  }
  .ql-table th:nth-child(4),
  .ql-table td:nth-child(4),
  .ql-table th:nth-child(5),
  .ql-table td:nth-child(5) {
    display: none;
  }
  .ql-mobile-spread {
    display: block;
  }
  .ql-price-cell strong {
    font-size: 13.5px;
  }
  .ql-btn {
    padding: 3px 7px;
    font-size: 11px;
  }
}
</style>
