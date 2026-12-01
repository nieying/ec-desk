<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台存续观察与事件引擎</h1>
        <p>跟踪全平台存续票据与 OTC 的观察日，输入最差标的收盘水平（%），实时推演敲入、敲出、Memory 补息与接股。</p>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="pos in saas.positions" :key="pos.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ pos.isin }}</span> · <strong>{{ pos.productName }} · {{ pos.underlying }}</strong>
            <div class="hint">
              买方 {{ pos.buyerOrgName }} · 客户 {{ pos.endClientName }} · 计算代理人 {{ pos.calcAgentName }}
            </div>
          </div>
          <span class="badge" :class="pos.status === 'active' ? 'teal' : pos.status === 'knocked_out' ? 'amber' : 'danger'">
            {{ pos.status }}（第 {{ pos.currentPeriod }}/{{ pos.totalPeriods }} 期）
          </span>
        </div>

        <div class="price-box">
          <div class="metric">
            <small>执行价 / 敲出线 / 敲入线</small>
            <strong>{{ pos.strikePct }}% / {{ pos.koPct ?? '-' }}% / {{ pos.kiPct ? `${pos.kiPct}%` : '无' }}</strong>
          </div>
          <div class="metric">
            <small>敲入状态</small>
            <strong :class="pos.kiTriggered ? 'danger' : ''">{{ pos.kiTriggered ? '已敲入' : '未敲入' }}</strong>
          </div>
          <div class="metric">
            <small>累计票息 / 累股</small>
            <strong class="teal">
              {{ pos.productCode === 'AQ' || pos.productCode === 'DQ' ? `${pos.accumulatedShares} 股` : `${pos.paidCouponAmount.toLocaleString()} ${pos.currency}` }}
            </strong>
          </div>
          <div class="metric">
            <small>模拟下一期观察（输入最差收盘%）</small>
            <div class="actions" v-if="pos.status === 'active'">
              <el-input v-model.number="obsInputs[pos.id]" type="number" size="small" style="width: 96px" />
              <button class="teal-btn" type="button" @click="runObs(pos.id)">记录观察</button>
            </div>
            <strong v-else class="hint">存续已结束</strong>
          </div>
        </div>

        <div class="timeline">
          <div v-for="ev in pos.events" :key="ev.id" class="timeline-item">
            <div class="row-top" style="margin-bottom: 2px">
              <strong>{{ ev.date }} · 观察 {{ ev.observedPrice }}%</strong>
              <span class="badge">{{ ev.type }}</span>
            </div>
            <div class="hint" style="color: var(--ink)">{{ ev.summary }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {reactive, watchEffect} from 'vue';
import {ElMessage} from 'element-plus';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();
const obsInputs = reactive<Record<string, number>>({});

watchEffect(() => {
  for (const p of saas.positions) {
    if (obsInputs[p.id] == null) obsInputs[p.id] = 98.5;
  }
});

async function runObs(id: string) {
  try {
    await saas.recordObservation(id, obsInputs[id] ?? 95, '2026-12-01');
    ElMessage.success('已记录观察日事件并更新存续状态');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '推演失败');
  }
}
</script>
