<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台收入与 IB 返佣台账</h1>
        <p>已成交买入订单按笔核算 UF 和外部介绍人（IB）返佣；分销净收入为 UF 减去 IB 返佣。</p>
      </div>
    </div>

    <form class="card-panel revenue-filters" aria-label="收入筛选" @submit.prevent="applyFilters">
      <label class="field">
        <span>关键字</span>
        <input v-model="draft.keyword" type="search" maxlength="120" placeholder="订单号 / 买方 / 客户 / 产品" />
      </label>
      <label class="field">
        <span>币种</span>
        <select v-model="draft.currency">
          <option value="">全部币种</option>
          <option v-for="currency in currencies" :key="currency" :value="currency">{{ currency }}</option>
        </select>
      </label>
      <label class="field">
        <span>成交状态</span>
        <select v-model="draft.status">
          <option value="">全部成交状态</option>
          <option value="confirmed">已成交</option>
          <option value="ts_confirmed">已确认 Final TS</option>
          <option value="settled">已起息</option>
        </select>
      </label>
      <label class="field">
        <span>成交起始日</span>
        <input v-model="draft.dateFrom" type="date" :max="draft.dateTo || undefined" />
      </label>
      <label class="field">
        <span>成交结束日</span>
        <input v-model="draft.dateTo" type="date" :min="draft.dateFrom || undefined" />
      </label>
      <div class="actions">
        <button class="solid" type="submit">筛选</button>
        <button class="ghost" type="button" @click="resetFilters">重置</button>
      </div>
    </form>

    <section class="revenue-summary" aria-labelledby="revenue-summary-title">
      <div class="revenue-heading">
        <h2 id="revenue-summary-title">按币种汇总</h2>
        <p class="hint">覆盖当前筛选的全部订单，不随翻页改变；币种之间不换算、不混加。</p>
      </div>
      <div v-if="result?.totalsByCurrency.length" class="revenue-cards">
        <article v-for="summary in result.totalsByCurrency" :key="summary.currency" class="card-panel">
          <div class="revenue-card-heading">
            <h3>{{ summary.currency }}</h3>
            <span class="badge">{{ summary.count }} 笔</span>
          </div>
          <dl>
            <div><dt>名义金额</dt><dd class="mono">{{ formatDecimal(summary.notional) }}</dd></div>
            <div><dt>UF 收入</dt><dd class="mono">{{ formatDecimal(summary.ufAmount) }}</dd></div>
            <div><dt>应付 IB 返佣</dt><dd class="mono">{{ formatDecimal(summary.ibRebateAmount) }}</dd></div>
            <div class="revenue-net"><dt>分销净收入</dt><dd class="mono teal">{{ formatDecimal(summary.netDeskRevenue) }}</dd></div>
          </dl>
        </article>
      </div>
    </section>

    <section aria-labelledby="revenue-details-title" :aria-busy="loading">
      <div class="revenue-heading">
        <h2 id="revenue-details-title">订单明细</h2>
        <p class="hint">成交日取交易日；旧订单没有交易日时取订单记录日期。平仓单和已拆分母单不入账。</p>
      </div>
      <div v-if="error" class="card-panel revenue-error" role="alert">
        <p>{{ error }}</p>
        <button class="ghost btn-sm" type="button" @click="refreshKey++">重新加载</button>
      </div>
      <TableSkeleton v-else-if="loading" mode="table" :rows="5" :cols="7" />
      <div v-else class="table-wrap" role="region" aria-label="收入订单明细" tabindex="0">
        <table class="data-table revenue-table">
          <thead>
            <tr>
              <th scope="col">订单 / 成交日</th>
              <th scope="col">买方 / 终端客户</th>
              <th scope="col">产品</th>
              <th scope="col">名义金额</th>
              <th scope="col">UF 收入</th>
              <th scope="col">IB 返佣</th>
              <th scope="col">分销净收入</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in result?.items" :key="row.id">
              <td class="mono"><strong>{{ row.code }}</strong><div class="hint">{{ row.tradeDate }}</div></td>
              <td><strong>{{ row.buyerOrgName }}</strong><div class="hint">{{ row.endClientName }}</div></td>
              <td>{{ row.productName }}</td>
              <td class="mono">{{ formatDecimal(row.notional) }} {{ row.currency }}</td>
              <td class="mono">{{ formatDecimal(row.ufAmount) }}<div class="hint">{{ row.uf }}%</div></td>
              <td class="mono">{{ formatDecimal(row.ibRebateAmount) }}<div class="hint">{{ row.ibRebateBps }} bp</div></td>
              <td class="mono teal"><strong>{{ formatDecimal(row.netDeskRevenue) }}</strong></td>
            </tr>
            <tr v-if="!result?.items.length">
              <td colspan="7" class="empty">暂无符合条件的已成交订单收入记录</td>
            </tr>
          </tbody>
        </table>
      </div>
      <ServerPaginationBar
        v-if="result?.total"
        v-model:page="page"
        v-model:page-size="pageSize"
        :total="result.total"
        unit="笔订单"
        @size-change="page = 1"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref, shallowRef, watch} from 'vue';
import {ORDER_CURRENCIES, type DeskRevenuePage, type DeskRevenueStatus} from '@ec-desk/shared';
import {api} from '@/api/client';
import ServerPaginationBar from '@/components/ServerPaginationBar.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const saas = useSaasStore();
const emptyFilters = {keyword: '', currency: '', status: '' as DeskRevenueStatus | '', dateFrom: '', dateTo: ''};
const draft = reactive({...emptyFilters});
const filters = ref({...emptyFilters});
const page = ref(1);
const pageSize = ref(20);
const result = shallowRef<DeskRevenuePage | null>(null);
const knownCurrencies = ref<string[]>([]);
const currencies = computed(() => [...new Set([...ORDER_CURRENCIES, ...knownCurrencies.value])].sort());
const loading = ref(true);
const error = ref('');
const refreshKey = ref(0);

function applyFilters() {
  result.value = null;
  page.value = 1;
  filters.value = {...draft, keyword: draft.keyword.trim()};
}

function resetFilters() {
  Object.assign(draft, emptyFilters);
  applyFilters();
}

watch(() => auth.user, () => {
  result.value = null;
  knownCurrencies.value = [];
  resetFilters();
});

watch(
  [page, pageSize, filters, refreshKey, () => saas.workspaceRevision.order],
  async ([requestedPage, take, applied], _previous, onCleanup) => {
    const request = new AbortController();
    onCleanup(() => request.abort());
    if (auth.user?.side !== 'desk' || !auth.user.canViewInternalPrice || !auth.can('finance:read')) {
      result.value = null;
      error.value = '当前账号无权查看收入返佣。';
      loading.value = false;
      return;
    }

    loading.value = true;
    error.value = '';
    try {
      const data = await api.queryDeskRevenue({
        ...applied, status: applied.status || undefined, page: requestedPage, pageSize: take,
      }, request.signal);
      if (request.signal.aborted) return;
      if (data.totalPages < requestedPage) {
        page.value = data.totalPages;
        return;
      }
      knownCurrencies.value = [...new Set([...knownCurrencies.value, ...data.totalsByCurrency.map((row) => row.currency)])];
      result.value = data;
    } catch (reason) {
      if (request.signal.aborted) return;
      result.value = null;
      error.value = reason instanceof Error ? reason.message : '收入台账加载失败';
    } finally {
      if (!request.signal.aborted) loading.value = false;
    }
  },
  {immediate: true},
);

function formatDecimal(value: string) {
  const [whole, fraction] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? `.${fraction}` : '');
}
</script>

<style scoped>
.revenue-filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
  align-items: end;
  gap: 12px;
}
.revenue-filters .field { min-width: 0; margin: 0; }
.revenue-filters :is(input, select) {
  min-width: 0;
  min-height: 36px;
  width: 100%;
  padding: 6px 9px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-1);
  color: var(--ink);
  font: inherit;
}
.revenue-filters :is(input, select):focus-visible {
  outline: 2px solid var(--teal);
  outline-offset: 1px;
}
.revenue-filters .actions { flex-wrap: wrap; }
.revenue-heading { margin: 16px 0 10px; }
.revenue-heading h2 { margin: 0 0 4px; font-size: 16px; }
.revenue-heading p { margin: 0; }
.revenue-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(245px, 100%), 1fr));
  gap: 12px;
}
.revenue-card-heading, dd, dt { margin: 0; }
.revenue-card-heading, dl > div {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}
.revenue-card-heading h3 { margin: 0; font-size: 17px; }
dl { display: grid; gap: 7px; margin: 10px 0 0; }
dt { color: var(--muted); font-size: 12px; }
dd { overflow-wrap: anywhere; }
.revenue-net { border-top: 1px solid var(--line-soft); padding-top: 7px; font-weight: 700; }
.revenue-table { min-width: 815px; }
.revenue-error { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.revenue-error p { margin: 0; }
</style>
