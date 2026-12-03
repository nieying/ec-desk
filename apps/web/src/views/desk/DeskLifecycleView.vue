<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台存续观察与事件引擎</h1>
        <p>后台按期次观察日历自动跳过法定节假日与周末，结合股票实时/历史行情自动判定敲入、敲出、派息、Memory 补息、AQ/DQ 累股与到期交割。</p>
      </div>
      <div class="actions">
        <button
          v-if="auth.can('lifecycle:observe')"
          class="solid"
          type="button"
          :disabled="batchRunning"
          data-testid="btn-run-lifecycle-batch"
          @click="runBatch"
        >
          <ActionIcon name="refresh" :size="13" />
          <span>{{ batchRunning ? '全量行情跑批中…' : '一键行情巡检跑批' }}</span>
        </button>
      </div>
    </div>

    <MetricStrip
      :items="deskPosMetrics"
      :active-key="posFilter"
      @select="posFilter = $event"
    />

    <PositionListPanel
      role="desk"
      :positions="displayedPositions"
      :loading="saas.backend.loading"
      :can-observe="auth.can('lifecycle:observe')"
      :eval-loading="evalLoading"
      @open-detail="detailPosId = $event"
      @eval-market="runMarketEval"
      @record-obs="runObs"
    />

    <PositionDetailDrawer
      :position="detailPos"
      :can-evaluate="auth.can('lifecycle:observe')"
      @close="detailPosId = ''"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import ActionIcon from '@/components/ActionIcon.vue';
import PositionDetailDrawer from '@/components/PositionDetailDrawer.vue';
import PositionListPanel from '@/components/PositionListPanel.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const saas = useSaasStore();

const evalLoading = reactive<Record<string, boolean>>({});
const batchRunning = ref(false);
const detailPosId = ref('');
const posFilter = ref('all');

const detailPos = computed(() => saas.positions.find((p) => p.id === detailPosId.value) ?? null);

const deskPosMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全平台持仓', value: saas.positions.length, tone: 'neutral'},
  {
    key: 'active',
    label: '存续中',
    value: saas.positions.filter((p) => p.status === 'active').length,
    tone: 'teal',
    hint: '点击筛选存续观察中的持仓',
  },
  {
    key: 'knocked_out',
    label: '已提前敲出',
    value: saas.positions.filter((p) => p.status === 'knocked_out').length,
    tone: 'indigo',
    hint: '自动结清本金与当期票息',
  },
  {
    key: 'ki',
    label: '已触发敲入',
    value: saas.positions.filter((p) => p.kiTriggered).length,
    tone: 'danger',
    hint: '点击筛选已触发敲入、需关注到期接股风险的持仓',
  },
]);

const displayedPositions = computed(() =>
  saas.positions.filter((p) => {
    if (posFilter.value === 'active') return p.status === 'active';
    if (posFilter.value === 'knocked_out') return p.status === 'knocked_out';
    if (posFilter.value === 'ki') return Boolean(p.kiTriggered);
    return true;
  }),
);

async function runObs(payload: {posId: string; level: number; date: string}) {
  try {
    await saas.recordObservation(payload.posId, payload.level, payload.date);
    ElMessage.success('已记录观察日事件并自动推算下一交易日');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '推演失败');
  }
}

async function runMarketEval(id: string) {
  evalLoading[id] = true;
  try {
    const res = await saas.evaluatePositionWithMarket(id, {forceNextPeriod: true});
    ElMessage.success(`已按股票行情自动评估并生成 ${res.generatedEventsCount} 条存续事件`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '行情评估失败');
  } finally {
    evalLoading[id] = false;
  }
}

async function runBatch() {
  batchRunning.value = true;
  try {
    const res = await saas.runLifecycleBatch();
    if (res.generatedEventsCount > 0) {
      ElMessage.success(
        `全量巡检完成：扫描 ${res.scannedActiveCount} 笔存续持仓，为 ${res.evaluatedPositions} 笔到期持仓生成 ${res.generatedEventsCount} 条事件`,
      );
    } else {
      ElMessage.info(`全量巡检完成（基准日 ${res.asOfDate}）：共扫描 ${res.scannedActiveCount} 笔存续持仓，当前暂无新增到期观察日`);
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '批量跑批失败');
  } finally {
    batchRunning.value = false;
  }
}
</script>
