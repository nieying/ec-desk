<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>全平台订单、风控与托管结算</h1>
        <p>支持录入外部谈妥与已发行二级再卖订单；点击任意订单可查看完整下单参数与产品条款，跟踪审批与 Last Look 并一键起息入存续。</p>
      </div>
      <div class="actions" style="flex-wrap: wrap">
        <el-input
          v-model="keyword"
          clearable
          placeholder="搜索订单号 / 标的 / 买方 / 客户…"
          style="width: 215px"
        />
        <el-select v-model="statusFilter" clearable placeholder="按状态筛选" style="width: 195px">
          <el-option label="待审批 / Last Look（组合）" value="in_flight" />
          <el-option label="待内部审批" value="pending_approval" />
          <el-option label="委托执行 / Last Look" value="pending_last_look" />
          <el-option label="待定盘 / TS / 托管（组合）" value="post_trade" />
          <el-option label="已成交 · 待定盘与 TS" value="confirmed" />
          <el-option label="Final TS 已确认 · 待托管" value="ts_confirmed" />
          <el-option label="已起息入存续" value="settled" />
          <el-option label="已撤单 / 否决 / 拒单" value="cancelled" />
        </el-select>
        <button
          class="ghost"
          type="button"
          data-testid="btn-desk-orders-export"
          @click="exportModalOpen = true"
        >
          <ActionIcon name="download" />
          <span>自定义导出{{ selectedOrderIds.length ? ` (${selectedOrderIds.length})` : '' }}</span>
        </button>
        <button
          v-if="auth.can('order:offline_create')"
          class="solid"
          type="button"
          data-testid="btn-open-offline-order"
          @click="openDrawer"
        >
          <ActionIcon name="plus" />
          <span>录入外部 / 二级再卖订单</span>
        </button>
      </div>
    </div>

    <MetricStrip
      :items="deskOrderMetrics"
      :active-key="deskOrderMetricKey"
      @select="onDeskOrderMetricSelect"
    />

    <TableSkeleton v-if="loadingOrders && !filteredOrders.length" mode="table" :rows="6" :cols="6" />
    <div v-else class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th style="width: 34px">
              <input type="checkbox" :checked="allOrdersSelected" @change="toggleSelectAllOrders" />
            </th>
            <th>订单 / 来源</th>
            <th>买方 & 终端客户</th>
            <th>发行商 & 托管行</th>
            <th>产品、执行与规模</th>
            <th>{{ canViewInternal ? '内部裸价 / UF / 对客价' : '对客价（内部价已隔离）' }}</th>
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
              <strong>{{ ord.buyerOrgName }}</strong>
              <div class="hint">{{ ord.endClientName }}</div>
            </td>
            <td>
              <div :title="saas.orgFullName(ord.issuerOrgId, ord.issuerName)">{{ saas.issuerLabel(ord.issuerOrgId, ord.issuerName) }}</div>
              <div class="hint" :title="saas.orgFullName(ord.custodianOrgId, ord.custodianName)">{{ saas.custodianLabel(ord.custodianOrgId, ord.custodianName) }}</div>
              <div v-if="ord.contractName" style="margin-top: 3px">
                <span class="badge" :class="ord.contractMode === 'own' ? 'indigo' : 'teal'">
                  {{ ord.contractMode === 'own' ? '自有' : '平台' }} · {{ ord.contractName }}
                </span>
              </div>
            </td>
            <td>
              <div class="actions" style="gap: 6px">
                <strong>{{ ord.productName }}</strong>
                <span v-if="ord.settlementType" class="badge" :class="ord.settlementType === 'Physical' ? 'teal' : 'indigo'">
                  {{ ord.settlementType === 'Physical' ? '实物交割' : '现金交割' }}
                </span>
              </div>
              <div class="hint">
                {{ ord.terms.underlying || '-' }} · {{ ord.terms.tenor || '-' }}m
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
                · {{ execLabel(ord) }}
                <template v-if="ord.orderType === 'LIMIT_PRICE' && ord.limitPrice">
                  ({{ ord.limitUnderlying }}@{{ ord.limitPrice }} {{ ord.limitCurrency || ord.currency }})
                </template>
              </div>
            </td>
            <td class="mono">
              <template v-if="canViewInternal">
                裸 {{ ord.nakedPrice }}% · UF {{ ord.uf }}% · <strong class="teal">客 {{ ord.clientPrice }}%</strong>
              </template>
              <strong v-else class="teal">客 {{ ord.clientPrice }}%</strong>
            </td>
            <td>
              <span class="badge" :class="orderClass(ord.status)">
                {{ orderLabel(ord.status) }}
              </span>
              <div
                v-if="(ord.status === 'confirmed' || ord.status === 'ts_confirmed') && !ord.isSplitParent"
                class="hint"
                style="margin-top: 3px"
              >
                {{ getCustodianStatusLabel(ord.custodianStatus) }}
              </div>
              <div v-if="ord.riskBlockedReason" class="hint danger">{{ ord.riskBlockedReason }}</div>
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
                <button
                  v-if="ord.status === 'pending_approval' && auth.can('order:approve')"
                  class="ghost btn-sm"
                  type="button"
                  @click="approveOrder(ord.id)"
                >
                  代确认风控通过
                </button>
                <button
                  v-else-if="saas.backend.demoFeatures && (ord.status === 'confirmed' || ord.status === 'ts_confirmed') && !ord.isSplitParent && auth.can('order:settle')"
                  class="teal-btn btn-sm"
                  type="button"
                  data-testid="btn-settle-order"
                  @click="settleOrder(ord.id)"
                >
                  {{ ord.direction === 'unwind' ? '演示平仓交割' : '演示起息' }}
                </button>
              </div>
              <div v-if="ord.isin" class="mono hint" style="margin-top: 3px">{{ ord.isin }}</div>
            </td>
          </tr>
          <tr v-if="!filteredOrders.length && !loadingOrders">
            <td colspan="7" class="empty">暂无符合条件的订单</td>
          </tr>
        </tbody>
      </table>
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

    <!-- 录入外部谈妥 / 二级再卖订单抽屉 -->
    <div v-if="drawerOpen" class="sheet-backdrop" @click="drawerOpen = false"></div>
    <aside v-if="drawerOpen" class="sheet sheet-wide" data-testid="offline-order-drawer">
      <div class="row-top" style="margin-bottom: 6px">
        <div>
          <h2 style="margin: 0">录入外部谈妥 / 二级再卖订单</h2>
          <p class="hint" style="margin: 4px 0 0">线下电话/邮件谈妥或已发行二级再卖的订单可在此录入完整产品条款与下单执行参数并直接锁定成交。</p>
        </div>
        <button class="ghost btn-sm" type="button" @click="drawerOpen = false">取消</button>
      </div>

      <!-- ① 对手方、通道与交收 -->
      <section class="detail-section">
        <h3>1. 订单来源、交易对手与交收通道</h3>
        <div class="form-grid-2">
          <label class="field">
            <span>订单来源</span>
            <el-select v-model="form.source" style="width: 100%">
              <el-option label="外面电话/邮件已经谈妥 (external)" value="external" />
              <el-option label="已发行票据二级再卖出 (secondary)" value="secondary" />
            </el-select>
          </label>
          <label class="field">
            <span>买方机构</span>
            <el-select v-model="form.buyerOrgId" filterable style="width: 100%" @change="syncBuyerClient">
              <el-option v-for="b in saas.buyerOrgs" :key="b.id" :label="b.name" :value="b.id" />
            </el-select>
          </label>
          <label class="field">
            <span>终端客户（选填，可先录单后分配）</span>
            <el-select v-model="form.endClientId" clearable style="width: 100%" placeholder="暂不指定客户（后续补充）" @change="syncClientCustodian">
              <el-option v-for="c in clientsForBuyer" :key="c.id" :label="c.name" :value="c.id" />
            </el-select>
          </label>
          <label class="field">
            <span>出票发行商</span>
            <el-select v-model="form.issuerOrgId" filterable style="width: 100%" @change="syncMatchingContract">
              <el-option v-for="i in saas.issuerOrgs" :key="i.id" :label="saas.orgLabel(i)" :value="i.id" />
            </el-select>
          </label>
          <label class="field">
            <span>关联签约通道（选填）</span>
            <el-select v-model="form.contractId" clearable style="width: 100%" placeholder="自动匹配或留空">
              <el-option
                v-for="ctr in matchingContracts"
                :key="ctr.id"
                :label="`${ctr.mode === 'own' ? '自有' : '平台'} · ${ctr.name} (${ctr.defaultUfBps} bps)`"
                :value="ctr.id"
              />
            </el-select>
          </label>
          <label class="field">
            <span>交收托管行</span>
            <el-select v-model="form.custodianOrgId" clearable filterable style="width: 100%" placeholder="默认按客户托管行或首位托管行">
              <el-option v-for="c in saas.custodianOrgs" :key="c.id" :label="saas.orgLabel(c)" :value="c.id" />
            </el-select>
          </label>
        </div>
      </section>

      <!-- ② 产品定义与动态条款参数 -->
      <section class="detail-section">
        <div class="row-top" style="margin-bottom: 8px">
          <h3 style="margin: 0">2. 产品类型与产品条款参数</h3>
          <span v-if="selectedProduct" class="badge teal">{{ selectedProduct.category }}</span>
        </div>

        <div class="form-grid-2">
          <label class="field">
            <span>选择产品类型</span>
            <el-select
              v-model="form.productId"
              filterable
              style="width: 100%"
              data-testid="offline-product-select"
              @change="onProductChange"
            >
              <el-option
                v-for="p in catalog.products"
                :key="p.id"
                :label="`${p.name} (${p.code})`"
                :value="p.id"
              />
            </el-select>
          </label>
          <label class="field">
            <span>成交定价 / 求解基准项</span>
            <el-select v-model="form.solveKey" style="width: 100%">
              <el-option
                v-for="sp in solveParamOptions"
                :key="sp.key"
                :label="`${getParamDisplayTitle(sp.key, sp)}${sp.suffix ? ` (${sp.suffix})` : ''}`"
                :value="sp.key"
              />
            </el-select>
          </label>
        </div>

        <div v-if="visibleCommonParams.length" class="form-grid-2" style="margin-top: 6px" data-testid="offline-terms-core">
          <QuoteField
            v-for="param in visibleCommonParams"
            :key="param.id"
            :param="param"
            :label="paramLabel(param)"
            :placeholder="param.key === 'underlying' ? '如 NVDA.US, AAPL.US' : '请输入或选择'"
            :hint="paramState(param).hint || ''"
            :disabled="false"
            :required="paramState(param).required"
            v-model="offlineTerms[param.key]"
            v-model:bool="offlineBoolTerms[param.key]"
          />
        </div>

        <details v-if="visibleAdvancedParams.length" class="advanced-block" style="margin-top: 8px">
          <summary>进阶产品条款参数（{{ visibleAdvancedParams.length }}）</summary>
          <div class="form-grid-2">
            <QuoteField
              v-for="param in visibleAdvancedParams"
              :key="param.id"
              :param="param"
              :label="paramLabel(param)"
              placeholder="选填"
              :hint="paramState(param).hint || ''"
              :disabled="false"
              :required="false"
              v-model="offlineTerms[param.key]"
              v-model:bool="offlineBoolTerms[param.key]"
            />
          </div>
        </details>
      </section>

      <!-- ③ 下单执行参数、规模与价格 -->
      <section class="detail-section">
        <h3>3. 下单执行方式、规模与成交定价</h3>
        <div class="form-grid-2">
          <label class="field">
            <span>下单币种</span>
            <el-select v-model="form.currency" style="width: 100%">
              <el-option v-for="ccy in ORDER_CURRENCIES" :key="ccy" :label="ccy" :value="ccy" />
            </el-select>
          </label>
          <label class="field">
            <span>下单方式（按挂钩标的交易所动态适配）</span>
            <el-select v-model="form.orderType" style="width: 100%">
              <el-option
                v-for="opt in offlineOrderTypes.options"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
                :disabled="!opt.supported"
              />
            </el-select>
          </label>
        </div>

        <div v-if="form.orderType === 'LIMIT_PRICE'" class="form-grid-2">
          <label class="field">
            <span>限价标的</span>
            <el-select v-model="form.limitUnderlying" style="width: 100%">
              <el-option v-for="u in offlineOrderTypes.underlyings" :key="u.code" :label="u.code" :value="u.code" />
            </el-select>
          </label>
          <label class="field"><span>限价价格</span><el-input v-model.number="form.limitPrice" type="number" step="0.1" /></label>
        </div>

        <div v-if="isSettlementSelectableProduct(currentProductCode)" class="form-grid-2">
          <label class="field">
            <span>交割类型</span>
            <el-select v-model="form.settlementType" style="width: 100%">
              <el-option label="实物交割 (Physical)" value="Physical" />
              <el-option label="现金交割 (Cash)" value="Cash" />
            </el-select>
          </label>
          <label v-if="form.settlementType === 'Physical'" class="field">
            <span>{{ currentProductCode.toUpperCase() === 'VAN' ? '总接股数 (股)' : '每日接股数 (股/日)' }}</span>
            <el-input v-model.number="form.physicalShares" type="number" />
          </label>
        </div>

        <div class="form-grid-2">
          <label v-if="!(isSettlementSelectableProduct(currentProductCode) && form.settlementType === 'Physical')" class="field">
            <span>名义本金（{{ form.currency }}）</span>
            <el-input v-model.number="form.notional" type="number" step="50000" />
          </label>
          <label v-if="!isSettlementSelectableProduct(currentProductCode)" class="field">
            <span>单张面额（选填，须整除本金）</span>
            <el-input v-model.number="form.denomination" type="number" step="10000" placeholder="如 100000" />
          </label>
          <label class="field"><span>内部裸价 ({{ solveSuffix }})</span><el-input v-model.number="form.nakedPrice" type="number" step="0.1" /></label>
          <label class="field"><span>渠道 UF (%)</span><el-input v-model.number="form.uf" type="number" step="0.1" /></label>
          <label class="field">
            <span>测算对客价（裸价 + UF）</span>
            <el-input :model-value="`${computedClientPrice}${solveSuffix}`" disabled />
          </label>
          <label class="field">
            <span>{{ form.source === 'secondary' ? '存量 ISIN（二级再卖建议必填）' : 'ISIN 编码（选填）' }}</span>
            <el-input v-model="form.isin" placeholder="如 XS2912345678" />
          </label>
          <label class="field">
            <span>Valoren（选填）</span>
            <el-input v-model="form.valoren" placeholder="如 13456789" />
          </label>
        </div>
      </section>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="drawerOpen = false">取消</button>
        <button class="solid" type="button" data-testid="btn-save-offline-order" @click="saveExternal">保存订单</button>
      </div>
    </aside>

    <!-- 订单完整详情抽屉 -->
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
import {
  evaluateParamState,
  getAvailableOrderTypesForUnderlyings,
  getCustodianStatusLabel,
  getOrderExecutionLabel,
  getOrderStatusMeta,
  isSettlementSelectableProduct,
  ORDER_CURRENCIES,
  round2,
  type OrderExecutionType,
  type OrderSource,
  type OrderStatus,
  type ParamAtom,
  type SettlementType,
  type TradeOrder,
} from '@ec-desk/shared';
import {api, type OrderListStats} from '@/api/client';
import OrderDetailDrawer from '@/components/OrderDetailDrawer.vue';
import ExportTemplateModal from '@/components/ExportTemplateModal.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import ActionIcon from '@/components/ActionIcon.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';
import QuoteField from '@/components/QuoteField.vue';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';
import {getParamDisplayTitle} from '@/utils/formatTerms';

const auth = useAuthStore();
const saas = useSaasStore();
const catalog = useCatalog();
const canViewInternal = computed(() => Boolean(auth.user?.canViewInternalPrice));

const keyword = ref('');
const statusFilter = ref('');
const selectedOrderIds = ref<string[]>([]);
const exportModalOpen = ref(false);
const drawerOpen = ref(false);
const detailOrder = ref<TradeOrder | null>(null);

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

const form = reactive({
  source: 'external' as OrderSource,
  buyerOrgId: 'org-eam-1',
  endClientId: 'ec-1',
  custodianOrgId: '',
  contractId: '',
  issuerOrgId: 'org-jpm',
  productId: '',
  solveKey: 'notePrice',
  currency: 'USD',
  orderType: 'MARKET_PRICE' as OrderExecutionType,
  limitUnderlying: 'NVDA.US',
  limitPrice: 138,
  settlementType: 'Physical' as SettlementType,
  physicalShares: 500,
  notional: 500_000,
  denomination: undefined as number | undefined,
  nakedPrice: 97.8,
  uf: 1.2,
  isin: '',
  valoren: '',
});

const offlineTerms = reactive<Record<string, string>>({});
const offlineBoolTerms = reactive<Record<string, boolean>>({});

const selectedProduct = computed(
  () => catalog.products.find((p) => p.id === form.productId) ?? catalog.products[0],
);
const currentProductCode = computed(() => selectedProduct.value?.code || 'FCN');

const productParams = computed<ParamAtom[]>(() => {
  const prod = selectedProduct.value;
  if (!prod) return [];
  return prod.paramIds
    .map((id) => catalog.params.find((p) => p.id === id))
    .filter((p): p is ParamAtom => Boolean(p));
});

const solveParamOptions = computed<ParamAtom[]>(() => {
  const prod = selectedProduct.value;
  if (!prod) return [];
  const list = productParams.value.filter((p) => prod.quote.solveFor.includes(p.id));
  if (list.length) return list;
  const fallback = catalog.params.find((p) => p.key === 'notePrice');
  return fallback ? [fallback] : [];
});

const solveSuffix = computed(() => {
  const atom = catalog.params.find((p) => p.key === form.solveKey);
  return atom?.suffix || '%';
});

const excludedTermKeys = new Set([
  'uf',
  'userUf',
  'grossMargin',
  'nakedNotePrice',
  'currency',
  'size',
  'denomination',
  'sharesPerDay',
  'isin',
  'valoren',
  'issuerQuoteId',
]);

const visibleCommonParams = computed(() => {
  const prod = selectedProduct.value;
  if (!prod) return [];
  const coreIds = new Set([...prod.quote.common, ...prod.quote.solveFor]);
  return productParams.value.filter(
    (p) => coreIds.has(p.id) && !excludedTermKeys.has(p.key) && paramState(p).visible,
  );
});

const visibleAdvancedParams = computed(() => {
  const prod = selectedProduct.value;
  if (!prod) return [];
  const coreIds = new Set([...prod.quote.common, ...prod.quote.solveFor]);
  return productParams.value.filter(
    (p) => !coreIds.has(p.id) && !excludedTermKeys.has(p.key) && paramState(p).visible,
  );
});

function paramLabel(param: ParamAtom) {
  const title = getParamDisplayTitle(param.key, param);
  return param.suffix ? `${title} (${param.suffix})` : title;
}

function paramState(param: ParamAtom) {
  return evaluateParamState(param.key, offlineTerms, false);
}

function hydrateTermsForProduct() {
  const prod = selectedProduct.value;
  if (!prod) return;
  for (const k of Object.keys(offlineTerms)) delete offlineTerms[k];
  for (const k of Object.keys(offlineBoolTerms)) delete offlineBoolTerms[k];

  for (const atom of productParams.value) {
    if (atom.valueType === 'boolean') {
      const def = atom.defaultValue === 'yes';
      offlineBoolTerms[atom.key] = def;
      offlineTerms[atom.key] = def ? 'yes' : 'no';
    } else if (atom.key === 'underlying') {
      offlineTerms[atom.key] = 'NVDA.US, AAPL.US';
    } else if (atom.defaultValue) {
      offlineTerms[atom.key] = atom.defaultValue;
    } else if (atom.options.length) {
      offlineTerms[atom.key] = atom.options[0].value;
    } else {
      offlineTerms[atom.key] = '';
    }
  }
  const firstSolve = solveParamOptions.value[0];
  form.solveKey = firstSolve?.key || 'notePrice';
  if (offlineTerms.currency && ORDER_CURRENCIES.includes(offlineTerms.currency as (typeof ORDER_CURRENCIES)[number])) {
    form.currency = offlineTerms.currency;
  }
}

watch(
  offlineBoolTerms,
  (map) => {
    for (const [k, v] of Object.entries(map)) {
      offlineTerms[k] = v ? 'yes' : 'no';
    }
  },
  {deep: true},
);

const currentUnderlying = computed(() => (offlineTerms.underlying || 'NVDA.US').trim());
const offlineOrderTypes = computed(() => getAvailableOrderTypesForUnderlyings(currentUnderlying.value));

watch(
  offlineOrderTypes,
  (meta) => {
    if (!meta.options.some((o) => o.value === form.orderType && o.supported)) {
      form.orderType = meta.defaultOrderType;
    }
    if (!meta.underlyings.some((u) => u.code === form.limitUnderlying)) {
      form.limitUnderlying = meta.underlyings[0]?.code || '';
    }
  },
  {immediate: true},
);

const filteredOrders = computed(() => pagedOrders.value);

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
    pagedOrders.value = saas.orders;
    serverTotal.value = saas.orders.length;
  } finally {
    if (request === orderRequestVersion) loadingOrders.value = false;
  }
}

function resetPageAndFetch() {
  page.value = 1;
  void fetchOrderPage();
}

const deskOrderMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全平台订单', value: serverStats.total, tone: 'neutral', hint: '含询价、拼单、线下与二级再卖订单'},
  {
    key: 'in_flight',
    label: '待审批 / Last Look',
    value: serverStats.pendingFlow,
    tone: 'amber',
    hint: '点击筛选审批与 Last Look 流转中的订单',
  },
  {
    key: 'post_trade',
    label: '待定盘 / TS / 托管',
    value: serverStats.readyFixing,
    tone: 'indigo',
    hint: '点击筛选待定盘、Final TS 确认与托管交割的订单',
  },
  {
    key: 'settled',
    label: '已起息入存续',
    value: serverStats.settled,
    tone: 'teal',
    hint: '点击筛选已起息并进入存续观察引擎的订单',
  },
]);

const deskOrderMetricKey = computed(() => statusFilter.value || 'all');

function onDeskOrderMetricSelect(key: string) {
  statusFilter.value = key === 'all' ? '' : key;
  resetPageAndFetch();
}

const orderExportFilters = computed(() => ({
  keyword: keyword.value.trim() || undefined,
  status: statusFilter.value || undefined,
}));

watch(statusFilter, () => resetPageAndFetch());
watch(keyword, () => {
  if (keywordDebounceTimer) clearTimeout(keywordDebounceTimer);
  keywordDebounceTimer = setTimeout(() => resetPageAndFetch(), 300);
});
onMounted(() => {
  void fetchOrderPage();
});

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

const clientsForBuyer = computed(() =>
  saas.endClients.filter((c) => c.buyerOrgId === form.buyerOrgId),
);

const matchingContracts = computed(() =>
  saas.contracts.filter(
    (c) =>
      c.orgId === form.buyerOrgId &&
      c.status === 'active' &&
      (c.issuerOrgId === form.issuerOrgId || c.issuerOrgIds.includes(form.issuerOrgId)),
  ),
);

const computedClientPrice = computed(() => round2((form.nakedPrice || 0) + (form.uf || 0)));

function syncClientCustodian() {
  const client = clientsForBuyer.value.find((c) => c.id === form.endClientId);
  if (client?.custodianOrgId) {
    form.custodianOrgId = client.custodianOrgId;
  }
}

function syncMatchingContract() {
  const first = matchingContracts.value[0];
  form.contractId = first?.id || '';
  if (first && !form.endClientId && first.custodianOrgIds[0]) {
    form.custodianOrgId = first.custodianOrgIds[0];
  }
}

function syncBuyerClient() {
  const first = clientsForBuyer.value[0];
  form.endClientId = first?.id || '';
  syncClientCustodian();
  syncMatchingContract();
}

function onProductChange() {
  hydrateTermsForProduct();
}

function openDrawer() {
  form.buyerOrgId = saas.buyerOrgs[0]?.id || 'org-eam-1';
  form.issuerOrgId = saas.issuerOrgs[0]?.id || 'org-jpm';
  form.productId = catalog.products[0]?.id || '';
  form.isin = '';
  form.valoren = '';
  form.denomination = undefined;
  hydrateTermsForProduct();
  syncBuyerClient();
  drawerOpen.value = true;
}

async function approveOrder(id: string) {
  try {
    await saas.approveOrder(id, true);
    ElMessage.success('风控已放行，订单进入发行商 Last Look');
    await fetchOrderPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '风控放行失败');
  }
}

async function settleOrder(id: string) {
  try {
    await saas.assignIsinAndSettle(id, '', '');
    ElMessage.success('演示交割完成');
    await fetchOrderPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '起息失败');
  }
}

async function saveExternal() {
  try {
    const prod = selectedProduct.value;
    const productCode = (prod?.code || 'FCN').toUpperCase();
    const productName = prod?.name || productCode;
    const isPhys = isSettlementSelectableProduct(productCode) && form.settlementType === 'Physical';
    const isVan = productCode === 'VAN';

    const termsPayload: Record<string, string> = {};
    for (const [k, v] of Object.entries(offlineTerms)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        termsPayload[k] = String(v).trim();
      }
    }
    termsPayload.currency = form.currency;

    await saas.createOfflineOrSecondaryOrder({
      source: form.source,
      buyerOrgId: form.buyerOrgId,
      endClientId: form.endClientId || undefined,
      custodianOrgId: form.custodianOrgId || undefined,
      contractId: form.contractId || undefined,
      issuerOrgId: form.issuerOrgId,
      productCode,
      productName,
      solveKey: form.solveKey,
      currency: form.currency,
      notional: form.notional,
      denomination: form.denomination && form.denomination > 0 ? form.denomination : undefined,
      orderType: form.orderType,
      limitUnderlying: form.orderType === 'LIMIT_PRICE' ? form.limitUnderlying : undefined,
      limitPrice: form.orderType === 'LIMIT_PRICE' ? form.limitPrice : undefined,
      settlementType: isSettlementSelectableProduct(productCode) ? form.settlementType : undefined,
      sharesPerDay: isPhys && !isVan ? form.physicalShares : undefined,
      totalShares: isPhys && isVan ? form.physicalShares : undefined,
      clientPrice: computedClientPrice.value,
      nakedPrice: form.nakedPrice,
      uf: form.uf,
      isin: form.isin || undefined,
      valoren: form.valoren || undefined,
      underlying: termsPayload.underlying || 'NVDA.US',
      tenor: termsPayload.tenor || '6',
      terms: termsPayload,
    });
    ElMessage.success('订单及完整产品条款已录入并完成确认');
    drawerOpen.value = false;
    await fetchOrderPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '录单失败');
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
    marketplace: 'Tap-on 拼单',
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
