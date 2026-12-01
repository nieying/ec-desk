<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台询价与内部定价工作台</h1>
        <p>交易台在此认领买方询价、拆发给多家发行商、横向比较内部裸价，并在加 UF 后把选定一家的对客价释放给买方。</p>
      </div>
    </div>

    <div class="sub-tabs">
      <button type="button" :class="{on: tab === 'inbox'}" @click="tab = 'inbox'">询价收件箱 ({{ saas.rfqs.length }})</button>
      <button type="button" :class="{on: tab === 'daily'}" @click="tab = 'daily'">每日批量报价板 ({{ saas.dailyQuotes.length }})</button>
    </div>

    <div v-if="tab === 'inbox'" class="split-workbench">
      <!-- 左侧：询价队列 -->
      <section class="card-panel">
        <div class="panel-head">
          <h2 class="panel-title">询价队列</h2>
        </div>
        <div class="list-stack">
          <div
            v-for="rfq in saas.rfqs"
            :key="rfq.id"
            class="row-card"
            :class="{active: activeId === rfq.id}"
            @click="activeId = rfq.id"
          >
            <div class="row-top">
              <div>
                <span class="mono">{{ rfq.code }}</span> · <strong>{{ rfq.productName }}</strong>
                <div class="hint">{{ rfq.buyerOrgName }} · {{ rfq.endClientName }}</div>
              </div>
              <span class="badge" :class="rfq.status === 'released' ? 'teal' : rfq.status === 'submitted' ? 'amber' : ''">
                {{ rfqStatusText(rfq.status) }}
              </span>
            </div>
            <div class="chips">
              <span class="chip">{{ rfq.terms.underlying }}</span>
              <span class="chip">求解 {{ rfq.solveTitle }}</span>
              <span class="chip">{{ rfq.notional.toLocaleString() }} {{ rfq.currency }}</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 右侧：拆单发价与 UF 定价释放 -->
      <section v-if="selectedRfq" class="card-panel">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">{{ selectedRfq.code }} · {{ selectedRfq.productName }}</h2>
            <div class="hint">
              买方 {{ selectedRfq.buyerOrgName }}（{{ selectedRfq.advisorName }}） · 终端客户 {{ selectedRfq.endClientName }}
            </div>
          </div>
          <button
            v-if="selectedRfq.status === 'released'"
            class="ghost"
            type="button"
            @click="openListingDrawer"
          >
            挂出 Marketplace 跟单
          </button>
        </div>

        <div class="chips" style="margin-bottom: 14px">
          <template v-for="(val, key) in selectedRfq.terms" :key="key">
            <span v-if="val" class="chip">{{ key }}: {{ val }}</span>
          </template>
        </div>

        <!-- 步骤 1：认领并拆发给多家发行商 -->
        <div class="price-box" style="display: block">
          <div class="row-top" style="margin-bottom: 8px">
            <strong>1. 拆发给发行商（每家只看见发给自己的条款）</strong>
            <el-switch v-model="discloseFlag" active-text="向发行商披露客户" inactive-text="默认匿名" />
          </div>
          <div class="actions">
            <el-checkbox-group v-model="selectedIssuers">
              <el-checkbox v-for="iss in saas.issuerOrgs" :key="iss.id" :label="iss.id">{{ iss.name }}</el-checkbox>
            </el-checkbox-group>
            <button class="solid" type="button" @click="dispatchRfq">认领并拆发询价</button>
          </div>
        </div>

        <!-- 步骤 2：各发行商内部报价对比 & 代录 -->
        <h3 style="margin: 16px 0 8px">2. 发行商内部回价对比与 UF 定价释放</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>发行商</th>
                <th>回价状态</th>
                <th>内部裸价 ({{ selectedRfq.solveTitle }})</th>
                <th>UF (%)</th>
                <th>测算对客价</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="q in selectedRfq.issuerQuotes" :key="q.id">
                <td><strong>{{ q.issuerName }}</strong></td>
                <td>
                  <span class="badge" :class="q.status === 'released' ? 'teal' : q.status === 'quoted' ? 'amber' : q.status === 'rejected' ? 'danger' : ''">
                    {{ quoteStatusText(q.status) }}
                  </span>
                </td>
                <td>
                  <strong v-if="q.nakedValue != null" class="mono">{{ q.nakedValue }}{{ selectedRfq.solveSuffix }}</strong>
                  <span v-else-if="q.status === 'rejected'" class="hint danger">{{ q.rejectReason }}</span>
                  <span v-else class="hint">待回价</span>
                </td>
                <td style="width: 110px">
                  <el-input
                    v-if="q.nakedValue != null"
                    v-model.number="ufInputs[q.id]"
                    type="number"
                    step="0.1"
                    size="small"
                  />
                </td>
                <td>
                  <strong v-if="q.nakedValue != null" class="mono teal">
                    {{ previewClientPrice(q) }}{{ selectedRfq.solveSuffix }}
                  </strong>
                  <div v-if="q.nakedValue != null" class="hint">毛利 {{ ufInputs[q.id] ?? 1.0 }}%</div>
                </td>
                <td>
                  <div class="actions">
                    <button
                      v-if="q.nakedValue != null"
                      class="teal-btn"
                      type="button"
                      @click="releaseQuote(q.id)"
                    >
                      {{ q.status === 'released' ? '更新并重新释放' : '加 UF 释放给买方' }}
                    </button>
                    <button
                      v-else
                      class="ghost"
                      type="button"
                      @click="openManualQuote(q)"
                    >
                      代录电话报价
                    </button>
                  </div>
                </td>
              </tr>
              <tr v-if="!selectedRfq.issuerQuotes.length">
                <td colspan="6" class="empty">尚未拆发给发行商，请在上方勾选发行商并点击拆发</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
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
            <th>内部裸价</th>
            <th>分销 UF</th>
            <th>对客价</th>
            <th>发布状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="dq in saas.dailyQuotes" :key="dq.id">
            <td><strong>{{ dq.productName }}</strong> · {{ dq.underlying }}</td>
            <td>{{ dq.tenor }}m</td>
            <td>{{ dq.solveTitle }}</td>
            <td>{{ dq.issuerName }}</td>
            <td class="mono">{{ dq.nakedValue }}%</td>
            <td class="mono">{{ dq.uf }}%</td>
            <td class="mono teal"><strong>{{ dq.clientPrice }}%</strong></td>
            <td><span class="badge" :class="dq.published ? 'teal' : ''">{{ dq.published ? '已发布到买方板' : '未发布' }}</span></td>
            <td>
              <button class="ghost" type="button" @click="saas.toggleDailyQuotePublish(dq.id)">
                {{ dq.published ? '撤下' : '发布对客板' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 代录报价弹窗 -->
    <div v-if="manualTarget" class="sheet-backdrop" @click="manualTarget = null"></div>
    <aside v-if="manualTarget && selectedRfq" class="sheet">
      <h2>代录发行商回价 · {{ manualTarget.issuerName }}</h2>
      <label class="field">
        <span>内部裸值（{{ selectedRfq.solveTitle }} {{ selectedRfq.solveSuffix }}）</span>
        <el-input v-model.number="manualValue" type="number" step="0.1" />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="manualTarget = null">取消</button>
        <button class="solid" type="button" @click="saveManualQuote">写入内部价</button>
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
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {computeClientPrice, type IssuerQuote, type RfqStatus} from '@ec-desk/shared';
import {useSaasStore} from '@/stores/saas';

const router = useRouter();
const saas = useSaasStore();
const tab = ref<'inbox' | 'daily'>('inbox');
const activeId = ref(saas.rfqs[0]?.id || '');
const selectedIssuers = ref<string[]>(['org-jpm', 'org-gs', 'org-ubs']);
const discloseFlag = ref(false);
const ufInputs = reactive<Record<string, number>>({});

const manualTarget = ref<IssuerQuote | null>(null);
const manualValue = ref(14.0);
const listingOpen = ref(false);
const lstForm = reactive({denomination: 100_000, minSize: 500_000, maxSize: 1_000_000, deadline: '2026-12-03 16:00'});

const selectedRfq = computed(() => saas.rfqs.find((r) => r.id === activeId.value) ?? saas.rfqs[0]);

watch(
  selectedRfq,
  (rfq) => {
    if (!rfq) return;
    discloseFlag.value = rfq.discloseEndClient;
    for (const q of rfq.issuerQuotes) {
      if (ufInputs[q.id] == null) ufInputs[q.id] = q.uf ?? 1.0;
    }
  },
  {immediate: true},
);

function previewClientPrice(q: IssuerQuote) {
  if (!selectedRfq.value || q.nakedValue == null) return 0;
  const uf = ufInputs[q.id] ?? 1.0;
  return computeClientPrice(selectedRfq.value.solveKey, q.nakedValue, uf, Number(selectedRfq.value.terms.tenor || 6));
}

async function dispatchRfq() {
  if (!selectedRfq.value) return;
  try {
    await saas.claimAndDispatchRfq(selectedRfq.value.id, selectedIssuers.value, discloseFlag.value);
    ElMessage.success('已拆发给选中发行商，请切换“发行商视角”或直接代录回价');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '拆发失败');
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
  }
}

function openManualQuote(q: IssuerQuote) {
  manualTarget.value = q;
  manualValue.value = 14.0;
}

async function saveManualQuote() {
  if (!selectedRfq.value || !manualTarget.value) return;
  try {
    await saas.submitIssuerQuote(selectedRfq.value.id, manualTarget.value.issuerOrgId, 'quote', {
      nakedValue: manualValue.value,
    });
    ElMessage.success('已代录发行商内部报价');
    manualTarget.value = null;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '代录报价失败');
  }
}

function openListingDrawer() {
  listingOpen.value = true;
}

async function confirmLaunch() {
  if (!selectedRfq.value) return;
  try {
    const lst = await saas.launchListingFromRfq(selectedRfq.value.id, lstForm);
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
