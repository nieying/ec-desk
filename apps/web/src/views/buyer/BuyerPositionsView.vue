<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>客户持仓与存续跟踪</h1>
        <p>按终端客户查看已起息票据与 OTC 头寸，可查看完整产品条款、标的实时行情、跳过节假日的观察日历与存续事件账本。</p>
      </div>
      <div class="actions">
        <el-select v-model="filterClientId" clearable placeholder="按终端客户筛选" style="width: 220px">
          <el-option v-for="c in saas.visibleEndClients" :key="c.id" :label="c.name" :value="c.id" />
        </el-select>
      </div>
    </div>

    <MetricStrip
      :items="buyerPosMetrics"
      :active-key="posStatusFilter"
      @select="onPosMetricSelect"
    />

    <PositionListPanel
      role="buyer"
      :positions="items"
      :loading="loading"
      @open-detail="detailPosId = $event"
    />

    <ServerPaginationBar
      v-model:page="page"
      v-model:page-size="pageSize"
      :total="total"
      unit="笔持仓"
      @change="fetchPage"
      @size-change="resetAndFetch"
    />

    <PositionDetailDrawer :position="detailPos" :can-evaluate="false" @close="detailPosId = ''" />
  </div>
</template>

<script setup lang="ts">
import {computed, ref, watch} from 'vue';
import {api, type PositionListStats} from '@/api/client';
import {useServerPagedList} from '@/composables/useServerPagedList';
import PositionDetailDrawer from '@/components/PositionDetailDrawer.vue';
import PositionListPanel from '@/components/PositionListPanel.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import ServerPaginationBar from '@/components/ServerPaginationBar.vue';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();
const filterClientId = ref('');
const posStatusFilter = ref('all');
const detailPosId = ref('');

const {loading, page, pageSize, total, items, stats, fetchPage, resetAndFetch} = useServerPagedList({
  initialStats: {
    total: 0,
    active: 0,
    closed: 0,
    knockedOut: 0,
    ki: 0,
    notional: 0,
  } satisfies PositionListStats,
  watchSources: [filterClientId],
  queryFn: ({page: p, pageSize: ps}) =>
    api.queryPositions({
      page: p,
      pageSize: ps,
      status: posStatusFilter.value,
      endClientId: filterClientId.value || undefined,
    }),
  fallbackItems: () => saas.visiblePositions,
});

watch(() => saas.workspaceRevision.position, () => void fetchPage());

const buyerPosMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全部持仓', value: stats.total, tone: 'neutral'},
  {
    key: 'active',
    label: '存续中',
    value: stats.active,
    tone: 'teal',
    hint: '点击筛选存续观察中的持仓',
  },
  {
    key: 'closed',
    label: '已敲出 / 到期',
    value: stats.closed,
    tone: 'indigo',
    hint: '点击筛选已提前敲出或到期结算的持仓',
  },
  {
    key: 'notional',
    label: '存续名义规模',
    value: stats.notional.toLocaleString(),
    tone: 'amber',
    hint: '折算存续名义本金合计',
    clickable: false,
  },
]);

const detailPos = computed(
  () =>
    items.value.find((p) => p.id === detailPosId.value) ??
    saas.visiblePositions.find((p) => p.id === detailPosId.value) ??
    null,
);

function onPosMetricSelect(key: string) {
  if (key === 'notional') return;
  posStatusFilter.value = key;
  resetAndFetch();
}
</script>
