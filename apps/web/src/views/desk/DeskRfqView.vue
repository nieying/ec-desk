<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台询价与内部定价工作台</h1>
        <p>交易台在此认领买方询价、拆发给多家发行商、横向比较内部裸价，并可同时加 UF 释放一家或多家对客价供买方挑选下单。</p>
      </div>
      <div class="actions">
        <button
          class="ghost"
          type="button"
          data-testid="btn-desk-rfq-export"
          :disabled="queueLoading || Boolean(queueError)"
          @click="exportModalOpen = true"
        >
          <ActionIcon name="download" />
          <span>自定义导出台账</span>
        </button>
      </div>
    </div>

    <MetricStrip
      :items="deskRfqMetrics"
      :active-key="deskActiveMetricKey"
      @select="onDeskMetricSelect"
    />

    <div class="sub-tabs">
      <button type="button" :class="{on: tab === 'inbox'}" @click="tab = 'inbox'">询价收件箱 ({{ queueStats.total }})</button>
      <button type="button" :class="{on: tab === 'daily'}" @click="tab = 'daily'">每日批量报价板 ({{ saas.dailyQuotes.length }})</button>
    </div>

    <div v-if="tab === 'inbox'" class="split-workbench">
      <!-- 左侧：询价队列（支持大数据量关键词/状态筛选与分页） -->
      <section class="card-panel">
        <div class="panel-head">
          <h2 class="panel-title">询价队列</h2>
          <span class="badge">{{ queueTotal }} / {{ queueStats.total }} 笔</span>
        </div>
        <div class="desk-queue-filters">
          <el-input
            v-model="queueKeyword"
            size="small"
            clearable
            placeholder="搜单号 / 标的 / 买方 / 客户…"
          />
          <el-select
            v-model="queueStatus"
            size="small"
            style="width: 118px"
          >
            <el-option label="全部状态" value="all" />
            <el-option label="待认领" value="submitted" />
            <el-option label="询价中" value="inquiring" />
            <el-option label="已释放" value="released" />
            <el-option label="已下单" value="ordered" />
            <el-option label="已过期" value="expired" />
            <el-option label="已关闭" value="closed" />
          </el-select>
        </div>
        <div v-if="queueError" class="empty" role="alert">
          <p>{{ queueError }}</p>
          <button type="button" class="ghost btn-sm" @click="fetchQueuePage()">重新加载</button>
        </div>
        <TableSkeleton v-else-if="queueLoading && !pagedDeskRfqs.length" mode="cards" :rows="4" />
        <div v-else class="list-stack">
          <div
            v-for="rfq in pagedDeskRfqs"
            :key="rfq.id"
            class="row-card"
            :class="{active: selectedRfq?.id === rfq.id}"
            @click="activeId = rfq.id"
          >
            <div class="row-top">
              <div>
                <span class="mono">{{ rfq.code }}</span> · <strong>{{ rfq.productName }}</strong>
                <div class="hint">{{ rfq.buyerOrgName }} · {{ rfq.endClientName }}</div>
              </div>
              <span class="badge" :class="rfq.status === 'released' ? 'teal' : rfq.status === 'submitted' ? 'amber' : rfq.status === 'ordered' ? 'ink' : ''">
                {{ rfqStatusText(rfq.status) }}
              </span>
            </div>
            <div class="chips">
              <span v-if="rfq.contractName" class="chip" style="border-color: var(--indigo); color: var(--indigo)">
                合约：{{ rfq.contractName }}
              </span>
              <span class="chip">{{ rfq.terms.underlying }}</span>
              <span class="chip custom">求解 {{ rfq.solveTitle }}</span>
              <span class="chip mono">{{ rfq.notional.toLocaleString() }} {{ rfq.currency }}</span>
              <span v-if="releasedCountOf(rfq) > 0" class="chip teal">已释 {{ releasedCountOf(rfq) }} 条</span>
            </div>
          </div>
          <div v-if="!pagedDeskRfqs.length" class="empty">当前筛选条件下暂无询价</div>
        </div>
        <div v-if="queueTotal > queuePageSize" class="desk-queue-pager">
          <el-pagination
            :current-page="queuePage"
            :page-size="queuePageSize"
            :total="queueTotal"
            @update:current-page="changeQueuePage"
            small
            background
            layout="prev, pager, next"
          />
        </div>
      </section>

      <!-- 右侧：拆单发价与多行 UF 定价释放 -->
      <section v-if="selectedRfq" class="card-panel">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">{{ selectedRfq.code }} · {{ selectedRfq.productName }}</h2>
            <div class="hint">
              买方 {{ selectedRfq.buyerOrgName }}（{{ selectedRfq.advisorName }}） · 终端客户 {{ selectedRfq.endClientName }}
            </div>
          </div>
          <div class="actions">
            <button
              v-if="releasedCountOf(selectedRfq) > 0"
              class="ghost btn-sm desk-share-btn"
              type="button"
              @click="openDeskShareModal(selectedRfq)"
            >
              生成对客报价图
            </button>
            <button
              v-if="selectedRfq.status === 'released' && auth.can('marketplace:create')"
              class="ghost btn-sm"
              type="button"
              @click="openListingDrawer"
            >
              挂出 Marketplace 跟单
            </button>
          </div>
        </div>

        <div class="chips" style="margin-bottom: 14px">
          <template v-for="(val, key) in selectedRfq.terms" :key="key">
            <span v-if="val" class="chip">{{ key }}: {{ val }}</span>
          </template>
        </div>

        <!-- 步骤 1：认领并拆发给多家发行商 -->
        <div v-if="auth.can('rfq:dispatch')" class="price-box" style="display: block">
          <div class="row-top" style="margin-bottom: 8px">
            <strong>1. 拆发给发行商（每家只看见发给自己的条款）</strong>
            <el-switch v-model="discloseFlag" active-text="向发行商披露客户" inactive-text="默认匿名" />
          </div>
          <div class="actions" style="justify-content: space-between; align-items: flex-start; gap: 12px">
            <el-checkbox-group
              v-model="selectedIssuers"
              style="max-height: 110px; overflow-y: auto; flex: 1; padding: 4px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface-2)"
            >
              <el-checkbox v-for="iss in saas.issuerOrgs" :key="iss.id" :value="iss.id" :label="saas.orgLabel(iss)" />
            </el-checkbox-group>
            <div class="actions">
              <button
                class="solid btn-sm"
                type="button"
                data-testid="btn-dispatch-rfq"
                :disabled="selectedRfq.status === 'ordered'"
                @click="dispatchRfq"
              >
                认领并拆发询价
              </button>
              <button
                v-if="auth.can('rfq:reply') && saas.backend.demoFeatures"
                class="ghost btn-sm"
                type="button"
                data-testid="btn-simulate-quotes"
                :disabled="selectedRfq.status === 'ordered' || simulating"
                @click="simulateQuotes"
              >
                {{ simulating ? '模拟报价中…' : '模拟发行商自动报价' }}
              </button>
            </div>
          </div>
        </div>

        <!-- 步骤 2：各发行商内部报价对比 & 多家释放 -->
        <div class="panel-head" style="margin-top: 16px; margin-bottom: 8px">
          <div class="actions">
            <h3 style="margin: 0; font-size: 16px">2. 发行商回价对比与 UF 定价释放</h3>
            <span v-if="releasedCountOf(selectedRfq) > 0" class="badge teal">
              已释放 {{ releasedCountOf(selectedRfq) }} 家给买方挑价
            </span>
          </div>
          <div class="actions">
            <span v-if="!canViewInternal" class="badge amber">当前岗位已屏蔽内部裸价与 UF</span>
            <button
              v-if="canViewInternal && auth.can('rfq:release') && releasableQuotes.length > 1 && selectedRfq.status !== 'ordered'"
              class="teal-btn btn-sm"
              type="button"
              data-testid="btn-release-all-quotes"
              @click="releaseAllQuoted"
            >
              一键全部加 UF 释放 ({{ releasableQuotes.length }})
            </button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>发行商</th>
                <th>来源合约</th>
                <th>回价状态</th>
                <th v-if="canViewInternal">内部裸价 ({{ selectedRfq.solveTitle }})</th>
                <th v-if="canViewInternal && auth.can('rfq:release')">UF (%)</th>
                <th>对客价</th>
                <th v-if="auth.canAny(['rfq:release', 'rfq:reply'])">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="q in selectedRfq.issuerQuotes" :key="q.id">
                <td :title="saas.orgFullName(q.issuerOrgId, q.issuerName)"><strong>{{ saas.issuerLabel(q.issuerOrgId, q.issuerName) }}</strong></td>
                <td>
                  <div v-if="q.contractName" class="actions" style="gap: 6px">
                    <span class="badge" :class="q.contractMode === 'own' ? 'indigo' : 'teal'">
                      {{ q.contractMode === 'own' ? '自有合约' : '平台分销' }}
                    </span>
                    <span class="hint">{{ q.contractName }}</span>
                  </div>
                  <span v-else class="hint">默认平台通道</span>
                </td>
                <td>
                  <span class="badge" :class="q.status === 'released' ? 'teal' : q.status === 'quoted' ? 'amber' : q.status === 'rejected' ? 'danger' : ''">
                    {{ quoteStatusText(q.status) }}
                  </span>
                </td>
                <td v-if="canViewInternal">
                  <strong v-if="q.nakedValue != null" class="mono">{{ q.nakedValue }}{{ selectedRfq.solveSuffix }}</strong>
                  <span v-else-if="q.status === 'rejected'" class="hint danger">{{ q.rejectReason }}</span>
                  <span v-else class="hint">待回价</span>
                </td>
                <td v-if="canViewInternal && auth.can('rfq:release')" style="width: 112px">
                  <el-input
                    v-if="q.nakedValue != null"
                    v-model.number="ufInputs[q.id]"
                    type="number"
                    step="0.1"
                    size="small"
                    :disabled="selectedRfq.status === 'ordered'"
                  />
                </td>
                <td>
                  <template v-if="canViewInternal && q.nakedValue != null">
                    <strong class="mono teal">{{ previewClientPrice(q) }}{{ selectedRfq.solveSuffix }}</strong>
                    <div class="hint">毛利 {{ ufInputs[q.id] ?? 1.0 }}%</div>
                  </template>
                  <strong v-else-if="q.clientPrice != null" class="mono teal">{{ q.clientPrice }}{{ selectedRfq.solveSuffix }}</strong>
                  <span v-else class="hint">未释放</span>
                </td>
                <td v-if="auth.canAny(['rfq:release', 'rfq:reply'])">
                  <div v-if="selectedRfq.status !== 'ordered'" class="actions">
                    <button
                      v-if="q.nakedValue != null && auth.can('rfq:release')"
                      class="teal-btn btn-sm"
                      type="button"
                      data-testid="btn-release-quote"
                      @click="releaseQuote(q.id)"
                    >
                      {{ q.status === 'released' ? '更新对客价' : '加 UF 释放' }}
                    </button>
                    <button
                      v-if="q.status === 'released' && auth.can('rfq:release')"
                      class="ghost danger btn-sm"
                      type="button"
                      @click="unreleaseQuote(q.id)"
                    >
                      撤回
                    </button>
                    <button
                      v-if="q.nakedValue == null && auth.can('rfq:reply')"
                      class="ghost btn-sm"
                      type="button"
                      data-testid="btn-manual-quote"
                      @click="openManualQuote(q)"
                    >
                      代录电话报价
                    </button>
                  </div>
                  <span v-else class="hint">{{ q.id === selectedRfq.releasedQuoteId ? '买方已选中下单' : '询价已结束' }}</span>
                </td>
              </tr>
              <tr v-if="!selectedRfq.issuerQuotes.length">
                <td :colspan="canViewInternal ? 7 : 5" class="empty">尚未拆发给发行商，请在上方勾选发行商并点击拆发或模拟报价</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-else class="card-panel empty">请从左侧选择一条询价单进行处理</section>
    </div>

    <!-- 每日批量报价管理 -->
    <div v-else class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>产品与标的</th>
            <th>期限</th>
            <th>求解项</th>
            <th>出票行</th>
            <th v-if="canViewInternal">内部裸价</th>
            <th v-if="canViewInternal">分销 UF (%)</th>
            <th>对客价</th>
            <th>发布状态</th>
            <th v-if="auth.can('daily:manage')">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="dq in saas.dailyQuotes" :key="dq.id">
            <td><strong>{{ dq.productName }}</strong> · {{ dq.underlying }}</td>
            <td>{{ dq.tenor }}m</td>
            <td>{{ dq.solveTitle }}</td>
            <td :title="saas.orgFullName(dq.issuerOrgId, dq.issuerName)">{{ saas.issuerLabel(dq.issuerOrgId, dq.issuerName) }}</td>
            <td v-if="canViewInternal" class="mono">{{ dq.nakedValue }}%</td>
            <td v-if="canViewInternal" style="width: 170px">
              <div v-if="auth.can('daily:manage')" class="actions">
                <el-input v-model.number="dailyUfInputs[dq.id]" type="number" step="0.1" size="small" style="width: 82px" />
                <button class="ghost btn-sm" type="button" @click="saveDailyUf(dq.id)">调 UF</button>
              </div>
              <span v-else class="mono">{{ dq.uf }}%</span>
            </td>
            <td class="mono teal"><strong>{{ dq.clientPrice }}%</strong></td>
            <td><span class="badge" :class="dq.published ? 'teal' : ''">{{ dq.published ? '已发布对客板' : '未发布' }}</span></td>
            <td v-if="auth.can('daily:manage')">
              <button class="ghost btn-sm" type="button" @click="toggleDaily(dq.id)">
                {{ dq.published ? '撤下' : '发布对客板' }}
              </button>
            </td>
          </tr>
          <tr v-if="!saas.dailyQuotes.length">
            <td :colspan="canViewInternal ? 9 : 7" class="empty">暂无每日报价板数据</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 代录报价抽屉 -->
    <div v-if="manualTarget" class="sheet-backdrop" @click="manualTarget = null"></div>
    <aside v-if="manualTarget && selectedRfq" class="sheet">
      <h2>代录发行商回价 · {{ saas.issuerLabel(manualTarget.issuerOrgId, manualTarget.issuerName) }}</h2>
      <p class="hint">记录发行商通过电话 / Bloomberg 报出的内部裸价，写入后即可加 UF 释放给买方。</p>
      <label class="field" style="margin-top: 12px">
        <span>内部裸值（{{ selectedRfq.solveTitle }} {{ selectedRfq.solveSuffix }}）</span>
        <el-input v-model.number="manualValue" type="number" step="0.1" data-testid="input-manual-quote" />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="manualTarget = null">取消</button>
        <button class="solid" type="button" data-testid="btn-save-manual-quote" @click="saveManualQuote">写入内部价</button>
      </div>
    </aside>

    <!-- 挂出 Marketplace 抽屉 -->
    <div v-if="listingOpen" class="sheet-backdrop" @click="listingOpen = false"></div>
    <aside v-if="listingOpen && selectedRfq" class="sheet">
      <h2>从 {{ selectedRfq.code }} 挂出 Marketplace 跟单</h2>
      <label class="field"><span>每张面额</span><el-input v-model.number="lstForm.denomination" type="number" /></label>
      <label class="field"><span>最小发行额</span><el-input v-model.number="lstForm.minSize" type="number" /></label>
      <label class="field"><span>最大募集额</span><el-input v-model.number="lstForm.maxSize" type="number" /></label>
      <label class="field"><span>截止时间</span><el-input v-model="lstForm.deadline" /></label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="listingOpen = false">取消</button>
        <button class="solid" type="button" @click="confirmLaunch">确认上架</button>
      </div>
    </aside>

    <QuoteShareModal v-model:open="shareModalOpen" :rfq="shareRfqTarget" />
    <ExportTemplateModal
      v-model:open="exportModalOpen"
      module="rfq"
      :filters="deskExportFilters"
      :total-filtered-count="queueTotal"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch, watchEffect} from 'vue';
import {api} from '@/api/client';
import {useServerPagedList} from '@/composables/useServerPagedList';
import {useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {computeClientPrice, type IssuerQuote, type RfqRequest, type RfqStatus} from '@ec-desk/shared';
import QuoteShareModal from '@/components/QuoteShareModal.vue';
import ExportTemplateModal from '@/components/ExportTemplateModal.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import ActionIcon from '@/components/ActionIcon.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const router = useRouter();
const auth = useAuthStore();
const saas = useSaasStore();
const canViewInternal = computed(() => Boolean(auth.user?.canViewInternalPrice));

const tab = ref<'inbox' | 'daily'>('inbox');
const activeId = ref('');
const queueKeyword = ref('');
const queueStatus = ref('all');
const shareModalOpen = ref(false);
const shareRfqTarget = ref<RfqRequest | null>(null);
const exportModalOpen = ref(false);

const selectedIssuers = ref<string[]>(['org-jpm', 'org-gs', 'org-ubs']);
const discloseFlag = ref(false);
const simulating = ref(false);
const ufInputs = reactive<Record<string, number>>({});
const dailyUfInputs = reactive<Record<string, number>>({});

const manualTarget = ref<(IssuerQuote & {rfqId: string}) | null>(null);
const manualValue = ref(14.0);
const listingOpen = ref(false);
const lstForm = reactive({denomination: 100_000, minSize: 500_000, maxSize: 1_000_000, deadline: '2026-12-03 16:00'});

const deskExportFilters = computed(() => ({
  keyword: queueKeyword.value.trim() || undefined,
  status: queueStatus.value !== 'all' ? queueStatus.value : undefined,
}));

const {
  items: pagedDeskRfqs, page: queuePage, pageSize: queuePageSize, total: queueTotal,
  stats: queueStats, error: queueError, loading: queueLoading, fetchPage: fetchQueuePage, debounceFetch,
} = useServerPagedList({
  pageSize: 10,
  initialStats: {total: 0, pending: 0, submitted: 0, inquiring: 0, released: 0, quoted: 0, ordered: 0, expired: 0, closed: 0},
  watchSources: [queueStatus],
  queryFn: pagination => api.queryRfqs({...deskExportFilters.value, ...pagination}),
});
watch(queueKeyword, () => debounceFetch());
watch(() => saas.workspaceRevision.rfq, () => void fetchQueuePage());

function changeQueuePage(page: number) {
  queuePage.value = page;
  void fetchQueuePage();
}

function openDeskShareModal(rfq: RfqRequest) {
  shareRfqTarget.value = rfq;
  shareModalOpen.value = true;
}

const deskRfqMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全部询价', value: queueStats.total, tone: 'neutral', hint: '查看收件箱全部询价'},
  {
    key: 'submitted',
    label: '待认领',
    value: queueStats.submitted,
    tone: 'amber',
    hint: '需拆发给发行商比价',
  },
  {
    key: 'inquiring',
    label: '比价中',
    value: queueStats.inquiring,
    tone: 'indigo',
    hint: '支持电话代录、发行商直报或模拟报价',
  },
  {
    key: 'released',
    label: '已释放对客价',
    value: queueStats.released,
    tone: 'teal',
    hint: '买方可在已释放报价中择优下单',
  },
  {
    key: 'daily',
    label: '每日报价板已上架',
    value: `${saas.dailyQuotes.filter((d) => d.published).length}/${saas.dailyQuotes.length}`,
    tone: 'teal',
    hint: '点击切换至每日批量报价板',
  },
]);

const deskActiveMetricKey = computed(() => (tab.value === 'daily' ? 'daily' : queueStatus.value));

function onDeskMetricSelect(key: string) {
  if (key === 'daily') {
    tab.value = 'daily';
    return;
  }
  tab.value = 'inbox';
  queueStatus.value = key;
}

const selectedRfq = computed(() => pagedDeskRfqs.value.find((r) => r.id === activeId.value) ?? pagedDeskRfqs.value[0]);

const releasableQuotes = computed(() =>
  (selectedRfq.value?.issuerQuotes ?? []).filter((q) => q.nakedValue != null && q.status !== 'released'),
);

function releasedCountOf(rfq: RfqRequest) {
  return rfq.issuerQuotes.filter((q) => q.status === 'released').length;
}

watch(
  selectedRfq,
  (rfq, previous) => {
    if (rfq?.id !== previous?.id) {
      manualTarget.value = null;
      listingOpen.value = false;
      discloseFlag.value = rfq?.discloseEndClient ?? false;
    } else if (rfq && previous && discloseFlag.value === previous.discloseEndClient) {
      discloseFlag.value = rfq.discloseEndClient;
    }
    if (!rfq) return;
    activeId.value = rfq.id;
    for (const q of rfq.issuerQuotes) {
      if (ufInputs[q.id] == null) {
        ufInputs[q.id] = q.uf ?? (q.contractUfBps != null ? Number((q.contractUfBps / 100).toFixed(2)) : 1.0);
      }
    }
  },
  {immediate: true},
);

watchEffect(() => {
  for (const dq of saas.dailyQuotes) {
    if (dailyUfInputs[dq.id] == null) dailyUfInputs[dq.id] = dq.uf;
  }
});

function previewClientPrice(q: IssuerQuote) {
  if (!selectedRfq.value || q.nakedValue == null) return 0;
  const uf = ufInputs[q.id] ?? 1.0;
  return computeClientPrice(selectedRfq.value.solveKey, q.nakedValue, uf, Number(selectedRfq.value.terms.tenor || 6));
}

async function dispatchRfq() {
  if (!selectedRfq.value) return;
  try {
    await saas.claimAndDispatchRfq(selectedRfq.value.id, selectedIssuers.value, discloseFlag.value);
    ElMessage.success('已拆发给选中发行商，等待发行商回价或使用模拟报价');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '拆发失败');
  } finally {
    void fetchQueuePage();
  }
}

async function simulateQuotes() {
  if (!selectedRfq.value) return;
  simulating.value = true;
  try {
    await saas.simulateIssuerQuotes(selectedRfq.value.id);
    ElMessage.success('已收到各发行商模拟内部报价，可勾选一家或多家加 UF 释放给买方');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '模拟报价失败');
  } finally {
    simulating.value = false;
    void fetchQueuePage();
  }
}

async function releaseQuote(quoteId: string) {
  if (!selectedRfq.value) return;
  const uf = ufInputs[quoteId] ?? 1.0;
  try {
    await saas.releaseQuoteToBuyer(selectedRfq.value.id, quoteId, uf);
    ElMessage.success('已加 UF 释放对客价给买方');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '释放报价失败');
  } finally {
    void fetchQueuePage();
  }
}

async function releaseAllQuoted() {
  const rfqId = selectedRfq.value?.id;
  if (!rfqId || !releasableQuotes.value.length) return;
  try {
    const targets = [...releasableQuotes.value];
    for (const q of targets) {
      await saas.releaseQuoteToBuyer(rfqId, q.id, ufInputs[q.id] ?? 1.0);
    }
    ElMessage.success(`已同时向买方释放 ${targets.length} 家发行商对客报价`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '批量释放失败');
  } finally {
    void fetchQueuePage();
  }
}

async function unreleaseQuote(quoteId: string) {
  if (!selectedRfq.value) return;
  try {
    await saas.unreleaseQuoteFromBuyer(selectedRfq.value.id, quoteId);
    ElMessage.success('已撤回该发行商的对客释放报价');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '撤回失败');
  } finally {
    void fetchQueuePage();
  }
}

function openManualQuote(q: IssuerQuote) {
  if (!selectedRfq.value) return;
  manualTarget.value = {...q, rfqId: selectedRfq.value.id};
  manualValue.value = 14.0;
}

async function saveManualQuote() {
  const target = manualTarget.value;
  if (!target || selectedRfq.value?.id !== target.rfqId) return;
  try {
    await saas.submitIssuerQuote(target.rfqId, target.issuerOrgId, 'quote', {
      nakedValue: manualValue.value,
      quoteId: target.id,
    });
    ElMessage.success('已代录发行商内部报价');
    if (manualTarget.value === target) manualTarget.value = null;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '代录报价失败');
  } finally {
    void fetchQueuePage();
  }
}

async function saveDailyUf(id: string) {
  try {
    await saas.updateDailyQuoteUf(id, dailyUfInputs[id] ?? 1.0);
    ElMessage.success('每日报价 UF 与对客价已同步更新');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新 UF 失败');
  }
}

async function toggleDaily(id: string) {
  try {
    await saas.toggleDailyQuotePublish(id);
    ElMessage.success('每日报价发布状态已更新');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

function openListingDrawer() {
  listingOpen.value = true;
}

async function confirmLaunch() {
  const rfq = selectedRfq.value;
  if (!rfq) return;
  try {
    // 深页询价不一定在 saas.rfqs 的首页缓存内，挂单应使用当前查询返回的报价。
    const quote = rfq.issuerQuotes.find((q) => q.id === rfq.releasedQuoteId)
      ?? rfq.issuerQuotes.find((q) => q.status === 'released');
    const lst = await api.createListing({
      rfqId: rfq.id,
      ...lstForm,
      quoteId: quote?.id,
      clientNotePrice: rfq.solveKey === 'notePrice' && quote?.clientPrice != null
        ? quote.clientPrice
        : Number(rfq.terms.notePrice || 99),
    });
    await saas.bootstrap();
    ElMessage.success(`跟单 ${lst.code} 已挂出`);
    listingOpen.value = false;
    router.push('/desk/marketplace');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '上架失败');
  }
}

function rfqStatusText(s: RfqStatus) {
  return {
    submitted: '待认领',
    inquiring: '询价中',
    released: '已释放对客价',
    ordered: '已下单',
    expired: '已过期',
    closed: '已关闭',
  }[s];
}

function quoteStatusText(s: IssuerQuote['status']) {
  return {pending: '待回价', quoted: '已回内部价', rejected: '无法报价', released: '已释放', expired: '已过期'}[s];
}
</script>

<style scoped>
.desk-queue-filters {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}
.desk-queue-pager {
  display: flex;
  justify-content: center;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--line-soft);
}
.desk-share-btn {
  border-color: color-mix(in srgb, var(--indigo) 42%, transparent);
  color: var(--indigo);
  background: var(--indigo-soft);
}
.desk-share-btn:hover {
  border-color: var(--indigo);
}
</style>
