<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>计算代理人存续确认台（{{ saas.currentIssuerOrg?.name }}）</h1>
        <p>仅展示由本行担任计算代理人（Calculation Agent）的存续票据，可查看产品条款与跳过节假日的观察日历，并提交官方观察水平或按最新行情评估。</p>
      </div>
    </div>

    <MetricStrip
      :items="issuerPosMetrics"
      :active-key="posFilter"
      @select="posFilter = $event"
    />

    <PositionListPanel
      role="issuer"
      :positions="displayedPositions"
      :loading="saas.backend.loading"
      :can-observe="auth.can('lifecycle:observe')"
      empty-text="本行当前未担任任何存续票据的计算代理人"
      @open-detail="detailPosId = $event"
      @eval-market="runMarketEval"
      @record-obs="submitOfficial"
    />

    <PositionDetailDrawer
      :position="detailPos"
      :can-evaluate="auth.can('lifecycle:observe')"
      @close="detailPosId = ''"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue';
import {ElMessage} from 'element-plus';
import PositionDetailDrawer from '@/components/PositionDetailDrawer.vue';
import PositionListPanel from '@/components/PositionListPanel.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const saas = useSaasStore();
const posFilter = ref('all');
const detailPosId = ref('');

const issuerPosMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '本行计算代理持仓', value: saas.visiblePositions.length, tone: 'neutral'},
  {
    key: 'active',
    label: '存续观察中',
    value: saas.visiblePositions.filter((p) => p.status === 'active').length,
    tone: 'teal',
    hint: '待观察并确认官方水平',
  },
  {
    key: 'closed',
    label: '已敲出 / 到期',
    value: saas.visiblePositions.filter((p) => p.status !== 'active').length,
    tone: 'indigo',
  },
]);

const displayedPositions = computed(() =>
  saas.visiblePositions.filter((p) => {
    if (posFilter.value === 'active') return p.status === 'active';
    if (posFilter.value === 'closed') return p.status !== 'active';
    return true;
  }),
);

const detailPos = computed(() => saas.visiblePositions.find((p) => p.id === detailPosId.value) ?? null);

async function submitOfficial(payload: {posId: string; level: number; date: string}) {
  try {
    await saas.recordObservation(payload.posId, payload.level, payload.date);
    ElMessage.success('计算代理人官方结果已同步至分销台与买方');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '确认观察失败');
  }
}

async function runMarketEval(posId: string) {
  try {
    const res = await saas.evaluatePositionWithMarket(posId, {forceNextPeriod: true});
    ElMessage.success(`已按股票行情评估并生成 ${res.generatedEventsCount} 条事件`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '行情评估失败');
  }
}
</script>
