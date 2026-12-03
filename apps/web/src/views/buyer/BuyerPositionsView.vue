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
      @select="posStatusFilter = $event"
    />

    <PositionListPanel
      role="buyer"
      :positions="displayedPositions"
      :loading="saas.backend.loading"
      @open-detail="detailPosId = $event"
    />

    <PositionDetailDrawer :position="detailPos" :can-evaluate="false" @close="detailPosId = ''" />
  </div>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue';
import PositionDetailDrawer from '@/components/PositionDetailDrawer.vue';
import PositionListPanel from '@/components/PositionListPanel.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();
const filterClientId = ref('');
const posStatusFilter = ref('all');
const detailPosId = ref('');

const filteredPositions = computed(() =>
  saas.visiblePositions.filter((p) => !filterClientId.value || p.endClientId === filterClientId.value),
);

const displayedPositions = computed(() =>
  filteredPositions.value.filter((p) => {
    if (posStatusFilter.value === 'active') return p.status === 'active';
    if (posStatusFilter.value === 'closed') return p.status !== 'active';
    return true;
  }),
);

const totalNotional = computed(() =>
  filteredPositions.value.reduce((sum, p) => sum + p.notional, 0),
);

const buyerPosMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全部持仓', value: filteredPositions.value.length, tone: 'neutral'},
  {
    key: 'active',
    label: '存续中',
    value: filteredPositions.value.filter((p) => p.status === 'active').length,
    tone: 'teal',
    hint: '点击筛选存续观察中的持仓',
  },
  {
    key: 'closed',
    label: '已敲出 / 到期',
    value: filteredPositions.value.filter((p) => p.status !== 'active').length,
    tone: 'indigo',
    hint: '点击筛选已提前敲出或到期结算的持仓',
  },
  {
    key: 'notional',
    label: '存续名义规模',
    value: totalNotional.value.toLocaleString(),
    tone: 'amber',
    hint: '折算存续名义本金合计',
    clickable: false,
  },
]);

const detailPos = computed(() => saas.visiblePositions.find((p) => p.id === detailPosId.value) ?? null);
</script>
