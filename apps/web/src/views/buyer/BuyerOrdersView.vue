<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>买方订单与内部审批</h1>
        <p>覆盖询价成交、外部录入、二级再卖及 Marketplace 拼单订单。合规/审批岗可否决订单但不可改价格。</p>
      </div>
      <div class="actions" style="flex-wrap: wrap">
        <el-input
          v-model="keyword"
          clearable
          placeholder="搜索订单号 / 标的 / 客户…"
          style="width: 210px"
        />
        <el-select v-model="statusFilter" clearable placeholder="按状态筛选" style="width: 190px">
          <el-option label="待内部审批" value="pending_approval" />
          <el-option label="Last Look / 重报（组合）" value="last_look_group" />
          <el-option label="委托执行 / Last Look" value="pending_last_look" />
          <el-option label="重报待确认" value="repriced" />
          <el-option label="已成交 / TS / 起息（组合）" value="active_done_group" />
          <el-option label="已成交 · 待定盘与 TS" value="confirmed" />
          <el-option label="Final TS 已确认 · 待托管" value="ts_confirmed" />
          <el-option label="已起息入存续" value="settled" />
          <el-option label="否决 / 拒单 / 已撤单" value="rejected" />
        </el-select>
        <button
          v-if="canExportOrder"
          class="ghost"
          type="button"
          data-testid="btn-buyer-orders-export"
          @click="exportModalOpen = true"
        >
          <ActionIcon name="download" />
          <span>自定义导出{{ selectedOrderIds.length ? ` (${selectedOrderIds.length})` : '' }}</span>
        </button>
      </div>
    </div>

    <MetricStrip
      :items="buyerOrderMetrics"
      :active-key="buyerOrderMetricKey"
      @select="onBuyerOrderMetricSelect"
    />

    <!-- 加载骨架屏 -->
    <template v-if="loadingOrders && !filteredOrders.length">
      <div class="desktop-orders-table"><TableSkeleton mode="table" :rows="6" :cols="6" /></div>
      <div class="mobile-orders-cards"><TableSkeleton mode="cards" :rows="4" /></div>
    </template>

    <!-- 桌面端高密度订单表格 -->
    <div v-else class="table-wrap desktop-orders-table">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width: 34px">
              <input
                type="checkbox"
                :checked="allOrdersSelected"
                @change="toggleSelectAllOrders"
              />
            </th>
            <th>订单编号 / 来源</th>
            <th>产品与标的</th>
            <th>终端客户 & 托管行</th>
            <th>下单方式 & 交割</th>
            <th>下单规模 / 接股数</th>
            <th>对客价</th>
            <th>出票行</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ord in filteredOrders" :key="ord.id">
            <td>
              <input
                type="checkbox"
                :checked="selectedOrderIds.includes(ord.id)"
                @change="toggleSelectOrder(ord.id)"
              />
            </td>
            <td>
              <button
                type="button"
                class="link-code mono"
                :data-testid="`btn-order-detail-${ord.id}`"
                @click="detailOrder = ord"
              >
                {{ ord.code }}
              </button>
              <div style="margin-top: 3px; display: flex; gap: 4px; flex-wrap: wrap">
                <span class="badge">{{ sourceLabel(ord.source) }}</span>
                <span v-if="ord.placedByMode === 'self_directed'" class="badge indigo">自主下单</span>
                <span v-if="ord.direction === 'unwind'" class="badge danger">平仓</span>
                <span v-if="ord.isSplitParent" class="badge amber">已拆账</span>
              </div>
            </td>
            <td>
              <strong>{{ ord.productName }}</strong>
              <div class="hint">{{ ord.terms.underlying || '-' }} · {{ ord.terms.tenor || '-' }}m</div>
            </td>
            <td>
              <div>{{ ord.endClientName }}</div>
              <div class="hint" :title="saas.orgFullName(ord.custodianOrgId, ord.custodianName)">{{ saas.custodianLabel(ord.custodianOrgId, ord.custodianName) }}</div>
            </td>
            <td>
              <div>{{ execLabel(ord) }}</div>
              <div v-if="ord.orderType === 'LIMIT_PRICE' && ord.limitPrice" class="mono hint">
                {{ ord.limitUnderlying }} @ {{ ord.limitPrice }} {{ ord.limitCurrency || ord.currency }}
              </div>
              <div v-if="ord.settlementType" style="margin-top: 3px">
                <span class="badge" :class="ord.settlementType === 'Physical' ? 'teal' : 'indigo'">
                  {{ ord.settlementType === 'Physical' ? '实物交割' : '现金交割' }}
                </span>
              </div>
            </td>
            <td class="mono">
              <template v-if="ord.quantityMode === 'shares_per_day' && ord.sharesPerDay">
                <strong>{{ ord.sharesPerDay.toLocaleString() }} 股/日</strong>
                <div class="hint">
                  参考 {{ (ord.indicativeNotional || ord.notional).toLocaleString() }} {{ ord.currency }}
                </div>
                <div v-if="ord.maxNotional" class="hint">
                  最大 {{ ord.maxNotional.toLocaleString() }} {{ ord.currency }}
                </div>
              </template>
              <template v-else-if="ord.quantityMode === 'total_shares' && ord.totalShares">
                <strong>{{ ord.totalShares.toLocaleString() }} 股</strong>
                <div class="hint">
                  等效 {{ ord.notional.toLocaleString() }} {{ ord.currency }}
                </div>
              </template>
              <template v-else>
                <strong>{{ ord.notional.toLocaleString() }} {{ ord.currency }}</strong>
                <div v-if="ord.denomination" class="hint">面额 {{ ord.denomination.toLocaleString() }}</div>
              </template>
            </td>
            <td>
              <strong class="mono teal">{{ ord.clientPrice }}%</strong>
              <div v-if="ord.previousClientPrice != null" class="hint amber">
                重报前：{{ ord.previousClientPrice }}%
              </div>
            </td>
            <td>
              <div :title="saas.orgFullName(ord.issuerOrgId, ord.issuerName)">{{ saas.issuerLabel(ord.issuerOrgId, ord.issuerName) }}</div>
              <div v-if="ord.contractName" style="margin-top: 3px">
                <span class="badge" :class="ord.contractMode === 'own' ? 'indigo' : 'teal'">
                  {{ ord.contractMode === 'own' ? '自有' : '平台' }} · {{ ord.contractName }}
                </span>
              </div>
            </td>
            <td>
              <span class="badge" :class="orderClass(ord.status)">{{ orderLabel(ord.status) }}</span>
              <div
                v-if="(ord.status === 'confirmed' || ord.status === 'ts_confirmed') && !ord.isSplitParent"
                class="hint"
                style="margin-top: 3px"
              >
                {{ getCustodianStatusLabel(ord.custodianStatus) }}
              </div>
            </td>
            <td>
              <div class="actions">
                <button
                  class="ghost btn-sm"
                  type="button"
                  :data-testid="`btn-view-order-${ord.id}`"
                  @click="detailOrder = ord"
                >
                  流程 / 详情
                </button>
                <template v-if="ord.status === 'pending_approval' && canApproveOrder && !auth.user?.linkedEndClientId">
                  <button class="teal-btn btn-sm" type="button" data-testid="btn-approve-order" @click="approve(ord.id, true)">审批通过</button>
                  <button class="ghost danger btn-sm" type="button" @click="approve(ord.id, false)">否决</button>
                </template>
                <span v-else-if="ord.status === 'pending_approval'" class="hint">待审批</span>
                <template v-else-if="ord.status === 'repriced' && auth.can('order:create')">
                  <button class="teal-btn btn-sm" type="button" @click="respondReprice(ord.id, true)">接受新价</button>
                  <button class="ghost danger btn-sm" type="button" @click="respondReprice(ord.id, false)">放弃</button>
                </template>
                <template v-else-if="(ord.status === 'confirmed' || ord.status === 'ts_confirmed' || ord.status === 'settled') && canCreateListing && !ord.isSplitParent && ord.direction !== 'unwind'">
                  <button class="ghost btn-sm" type="button" @click="openOrderTapon(ord)">发起 Tap-on</button>
                </template>
              </div>
              <div v-if="ord.isin" class="mono hint" style="margin-top: 3px">ISIN {{ ord.isin }}</div>
            </td>
          </tr>
          <tr v-if="!filteredOrders.length">
            <td colspan="9" class="empty">暂无符合条件的订单</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 移动端专属订单卡片视图（< 768px，免横滑宽表，直接审批与查看流程） -->
    <div v-if="!(saas.backend.loading && !filteredOrders.length)" class="mobile-orders-cards">
      <div v-for="ord in filteredOrders" :key="ord.id" class="m-order-card" @click="detailOrder = ord">
        <div class="m-order-top">
          <div style="display: flex; align-items: center; gap: 8px; min-width: 0">
            <input
              type="checkbox"
              :checked="selectedOrderIds.includes(ord.id)"
              @click.stop
              @change="toggleSelectOrder(ord.id)"
            />
            <strong class="mono link-code">{{ ord.code }}</strong>
            <span class="badge">{{ sourceLabel(ord.source) }}</span>
          </div>
          <span class="badge" :class="orderClass(ord.status)">{{ orderLabel(ord.status) }}</span>
        </div>

        <div class="m-order-mid">
          <div>
            <strong>{{ ord.productName }}</strong>
            <span class="hint"> · {{ ord.terms.underlying || '-' }} · {{ ord.terms.tenor || '-' }}m</span>
          </div>
          <div class="mono teal" style="font-size: 15px; font-weight: 700">
            {{ ord.clientPrice }}%
          </div>
        </div>

        <div class="m-order-meta">
          <span>客户：{{ ord.endClientName }}</span>
          <span>出票行：{{ saas.issuerLabel(ord.issuerOrgId, ord.issuerName) }}</span>
          <span class="mono">
            <template v-if="ord.quantityMode === 'shares_per_day' && ord.sharesPerDay">
              {{ ord.sharesPerDay.toLocaleString() }} 股/日
            </template>
            <template v-else-if="ord.quantityMode === 'total_shares' && ord.totalShares">
              {{ ord.totalShares.toLocaleString() }} 股
            </template>
            <template v-else>
              {{ ord.notional.toLocaleString() }} {{ ord.currency }}
            </template>
          </span>
        </div>

        <div class="m-order-actions" @click.stop>
          <button class="ghost btn-xs" type="button" @click="detailOrder = ord">流程 / 详情</button>
          <template v-if="ord.status === 'pending_approval' && canApproveOrder">
            <button class="teal-btn btn-xs" type="button" @click="approve(ord.id, true)">审批通过</button>
            <button class="ghost danger btn-xs" type="button" @click="approve(ord.id, false)">否决</button>
          </template>
          <template v-else-if="ord.status === 'repriced' && auth.can('order:create')">
            <button class="teal-btn btn-xs" type="button" @click="respondReprice(ord.id, true)">接受重报</button>
            <button class="ghost danger btn-xs" type="button" @click="respondReprice(ord.id, false)">放弃</button>
          </template>
        </div>
      </div>
      <div v-if="!pagedOrders.length && !loadingOrders" class="card-panel empty">暂无符合条件的订单</div>
    </div>

    <div class="rfq-pagination">
      <span class="hint">共 {{ serverTotal }} 笔订单，当前第 {{ page }} 页</span>
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        :total="serverTotal"
        background
        small
        layout="sizes, prev, pager, next"
        @current-change="fetchOrderPage"
        @size-change="resetPageAndFetch"
      />
    </div>

    <!-- 基于订单发起 Tap-on 抽屉 -->
    <div v-if="taponOrder" class="sheet-backdrop" @click="taponOrder = null"></div>
    <aside v-if="taponOrder" class="sheet">
      <h2>基于订单发起 Tap-on · {{ taponOrder.code }}</h2>
      <p class="hint">复用本单条款（{{ taponOrder.productName }} · {{ taponOrder.terms.underlying || '-' }} · {{ saas.issuerLabel(taponOrder.issuerOrgId, taponOrder.issuerName) }}）挂出 Tap-on 拼单募集。</p>
      <div class="field-row" style="margin-top: 12px">
        <label class="field">
          <span>对客票面价（%）</span>
          <el-input v-model.number="taponForm.clientNotePrice" type="number" step="0.1" />
        </label>
        <label class="field">
          <span>每张面额（{{ taponOrder.currency }}）</span>
          <el-input v-model.number="taponForm.denomination" type="number" step="10000" />
        </label>
      </div>
      <div class="field-row">
        <label class="field">
          <span>最小发行额</span>
          <el-input v-model.number="taponForm.minSize" type="number" step="100000" />
        </label>
        <label class="field">
          <span>最大募集额</span>
          <el-input v-model.number="taponForm.maxSize" type="number" step="100000" />
        </label>
      </div>
      <label class="field">
        <span>截止时间</span>
        <el-input v-model="taponForm.deadline" />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="taponOrder = null">取消</button>
        <button class="solid" type="button" @click="submitOrderTapon">发布 Tap-on 募集</button>
      </div>
    </aside>

    <OrderDetailDrawer :order="detailOrder" @close="detailOrder = null" />
    <ExportTemplateModal
      v-model:open="exportModalOpen"
      module="order"
      :selected-ids="selectedOrderIds"
      :filters="orderExportFilters"
      :total-filtered-count="serverTotal"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, onMounted, reactive, ref, watch} from 'vue';
import {ElMessage} from 'element-plus';
import {api, type OrderListStats} from '@/api/client';
import OrderDetailDrawer from '@/components/OrderDetailDrawer.vue';
import ExportTemplateModal from '@/components/ExportTemplateModal.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import ActionIcon from '@/components/ActionIcon.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';
import {useBuyerModules} from '@/composables/useBuyerModules';
import {
  getCustodianStatusLabel,
  getOrderExecutionLabel,
  getOrderStatusMeta,
  type OrderSource,
  type OrderStatus,
  type TradeOrder,
} from '@ec-desk/shared';

const auth = useAuthStore();
const saas = useSaasStore();
const {hasModule, hasFeature} = useBuyerModules();
const canExportOrder = computed(() => hasFeature('order', 'export'));
/** 在途可批：岗位有审批权即可推进 pending_approval，不因后来关掉机构「内部审批」子功能而卡死 */
const canApproveOrder = computed(() => auth.can('order:approve'));
const canCreateListing = computed(
  () => auth.can('marketplace:create') && hasFeature('marketplace', 'create') && hasModule('marketplace'),
);
const keyword = ref('');
const statusFilter = ref('');
const selectedOrderIds = ref<string[]>([]);
const exportModalOpen = ref(false);
const detailOrder = ref<TradeOrder | null>(null);
const taponOrder = ref<TradeOrder | null>(null);
const taponForm = reactive({
  clientNotePrice: 99,
  denomination: 100_000,
  minSize: 500_000,
  maxSize: 1_000_000,
  deadline: '2026-12-05 16:00',
});

const loadingOrders = ref(false);
const page = ref(1);
const pageSize = ref(20);
const serverTotal = ref(0);
const pagedOrders = ref<TradeOrder[]>([]);
const serverStats = reactive<OrderListStats>({
  total: 0,
  pendingApproval: 0,
  pendingLastLook: 0,
  repriced: 0,
  lastLookGroup: 0,
  pendingFlow: 0,
  confirmed: 0,
  tsConfirmed: 0,
  settled: 0,
  activeDone: 0,
  readyFixing: 0,
  rejected: 0,
});

let keywordDebounceTimer: ReturnType<typeof setTimeout> | null = null;

/** 模板仍用 filteredOrders 名，避免大面积改动 */
const filteredOrders = computed(() => pagedOrders.value);

const buyerOrderMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全部订单', value: serverStats.total, tone: 'neutral', hint: '含询价、拼单与补录订单'},
  {
    key: 'pending_approval',
    label: '待内部审批',
    value: serverStats.pendingApproval,
    tone: 'amber',
    hint: '点击筛选需 CIO / 审批岗放行的订单',
  },
  {
    key: 'last_look_group',
    label: 'Last Look / 重报',
    value: serverStats.lastLookGroup,
    tone: 'indigo',
    hint: '点击筛选等待发行商终确认或重报确认的订单',
  },
  {
    key: 'active_done_group',
    label: '已成交 / TS / 起息',
    value: serverStats.activeDone,
    tone: 'teal',
    hint: '点击筛选已锁定对客价的成交与起息订单',
  },
]);

const buyerOrderMetricKey = computed(() => statusFilter.value || 'all');

function onBuyerOrderMetricSelect(key: string) {
  statusFilter.value = key === 'all' ? '' : key;
  resetPageAndFetch();
}

const orderExportFilters = computed(() => ({
  keyword: keyword.value.trim() || undefined,
  status: statusFilter.value || undefined,
}));

const allOrdersSelected = computed(
  () => filteredOrders.value.length > 0 && filteredOrders.value.every((o) => selectedOrderIds.value.includes(o.id)),
);

let orderRequestVersion = 0;
watch(() => saas.workspaceRevision.order, () => void fetchOrderPage());

async function fetchOrderPage() {
  const request = ++orderRequestVersion;
  loadingOrders.value = true;
  try {
    const res = await api.queryOrders({
      page: page.value,
      pageSize: pageSize.value,
      keyword: keyword.value,
      status: statusFilter.value || undefined,
    });
    if (request !== orderRequestVersion) return;
    pagedOrders.value = res.items;
    serverTotal.value = res.total;
    Object.assign(serverStats, res.stats);
  } catch {
    if (request !== orderRequestVersion) return;
    pagedOrders.value = saas.visibleOrders;
    serverTotal.value = saas.visibleOrders.length;
  } finally {
    if (request === orderRequestVersion) loadingOrders.value = false;
  }
}

function resetPageAndFetch() {
  page.value = 1;
  void fetchOrderPage();
}

function toggleSelectOrder(id: string) {
  if (selectedOrderIds.value.includes(id)) {
    selectedOrderIds.value = selectedOrderIds.value.filter((x) => x !== id);
  } else {
    selectedOrderIds.value = [...selectedOrderIds.value, id];
  }
}

function toggleSelectAllOrders() {
  const ids = filteredOrders.value.map((o) => o.id);
  if (allOrdersSelected.value) {
    const rm = new Set(ids);
    selectedOrderIds.value = selectedOrderIds.value.filter((id) => !rm.has(id));
  } else {
    selectedOrderIds.value = [...new Set([...selectedOrderIds.value, ...ids])];
  }
}

async function approve(id: string, ok: boolean) {
  try {
    await saas.approveOrder(id, ok);
    ElMessage.success(ok ? '内部审批已通过，订单进入发行商 Last Look' : '审批岗已否决该订单');
    await fetchOrderPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '审批失败');
  }
}

async function respondReprice(id: string, accept: boolean) {
  try {
    await saas.buyerRespondReprice(id, accept);
    ElMessage.success(accept ? '已接受重报对客价，订单锁定成交' : '已放弃重报订单');
    await fetchOrderPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

watch(statusFilter, () => resetPageAndFetch());
watch(keyword, () => {
  if (keywordDebounceTimer) clearTimeout(keywordDebounceTimer);
  keywordDebounceTimer = setTimeout(() => resetPageAndFetch(), 300);
});

onMounted(() => {
  void fetchOrderPage();
});

function openOrderTapon(ord: TradeOrder) {
  taponOrder.value = ord;
  taponForm.clientNotePrice = Number(ord.terms.notePrice || 99);
  taponForm.denomination = ord.denomination || 100_000;
  taponForm.minSize = Math.max(taponForm.denomination * 2, 500_000);
  taponForm.maxSize = Math.max(taponForm.minSize * 2, 1_000_000);
  taponForm.deadline = '2026-12-05 16:00';
}

async function submitOrderTapon() {
  if (!taponOrder.value) return;
  try {
    await saas.launchListingFromOrder(taponOrder.value.id, {
      clientNotePrice: taponForm.clientNotePrice,
      denomination: taponForm.denomination,
      minSize: taponForm.minSize,
      maxSize: taponForm.maxSize,
      deadline: taponForm.deadline,
    });
    taponOrder.value = null;
    ElMessage.success('已基于订单发起 Tap-on 拼单募集');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '发起 Tap-on 失败');
  }
}

function execLabel(ord: TradeOrder) {
  return getOrderExecutionLabel(ord.orderType);
}

function sourceLabel(src: OrderSource) {
  return {
    rfq: '询价接受',
    external: '外部谈妥',
    secondary: '二级再卖',
    marketplace: '拼单成交',
    split: '母单拆账',
    unwind: '提前平仓',
  }[src];
}

function orderLabel(s: OrderStatus) {
  return getOrderStatusMeta(s).label;
}

function orderClass(s: OrderStatus) {
  return getOrderStatusMeta(s).badgeClass;
}
</script>

<style scoped>
.rfq-pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
}

.mobile-orders-cards {
  display: none;
}

@media (max-width: 767px) {
  .desktop-orders-table {
    display: none;
  }
  .mobile-orders-cards {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .m-order-card {
    background: var(--surface-1);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    cursor: pointer;
  }
  .m-order-top,
  .m-order-mid {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .m-order-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 12px;
    font-size: 12px;
    color: var(--muted);
  }
  .m-order-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px dashed var(--line-soft);
  }
}
</style>
