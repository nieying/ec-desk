<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>计算代理人存续确认台（{{ saas.currentIssuerOrg?.name }}）</h1>
        <p>仅展示由本行担任计算代理人的存续票据。可以按官方日历提交观察结果；行情试算不会入账。</p>
      </div>
    </div>

    <MetricStrip
      :items="issuerPosMetrics"
      :active-key="posFilter"
      @select="onPosMetricSelect"
    />

    <PositionListPanel
      role="issuer"
      :positions="items"
      :loading="loading"
      :can-observe="auth.can('lifecycle:observe')"
      empty-text="本行当前未担任任何存续票据的计算代理人"
      @open-detail="detailPosId = $event"
      @eval-market="runMarketEval"
      @record-obs="submitOfficial"
    />

    <ServerPaginationBar
      v-model:page="page"
      v-model:page-size="pageSize"
      :total="total"
      unit="笔持仓"
      @change="fetchPage"
      @size-change="resetAndFetch"
    />

    <PositionDetailDrawer
      :position="detailPos"
      :can-evaluate="auth.can('lifecycle:observe')"
      @close="detailPosId = ''"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, ref, watch} from 'vue';
import {ElMessage} from 'element-plus';
import {api, type PositionListStats} from '@/api/client';
import {useServerPagedList} from '@/composables/useServerPagedList';
import PositionDetailDrawer from '@/components/PositionDetailDrawer.vue';
import PositionListPanel from '@/components/PositionListPanel.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import ServerPaginationBar from '@/components/ServerPaginationBar.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const saas = useSaasStore();
const posFilter = ref('all');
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
  queryFn: ({page: p, pageSize: ps}) =>
    api.queryPositions({
      page: p,
      pageSize: ps,
      status: posFilter.value,
    }),
  fallbackItems: () => saas.visiblePositions,
});

watch(() => saas.workspaceRevision.position, () => void fetchPage());

const issuerPosMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '本行计算代理持仓', value: stats.total, tone: 'neutral'},
  {
    key: 'active',
    label: '存续观察中',
    value: stats.active,
    tone: 'teal',
    hint: '待观察并确认官方水平',
  },
  {
    key: 'closed',
    label: '已敲出 / 到期',
    value: stats.closed,
    tone: 'indigo',
  },
]);

const detailPos = computed(
  () =>
    items.value.find((p) => p.id === detailPosId.value) ??
    saas.visiblePositions.find((p) => p.id === detailPosId.value) ??
    null,
);

function onPosMetricSelect(key: string) {
  posFilter.value = key;
  resetAndFetch();
}

async function submitOfficial(payload: {posId: string; level: number; date: string; sourceRef: string; periodHighPct?: number}) {
  try {
    await saas.recordObservation(payload.posId, payload.level, payload.date, payload.sourceRef, payload.periodHighPct);
    ElMessage.success('计算代理人官方结果已同步至分销台与买方');
    await fetchPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '确认观察失败');
  }
}

async function runMarketEval(posId: string) {
  try {
    const res = await saas.evaluatePositionWithMarket(posId, {forceNextPeriod: true});
    if (res.missingDate) ElMessage.warning(`缺少 ${res.missingDate} 的观察行情，未入账`);
    else ElMessage.info(`行情试算：预计 ${res.generatedEventsCount} 条事件，未入账`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '行情评估失败');
  }
}
</script>
