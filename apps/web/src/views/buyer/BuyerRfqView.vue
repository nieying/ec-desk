<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>买方询价工作台</h1>
        <p>选择终端客户与产品，只留一个求解项发给分销台。分销台释放报价后，这里仅展示对客价。</p>
      </div>
    </div>

    <div class="split-workbench wide-left">
      <!-- 左侧：动态询价单（与产品中心联动） -->
      <section class="card-panel">
        <div class="panel-head">
          <h2 class="panel-title">新建询价</h2>
          <span class="badge teal">{{ currentProduct?.category || 'Notes' }}</span>
        </div>

        <div class="form-grid-2">
          <label class="field">
            <span>终端客户（End Client）</span>
            <el-select v-model="endClientId" placeholder="选择终端客户" style="width: 100%">
              <el-option
                v-for="c in saas.visibleEndClients"
                :key="c.id"
                :label="`${c.name} (${c.riskLevel})`"
                :value="c.id"
              />
            </el-select>
          </label>
          <label class="field">
            <span>产品类型</span>
            <el-select v-model="productId" style="width: 100%">
              <el-option v-for="p in allowedProducts" :key="p.id" :label="`${p.name} (${p.code})`" :value="p.id" />
            </el-select>
          </label>
        </div>

        <div class="form-grid-2">
          <label class="field">
            <span>{{ isOtcAccrual ? '每日股数 / 名义规模' : '名义本金' }}</span>
            <el-input v-model.number="notional" type="number" />
          </label>
          <div class="field">
            <span>向发行商披露客户名</span>
            <el-switch v-model="discloseEndClient" active-text="披露" inactive-text="匿名(默认)" />
          </div>
        </div>

        <div class="field" style="margin-top: 4px">
          <span>求解项（一条条款只求解一个数）</span>
          <div class="solve-row" style="margin: 0">
            <button
              v-for="param in solveParams"
              :key="param.id"
              type="button"
              :class="{on: solveKey === param.key}"
              @click="solveKey = param.key"
            >
              {{ param.title }}
            </button>
          </div>
        </div>

        <div class="form-grid-2" style="margin-top: 10px">
          <QuoteField
            v-for="param in visibleCommonParams"
            :key="param.id"
            :param="param"
            :label="labelOf(param)"
            :placeholder="param.key === solveKey ? '待发行商报价' : ''"
            :hint="paramHint(param)"
            :disabled="param.key === solveKey"
            :required="param.key !== solveKey && stateOf(param).required"
            v-model="terms[param.key]"
            v-model:bool="boolTerms[param.key]"
          />
        </div>

        <details v-if="visibleAdvancedParams.length" class="advanced-block">
          <summary>进阶条款 ({{ visibleAdvancedParams.length }})</summary>
          <div class="form-grid-2">
            <QuoteField
              v-for="param in visibleAdvancedParams"
              :key="param.id"
              :param="param"
              :label="labelOf(param)"
              :placeholder="param.key === solveKey ? '待发行商报价' : ''"
              :hint="paramHint(param)"
              :disabled="param.key === solveKey"
              :required="false"
              v-model="terms[param.key]"
              v-model:bool="boolTerms[param.key]"
            />
          </div>
        </details>

        <div class="actions" style="margin-top: 14px; justify-content: flex-end">
          <button class="solid" type="button" data-testid="submit-rfq" @click="submitRfq">提交询价至分销台</button>
        </div>
      </section>

      <!-- 右侧：我的询价单 & 每日报价板 -->
      <section class="card-panel">
        <div class="sub-tabs">
          <button type="button" :class="{on: rightTab === 'rfqs'}" @click="rightTab = 'rfqs'">
            我的询价 ({{ saas.visibleRfqs.length }})
          </button>
          <button type="button" :class="{on: rightTab === 'daily'}" @click="rightTab = 'daily'">
            晨间每日报价板 ({{ publishedDaily.length }})
          </button>
        </div>

        <div v-if="rightTab === 'rfqs'" class="list-stack">
          <div v-for="rfq in saas.visibleRfqs" :key="rfq.id" class="row-card">
            <div class="row-top">
              <div>
                <span class="mono">{{ rfq.code }}</span> · <strong>{{ rfq.productName }}</strong>
                <div class="hint">客户：{{ rfq.endClientName }} · 规模 {{ rfq.notional.toLocaleString() }} {{ rfq.currency }}</div>
              </div>
              <span class="badge" :class="statusClass(rfq.status)">{{ statusLabel(rfq.status) }}</span>
            </div>

            <div class="chips" style="margin: 8px 0">
              <span class="chip">标的 {{ rfq.terms.underlying || '-' }}</span>
              <span class="chip">期限 {{ rfq.terms.tenor || '-' }}m</span>
              <span v-if="rfq.terms.strike && rfq.solveKey !== 'strike'" class="chip">执行价 {{ rfq.terms.strike }}%</span>
              <span v-if="rfq.terms.ko" class="chip">敲出 {{ rfq.terms.ko }}%</span>
              <span v-if="rfq.terms.kiType && rfq.terms.kiType !== 'NONE'" class="chip">{{ rfq.terms.kiType }} {{ rfq.terms.ki }}%</span>
              <span class="chip custom">求解：{{ rfq.solveTitle }}</span>
            </div>

            <!-- 买方仅见已释放的唯一对客价，绝不渲染内部裸价/UF -->
            <div v-if="rfq.issuerQuotes.length" class="price-box">
              <div class="metric">
                <small>释放发行商</small>
                <strong>{{ rfq.issuerQuotes[0].issuerName }}</strong>
              </div>
              <div class="metric">
                <small>对客报价（{{ rfq.solveTitle }}）</small>
                <strong class="teal">{{ rfq.issuerQuotes[0].clientPrice }}{{ rfq.solveSuffix }}</strong>
              </div>
              <div class="metric">
                <small>有效期至</small>
                <strong>{{ rfq.issuerQuotes[0].validUntil || '18:00' }}</strong>
              </div>
            </div>
            <div v-else class="hint" style="margin-top: 6px">
              {{ rfq.status === 'submitted' ? '等待分销台认领并拆发给发行商' : '分销台正在向多家发行商比价中，释放后将显示对客价' }}
            </div>

            <div v-if="rfq.status === 'released'" class="actions" style="margin-top: 10px">
              <button
                class="teal-btn"
                type="button"
                :disabled="!canOrder(rfq).allowed"
                @click="placeOrder(rfq.id)"
              >
                接受对客价并下单
              </button>
              <button class="ghost" type="button" @click="openListingModal(rfq)">
                挂出 Marketplace 拼单
              </button>
              <span v-if="!canOrder(rfq).allowed" class="hint danger">{{ canOrder(rfq).reason }}</span>
            </div>
          </div>
          <div v-if="!saas.visibleRfqs.length" class="empty">当前买方机构暂无询价记录</div>
        </div>

        <!-- 晨间每日报价板 -->
        <div v-else class="list-stack">
          <div v-for="dq in publishedDaily" :key="dq.id" class="row-card">
            <div class="row-top">
              <div>
                <strong>{{ dq.productName }} · {{ dq.underlying }}</strong>
                <div class="hint">{{ dq.currency }} · {{ dq.tenor }} 个月 · 出票行 {{ dq.issuerName }}</div>
              </div>
              <span class="badge teal">对客 {{ dq.solveTitle }} {{ dq.clientPrice }}%</span>
            </div>
            <div class="chips" style="margin: 8px 0">
              <span v-for="(val, key) in dq.terms" :key="key" class="chip">{{ key }}: {{ val }}</span>
            </div>
            <div class="actions" style="margin-top: 8px">
              <el-select v-model="dailyClientId" size="small" style="width: 190px" placeholder="选择终端客户">
                <el-option v-for="c in saas.visibleEndClients" :key="c.id" :label="c.name" :value="c.id" />
              </el-select>
              <el-input v-model.number="dailyNotional" size="small" type="number" style="width: 140px" />
              <button class="teal-btn" type="button" @click="orderDaily(dq.id)">按对客价直接下单</button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- 挂出 Marketplace 抽屉 -->
    <div v-if="listingTarget" class="sheet-backdrop" @click="listingTarget = null"></div>
    <aside v-if="listingTarget" class="sheet">
      <h2>发起 Marketplace 跟单</h2>
      <p class="hint">单家买方额度不足最小发行额时，可将已释放对客价挂出供多方按面额整数倍拼单。</p>
      <label class="field" style="margin-top: 12px">
        <span>产品与标的</span>
        <el-input :model-value="`${listingTarget.productName} · ${listingTarget.terms.underlying}`" disabled />
      </label>
      <label class="field">
        <span>每张面额（Denomination）</span>
        <el-input v-model.number="listingForm.denomination" type="number" />
      </label>
      <label class="field">
        <span>最小发行额（Min Issue Size）</span>
        <el-input v-model.number="listingForm.minSize" type="number" />
      </label>
      <label class="field">
        <span>最大募集额（Max Offering Size）</span>
        <el-input v-model.number="listingForm.maxSize" type="number" />
      </label>
      <label class="field">
        <span>募集截止时间</span>
        <el-input v-model="listingForm.deadline" />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="listingTarget = null">取消</button>
        <button class="solid" type="button" @click="confirmLaunchListing">挂出跟单</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import QuoteField from '@/components/QuoteField.vue';
import {canBuyerOrderRfq, evaluateParamState, type ParamAtom, type RfqRequest, type RfqStatus} from '@ec-desk/shared';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';

const router = useRouter();
const catalog = useCatalog();
const saas = useSaasStore();

const rightTab = ref<'rfqs' | 'daily'>('rfqs');
const endClientId = ref('');
const productId = ref('prod-FCN');
const solveKey = ref('couponPA');
const notional = ref(1_000_000);
const discloseEndClient = ref(false);
const terms = reactive<Record<string, string>>({});
const boolTerms = reactive<Record<string, boolean>>({});

const dailyClientId = ref('');
const dailyNotional = ref(500_000);

const listingTarget = ref<RfqRequest | null>(null);
const listingForm = reactive({
  denomination: 100_000,
  minSize: 500_000,
  maxSize: 1_000_000,
  deadline: '2026-12-03 16:00',
});

const allowedProducts = computed(() => {
  const allowed = saas.currentBuyerOrg?.allowedProducts;
  if (!allowed?.length) return catalog.products;
  return catalog.products.filter((p) => allowed.includes(p.code));
});

const currentProduct = computed(
  () => allowedProducts.value.find((p) => p.id === productId.value) ?? allowedProducts.value[0],
);

const isOtcAccrual = computed(() => ['AQ', 'DQ'].includes(currentProduct.value?.code || ''));

function paramsByIds(ids: string[]) {
  return ids
    .map((id) => catalog.params.find((p) => p.id === id))
    .filter((p): p is ParamAtom => !!p && !['uf', 'nakedNotePrice', 'grossMargin'].includes(p.key));
}

const solveParams = computed(() => paramsByIds(currentProduct.value?.quote.solveFor ?? []));
const commonParams = computed(() => paramsByIds(currentProduct.value?.quote.common ?? []));
const advancedParams = computed(() => paramsByIds(currentProduct.value?.quote.advanced ?? []));

function stateOf(param: ParamAtom) {
  return evaluateParamState(param.key, terms, param.key === solveKey.value);
}

const visibleCommonParams = computed(() => commonParams.value.filter((p) => stateOf(p).visible));
const visibleAdvancedParams = computed(() => advancedParams.value.filter((p) => stateOf(p).visible));
const publishedDaily = computed(() => saas.dailyQuotes.filter((d) => d.published));

function labelOf(param: ParamAtom) {
  return param.suffix ? `${param.title} (${param.suffix})` : param.title;
}

function paramHint(param: ParamAtom) {
  return stateOf(param).hint || '';
}

function syncProductDefaults() {
  const prod = currentProduct.value;
  if (!prod) return;
  const firstSolve = solveParams.value[0]?.key || '';
  if (!solveParams.value.some((p) => p.key === solveKey.value)) {
    solveKey.value = firstSolve;
  }
  const all = [...commonParams.value, ...advancedParams.value];
  for (const p of all) {
    if (terms[p.key] == null || terms[p.key] === '') {
      terms[p.key] = p.key === 'underlying' ? 'NVDA.US, AAPL.US' : p.defaultValue || '';
    }
    boolTerms[p.key] = terms[p.key] === 'yes';
  }
}

watch(
  () => saas.visibleEndClients,
  (list) => {
    if (!list.some((c) => c.id === endClientId.value)) {
      endClientId.value = list[0]?.id || '';
    }
    if (!list.some((c) => c.id === dailyClientId.value)) {
      dailyClientId.value = list[0]?.id || '';
    }
  },
  {immediate: true},
);

watch(
  allowedProducts,
  (list) => {
    if (list.length && !list.some((p) => p.id === productId.value)) {
      productId.value = list[0].id;
    }
  },
  {immediate: true},
);

watch(currentProduct, syncProductDefaults, {immediate: true});

async function submitRfq() {
  if (!currentProduct.value || !endClientId.value) {
    ElMessage.error('请选择终端客户和产品');
    return;
  }
  try {
    const rfq = await saas.createRfq({
      endClientId: endClientId.value,
      discloseEndClient: discloseEndClient.value,
      productId: currentProduct.value.id,
      solveKey: solveKey.value,
      notional: notional.value,
      terms: {...terms},
    });
    ElMessage.success(`询价 ${rfq.code} 已提交给分销台，请切换“分销台”视角进行拆单报价`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '提交失败');
  }
}

function canOrder(rfq: RfqRequest) {
  return canBuyerOrderRfq(rfq);
}

async function placeOrder(rfqId: string) {
  try {
    const ord = await saas.placeOrderFromRfq(rfqId);
    ElMessage.success(`已生成订单 ${ord.code}（${ord.status === 'pending_approval' ? '待内部审批' : '已送发行商 Last Look'}）`);
    router.push('/buyer/orders');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '下单失败');
  }
}

async function orderDaily(dailyId: string) {
  try {
    const ord = await saas.placeOrderFromDailyQuote(dailyId, dailyClientId.value, dailyNotional.value);
    ElMessage.success(`每日报价下单成功：${ord.code}`);
    router.push('/buyer/orders');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '下单失败');
  }
}

function openListingModal(rfq: RfqRequest) {
  listingTarget.value = rfq;
}

async function confirmLaunchListing() {
  if (!listingTarget.value) return;
  try {
    const lst = await saas.launchListingFromRfq(listingTarget.value.id, listingForm);
    ElMessage.success(`已挂出 Marketplace 跟单 ${lst.code}`);
    listingTarget.value = null;
    router.push('/buyer/marketplace');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '挂单失败');
  }
}

function statusLabel(status: RfqStatus) {
  const map: Record<RfqStatus, string> = {
    submitted: '待分销台认领',
    inquiring: '发行商比价中',
    released: '对客价已释放',
    ordered: '已转入订单',
    expired: '报价已过期',
    closed: '已关闭',
  };
  return map[status];
}

function statusClass(status: RfqStatus) {
  if (status === 'released') return 'teal';
  if (status === 'ordered') return 'ink';
  if (status === 'inquiring') return 'amber';
  return '';
}
</script>
