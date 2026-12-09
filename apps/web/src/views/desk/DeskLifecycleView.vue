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
          <span>{{ batchRunning ? '批量试算中…' : '批量行情试算' }}</span>
        </button>
      </div>
    </div>

    <MetricStrip
      :items="deskPosMetrics"
      :active-key="posFilter"
      @select="onPosMetricSelect"
    />

    <PositionListPanel
      role="desk"
      :positions="pagedPositions"
      :loading="loadingPositions"
      :can-observe="auth.can('lifecycle:observe')"
      :eval-loading="evalLoading"
      @open-detail="detailPosId = $event"
      @eval-market="runMarketEval"
      @record-obs="runObs"
    />

    <div class="rfq-pagination">
      <span class="hint">共 {{ serverTotal }} 笔持仓，当前第 {{ page }} 页</span>
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        :total="serverTotal"
        background
        small
        layout="sizes, prev, pager, next"
        @current-change="fetchPositionPage"
        @size-change="resetPageAndFetch"
      />
    </div>

    <PositionDetailDrawer
      :position="detailPos"
      :can-evaluate="auth.can('lifecycle:observe')"
      @close="detailPosId = ''"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, onMounted, reactive, ref, watch} from 'vue';
import {ElMessage} from 'element-plus';
import {api, type PositionListStats} from '@/api/client';
import ActionIcon from '@/components/ActionIcon.vue';
import PositionDetailDrawer from '@/components/PositionDetailDrawer.vue';
import PositionListPanel from '@/components/PositionListPanel.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';
import type {LifecyclePosition} from '@ec-desk/shared';

const auth = useAuthStore();
const saas = useSaasStore();

const evalLoading = reactive<Record<string, boolean>>({});
const batchRunning = ref(false);
const detailPosId = ref('');
const posFilter = ref('all');

const loadingPositions = ref(false);
const page = ref(1);
const pageSize = ref(20);
const serverTotal = ref(0);
const pagedPositions = ref<LifecyclePosition[]>([]);
const serverStats = reactive<PositionListStats>({
  total: 0,
  active: 0,
  closed: 0,
  knockedOut: 0,
  ki: 0,
  notional: 0,
});

const detailPos = computed(
  () =>
    pagedPositions.value.find((p) => p.id === detailPosId.value) ??
    saas.positions.find((p) => p.id === detailPosId.value) ??
    null,
);

const deskPosMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全平台持仓', value: serverStats.total, tone: 'neutral'},
  {
    key: 'active',
    label: '存续中',
    value: serverStats.active,
    tone: 'teal',
    hint: '点击筛选存续观察中的持仓',
  },
  {
    key: 'knocked_out',
    label: '已提前敲出',
    value: serverStats.knockedOut,
    tone: 'indigo',
    hint: '自动结清本金与当期票息',
  },
  {
    key: 'ki',
    label: '已触发敲入',
    value: serverStats.ki,
    tone: 'danger',
    hint: '点击筛选已触发敲入、需关注到期接股风险的持仓',
  },
]);

let positionRequestVersion = 0;
watch(() => saas.workspaceRevision.position, () => void fetchPositionPage());

async function fetchPositionPage() {
  const request = ++positionRequestVersion;
  loadingPositions.value = true;
  try {
    const res = await api.queryPositions({
      page: page.value,
      pageSize: pageSize.value,
      status: posFilter.value,
    });
    if (request !== positionRequestVersion) return;
    pagedPositions.value = res.items;
    serverTotal.value = res.total;
    Object.assign(serverStats, res.stats);
  } catch {
    if (request !== positionRequestVersion) return;
    pagedPositions.value = saas.positions;
    serverTotal.value = saas.positions.length;
  } finally {
    if (request === positionRequestVersion) loadingPositions.value = false;
  }
}

function resetPageAndFetch() {
  page.value = 1;
  void fetchPositionPage();
}

function onPosMetricSelect(key: string) {
  posFilter.value = key;
  resetPageAndFetch();
}

async function runObs(payload: {posId: string; level: number; date: string; sourceRef: string; periodHighPct?: number}) {
  try {
    await saas.recordObservation(payload.posId, payload.level, payload.date, payload.sourceRef, payload.periodHighPct);
    ElMessage.success('正式观察已入账');
    await fetchPositionPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '推演失败');
  }
}

async function runMarketEval(id: string) {
  evalLoading[id] = true;
  try {
    const res = await saas.evaluatePositionWithMarket(id, {forceNextPeriod: true});
    if (res.missingDate) ElMessage.warning(`缺少 ${res.missingDate} 的观察行情，未入账`);
    else ElMessage.info(`行情试算：预计 ${res.generatedEventsCount} 条事件，未入账`);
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
    ElMessage.info(`批量试算：扫描 ${res.scannedActiveCount} 笔，预计 ${res.generatedEventsCount} 条事件，${res.missingDataCount} 笔缺行情；未入账`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '批量跑批失败');
  } finally {
    batchRunning.value = false;
  }
}

onMounted(() => {
  void fetchPositionPage();
});
</script>
