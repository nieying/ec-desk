<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>发行商报价收件箱（{{ saas.currentIssuerOrg?.name }}）</h1>
        <p>仅展示分销台发给本行的条款与规模区间。竞对银行报价与分销台 UF 已隔离；除非买方明确授权，不展示终端客户名称。</p>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="rfq in saas.visibleRfqs" :key="rfq.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ rfq.code }}</span> · <strong>{{ rfq.productName }}</strong>
            <div class="hint">
              对手方：EasyConnect 分销台 · 终端客户：{{ rfq.endClientName }} · 规模 {{ rfq.notional.toLocaleString() }} {{ rfq.currency }}
            </div>
          </div>
          <span class="badge" :class="myQuote(rfq)?.status === 'quoted' || myQuote(rfq)?.status === 'released' ? 'teal' : myQuote(rfq)?.status === 'rejected' ? 'danger' : 'amber'">
            {{ myQuote(rfq)?.status }}
          </span>
        </div>

        <div class="chips" style="margin: 10px 0">
          <span v-for="(val, key) in cleanTerms(rfq.terms)" :key="key" class="chip">{{ key }}: {{ val }}</span>
          <span class="chip custom">本行需报出：{{ rfq.solveTitle }} ({{ rfq.solveSuffix }})</span>
        </div>

        <div class="actions" style="margin-top: 12px">
          <el-input
            v-model.number="quoteInputs[rfq.id]"
            type="number"
            step="0.1"
            placeholder="输入本行内部报价"
            style="width: 180px"
          />
          <button class="teal-btn" type="button" @click="submitQuote(rfq.id)">提交内部报价</button>
          <button class="ghost danger" type="button" @click="rejectQuote(rfq.id)">无法报价</button>
          <span v-if="myQuote(rfq)?.nakedValue != null" class="hint">
            当前已报内部价：<strong class="mono">{{ myQuote(rfq)?.nakedValue }}{{ rfq.solveSuffix }}</strong>
          </span>
          <span v-else-if="myQuote(rfq)?.rejectReason" class="hint danger">
            拒报原因：{{ myQuote(rfq)?.rejectReason }}
          </span>
        </div>
      </div>

      <div v-if="!saas.visibleRfqs.length" class="empty">当前发行商收件箱暂无待处理询价</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {reactive, watchEffect} from 'vue';
import {useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {useSaasStore} from '@/stores/saas';
import type {RfqRequest} from '@ec-desk/shared';

const router = useRouter();
const saas = useSaasStore();
const quoteInputs = reactive<Record<string, number>>({});

watchEffect(() => {
  for (const r of saas.visibleRfqs) {
    const q = myQuote(r);
    if (quoteInputs[r.id] == null) {
      quoteInputs[r.id] = q?.nakedValue ?? 14.5;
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
    out[k] = v;
  }
  return out;
}

async function submitQuote(rfqId: string) {
  try {
    await saas.submitIssuerQuote(rfqId, saas.session.issuerOrgId, 'quote', {
      nakedValue: quoteInputs[rfqId],
      validUntil: '18:30',
    });
    ElMessage.success('内部报价已回传分销台');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '回价失败');
  }
}

async function rejectQuote(rfqId: string) {
  try {
    await saas.submitIssuerQuote(rfqId, saas.session.issuerOrgId, 'reject', {
      rejectReason: '标的借券额度不足 / 无法报价',
    });
    ElMessage.warning('已标记为无法报价');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

</script>
