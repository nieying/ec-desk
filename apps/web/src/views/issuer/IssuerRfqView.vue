<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>发行商报价收件箱（{{ saas.currentIssuerOrg?.name }}）</h1>
        <p>仅展示分销台发给本行的条款与规模区间。竞对银行报价与分销台 UF 已隔离；除非买方明确授权，不展示终端客户名称。</p>
      </div>
    </div>

    <MetricStrip
      :items="issuerRfqMetrics"
      :active-key="statusFilter"
      @select="statusFilter = $event"
    />

    <div class="list-stack">
      <div v-for="rfq in filteredRfqs" :key="rfq.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ rfq.code }}</span> · <strong>{{ rfq.productName }}</strong>
            <div class="hint">
              对手方：S&amp;P 分销台 · 终端客户：{{ rfq.endClientName }} · 规模 {{ rfq.notional.toLocaleString() }} {{ rfq.currency }}
            </div>
          </div>
          <span class="badge" :class="quoteBadgeClass(myQuote(rfq)?.status)">
            {{ quoteStatusText(myQuote(rfq)?.status) }}
          </span>
        </div>

        <div class="chips" style="margin: 10px 0">
          <span v-for="(val, key) in cleanTerms(rfq.terms)" :key="key" class="chip">{{ key }}: {{ val }}</span>
          <span class="chip custom">本行需报出：{{ rfq.solveTitle }} ({{ rfq.solveSuffix }})</span>
        </div>

        <div v-for="q in rfq.issuerQuotes" :key="q.id" class="issuer-channel-row">
          <div class="actions" style="margin-bottom: 6px">
            <span v-if="q.contractMode" class="badge" :class="q.contractMode === 'own' ? 'indigo' : 'teal'">
              {{ q.contractMode === 'own' ? '买方自有直签通道' : '平台分销通道' }}
            </span>
            <span v-if="q.contractName" class="hint">{{ q.contractName }}</span>
            <span class="badge" :class="quoteBadgeClass(q.status)">{{ quoteStatusText(q.status) }}</span>
          </div>
          <div v-if="auth.can('rfq:reply')" class="actions">
            <el-input
              v-model.number="quoteInputs[q.id]"
              type="number"
              step="0.1"
              placeholder="输入本行内部报价"
              style="width: 170px"
              data-testid="input-issuer-quote"
            />
            <button
              class="teal-btn btn-sm"
              type="button"
              data-testid="btn-issuer-submit-quote"
              @click="submitQuote(rfq.id, q.id)"
            >
              提交内部报价
            </button>
            <button class="ghost danger btn-sm" type="button" @click="rejectQuote(rfq.id, q.id)">无法报价</button>
            <span v-if="q.nakedValue != null" class="hint">
              当前已报内部价：<strong class="mono teal">{{ q.nakedValue }}{{ rfq.solveSuffix }}</strong>
            </span>
            <span v-else-if="q.rejectReason" class="hint danger">
              拒报原因：{{ q.rejectReason }}
            </span>
          </div>
          <div v-else class="hint">
            当前已报内部价：<strong class="mono">{{ q.nakedValue ?? '待报价员回复' }}</strong>
          </div>
        </div>
      </div>

      <div v-if="!saas.visibleRfqs.length" class="card-panel empty">当前发行商收件箱暂无待处理询价</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watchEffect} from 'vue';
import {ElMessage} from 'element-plus';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';
import type {IssuerQuote, RfqRequest} from '@ec-desk/shared';

const auth = useAuthStore();
const saas = useSaasStore();
const statusFilter = ref('all');
const quoteInputs = reactive<Record<string, number>>({});

const issuerRfqMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全部收件', value: saas.visibleRfqs.length, tone: 'neutral'},
  {
    key: 'pending',
    label: '待报价',
    value: saas.visibleRfqs.filter((r) => myQuote(r)?.status === 'pending').length,
    tone: 'amber',
    hint: '等待本行录入内部裸价',
  },
  {
    key: 'replied',
    label: '已回复 / 已释放',
    value: saas.visibleRfqs.filter((r) => ['quoted', 'released'].includes(myQuote(r)?.status || '')).length,
    tone: 'teal',
    hint: '已回传分销交易台',
  },
  {
    key: 'rejected',
    label: '无法报价',
    value: saas.visibleRfqs.filter((r) => myQuote(r)?.status === 'rejected').length,
    tone: 'danger',
    hint: '含借券或额度不足拒报',
  },
]);

const filteredRfqs = computed(() =>
  saas.visibleRfqs.filter((r) => {
    const st = myQuote(r)?.status;
    if (statusFilter.value === 'all') return true;
    if (statusFilter.value === 'replied') return st === 'quoted' || st === 'released';
    return st === statusFilter.value;
  }),
);

watchEffect(() => {
  for (const r of saas.visibleRfqs) {
    for (const q of r.issuerQuotes) {
      if (quoteInputs[q.id] == null) {
        quoteInputs[q.id] = q.nakedValue ?? 14.5;
      }
    }
  }
});

function myQuote(rfq: RfqRequest) {
  return rfq.issuerQuotes[0];
}

function cleanTerms(terms: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(terms)) {
    if (['uf', 'grossMargin', 'nakedNotePrice'].includes(k)) continue;
    if (v) out[k] = v;
  }
  return out;
}

function quoteStatusText(s?: IssuerQuote['status']) {
  if (!s) return '待处理';
  return {pending: '待本行回价', quoted: '已提交内部价', rejected: '已标记无法报价', released: '已释放给买方', expired: '已过期'}[s];
}

function quoteBadgeClass(s?: IssuerQuote['status']) {
  if (s === 'quoted' || s === 'released') return 'teal';
  if (s === 'rejected') return 'danger';
  return 'amber';
}

async function submitQuote(rfqId: string, quoteId: string) {
  try {
    await saas.submitIssuerQuote(rfqId, saas.session.issuerOrgId, 'quote', {
      nakedValue: quoteInputs[quoteId],
      validUntil: '18:30',
      quoteId,
    });
    ElMessage.success('内部报价已回传分销台');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '回价失败');
  }
}

async function rejectQuote(rfqId: string, quoteId: string) {
  try {
    await saas.submitIssuerQuote(rfqId, saas.session.issuerOrgId, 'reject', {
      rejectReason: '标的借券额度不足 / 无法报价',
      quoteId,
    });
    ElMessage.warning('已标记为无法报价');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}
</script>

<style scoped>
.issuer-channel-row {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}
</style>
