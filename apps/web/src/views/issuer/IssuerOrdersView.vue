<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Last Look 终确认与证券发行（{{ saas.currentIssuerOrg?.name }}）</h1>
        <p>仅展示由本行出票的订单。买方接受报价后，发行商需按当下市场做最后确认、重报或拒单；成交后分配 ISIN 与 Valoren。</p>
      </div>
      <div class="actions">
        <el-input
          v-model="keyword"
          clearable
          placeholder="搜索订单号 / 标的 / ISIN…"
          style="width: 210px"
        />
        <button
          class="ghost"
          type="button"
          data-testid="btn-issuer-orders-export"
          @click="exportModalOpen = true"
        >
          <ActionIcon name="download" />
          <span>自定义导出{{ selectedOrderIds.length ? ` (${selectedOrderIds.length})` : '' }}</span>
        </button>
      </div>
    </div>

    <MetricStrip
      :items="issuerOrderMetrics"
      :active-key="statusFilter"
      @select="statusFilter = $event"
    />

    <TableSkeleton v-if="saas.backend.loading && !filteredOrders.length" mode="table" :rows="5" :cols="5" />
    <div v-else class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width: 34px">
              <input type="checkbox" :checked="allOrdersSelected" @change="toggleSelectAllOrders" />
            </th>
            <th>订单编号</th>
            <th>对手方</th>
            <th>产品、执行与规模</th>
            <th>本行内部价</th>
            <th>状态</th>
            <th>ISIN / 操作</th>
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
            <td class="mono">
              <button
                type="button"
                class="link-code mono"
                :data-testid="`btn-order-detail-${ord.id}`"
                @click="detailOrder = ord"
              >
                {{ ord.code }}
              </button>
            </td>
            <td>S&amp;P 分销台</td>
            <td>
              <div class="actions" style="gap: 6px">
                <strong>{{ ord.productName }}</strong>
                <span v-if="ord.settlementType" class="badge" :class="ord.settlementType === 'Physical' ? 'teal' : 'indigo'">
                  {{ ord.settlementType === 'Physical' ? '实物交割' : '现金交割' }}
                </span>
              </div>
              <div class="mono hint">
                <template v-if="ord.quantityMode === 'shares_per_day' && ord.sharesPerDay">
                  {{ ord.sharesPerDay.toLocaleString() }} 股/日 · 最大 {{ (ord.maxNotional || ord.notional).toLocaleString() }} {{ ord.currency }}
                </template>
                <template v-else-if="ord.quantityMode === 'total_shares' && ord.totalShares">
                  {{ ord.totalShares.toLocaleString() }} 股 · 等效 {{ ord.notional.toLocaleString() }} {{ ord.currency }}
                </template>
                <template v-else>
                  {{ ord.notional.toLocaleString() }} {{ ord.currency }}
                </template>
              </div>
              <div class="hint">
                {{ execLabel(ord) }}
                <template v-if="ord.orderType === 'LIMIT_PRICE' && ord.limitPrice">
                  · {{ ord.limitUnderlying }}@{{ ord.limitPrice }} {{ ord.limitCurrency || ord.currency }}
                </template>
              </div>
            </td>
            <td class="mono teal"><strong>{{ ord.nakedPrice }}%</strong></td>
            <td><span class="badge" :class="orderClass(ord.status)">{{ orderLabel(ord.status) }}</span></td>
            <td>
              <div class="actions">
                <button
                  class="ghost btn-sm"
                  type="button"
                  :data-testid="`btn-view-order-${ord.id}`"
                  @click="detailOrder = ord"
                >
                  {{ ord.status === 'confirmed' ? '定盘 / 出 Final TS' : '流程 / 详情' }}
                </button>
                <template v-if="ord.status === 'pending_last_look' && auth.can('order:last_look')">
                  <button
                    class="teal-btn btn-sm"
                    type="button"
                    data-testid="btn-lastlook-confirm"
                    @click="doLastLook(ord.id, 'confirm')"
                  >
                    确认成交
                  </button>
                  <el-input v-model.number="repriceInputs[ord.id]" type="number" step="0.1" size="small" style="width: 92px" placeholder="重报价" />
                  <button class="ghost btn-sm" type="button" @click="doLastLook(ord.id, 'reprice')">重报</button>
                  <button class="ghost danger btn-sm" type="button" @click="doLastLook(ord.id, 'decline')">拒单</button>
                </template>
                <template v-else-if="(ord.status === 'confirmed' || ord.status === 'ts_confirmed') && !ord.isSplitParent && auth.can('order:settle')">
                  <el-input v-model="isinInputs[ord.id]" size="small" placeholder="ISIN (如 XS29...)" style="width: 155px" />
                  <button
                    class="solid btn-sm"
                    type="button"
                    data-testid="btn-issuer-settle"
                    @click="issueNote(ord.id)"
                  >
                    分配 ISIN 并起息
                  </button>
                </template>
              </div>
              <div v-if="ord.isin" class="mono hint" style="margin-top: 3px">{{ ord.isin }}</div>
            </td>
          </tr>
          <tr v-if="!filteredOrders.length">
            <td colspan="7" class="empty">本行暂无符合条件的订单</td>
          </tr>
        </tbody>
      </table>
    </div>

    <OrderDetailDrawer :order="detailOrder" @close="detailOrder = null" />
    <ExportTemplateModal
      v-model:open="exportModalOpen"
      module="order"
      :selected-ids="selectedOrderIds"
      :filters="orderExportFilters"
      :total-filtered-count="filteredOrders.length"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watchEffect} from 'vue';
import {ElMessage} from 'element-plus';
import OrderDetailDrawer from '@/components/OrderDetailDrawer.vue';
import ExportTemplateModal from '@/components/ExportTemplateModal.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import ActionIcon from '@/components/ActionIcon.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';
import {getOrderExecutionLabel, getOrderStatusMeta, type OrderStatus, type TradeOrder} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const saas = useSaasStore();
const keyword = ref('');
const statusFilter = ref('all');
const selectedOrderIds = ref<string[]>([]);
const exportModalOpen = ref(false);
const detailOrder = ref<TradeOrder | null>(null);
const repriceInputs = reactive<Record<string, number>>({});
const isinInputs = reactive<Record<string, string>>({});

const issuerOrderMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '本行全部订单', value: saas.visibleOrders.length, tone: 'neutral'},
  {
    key: 'pending_last_look',
    label: '待 Last Look',
    value: saas.visibleOrders.filter((o) => o.status === 'pending_last_look').length,
    tone: 'amber',
    hint: '可确认成交、重报或拒单',
  },
  {
    key: 'post_trade',
    label: '待定盘 / TS / 起息',
    value: saas.visibleOrders.filter((o) => (o.status === 'confirmed' || o.status === 'ts_confirmed') && !o.isSplitParent).length,
    tone: 'indigo',
    hint: '录入定盘价、出 Final TS 与配发 ISIN',
  },
  {
    key: 'settled',
    label: '已起息入存续',
    value: saas.visibleOrders.filter((o) => o.status === 'settled').length,
    tone: 'teal',
    hint: '同步转入计算代理人台账',
  },
]);

const filteredOrders = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return saas.visibleOrders.filter((o) => {
    if (statusFilter.value === 'pending_last_look' && o.status !== 'pending_last_look') return false;
    if (statusFilter.value === 'post_trade' && !((o.status === 'confirmed' || o.status === 'ts_confirmed') && !o.isSplitParent)) return false;
    if (statusFilter.value === 'settled' && o.status !== 'settled') return false;
    if (!kw) return true;
    return [o.code, o.productName, o.productCode, o.terms?.underlying || '', o.isin || '']
      .join(' ')
      .toLowerCase()
      .includes(kw);
  });
});

const orderExportFilters = computed(() => ({
  keyword: keyword.value.trim() || undefined,
}));

const allOrdersSelected = computed(
  () => filteredOrders.value.length > 0 && filteredOrders.value.every((o) => selectedOrderIds.value.includes(o.id)),
);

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

watchEffect(() => {
  for (const o of saas.visibleOrders) {
    if (repriceInputs[o.id] == null) repriceInputs[o.id] = o.clientPrice || o.nakedPrice;
    if (isinInputs[o.id] == null) isinInputs[o.id] = o.isin || `XS2900${o.code.slice(-4)}88`;
  }
});

async function doLastLook(id: string, action: 'confirm' | 'reprice' | 'decline') {
  try {
    await saas.lastLookOrder(id, action, repriceInputs[id]);
    ElMessage.success(action === 'confirm' ? '已确认成交' : action === 'reprice' ? '已重报价格给买方确认' : '已拒绝订单');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

async function issueNote(id: string) {
  try {
    await saas.assignIsinAndSettle(id, isinInputs[id] || '', '');
    ElMessage.success('已配发 ISIN 并转入计算代理人存续');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '起息失败');
  }
}

function execLabel(ord: TradeOrder) {
  return getOrderExecutionLabel(ord.orderType);
}

function orderLabel(s: OrderStatus) {
  return getOrderStatusMeta(s).label;
}

function orderClass(s: OrderStatus) {
  return getOrderStatusMeta(s).badgeClass;
}
</script>
