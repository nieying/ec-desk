<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>计算代理人存续确认台（{{ saas.currentIssuerOrg?.name }}）</h1>
        <p>仅展示由本行担任计算代理人（Calculation Agent）的存续票据，用于提交官方观察水平与敲入/敲出判定。</p>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="pos in saas.visiblePositions" :key="pos.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ pos.isin }}</span> · <strong>{{ pos.productName }} · {{ pos.underlying }}</strong>
            <div class="hint">下一观察日 {{ pos.nextObservationDate }} · 当前第 {{ pos.currentPeriod }}/{{ pos.totalPeriods }} 期</div>
          </div>
          <span class="badge" :class="pos.status === 'active' ? 'teal' : 'amber'">{{ pos.status }}</span>
        </div>

        <div class="actions" style="margin-top: 10px" v-if="pos.status === 'active'">
          <el-input v-model.number="officialLevels[pos.id]" type="number" style="width: 140px" />
          <button class="teal-btn" type="button" @click="submitOfficial(pos.id)">确认官方观察水平 (%)</button>
        </div>

        <div class="timeline">
          <div v-for="ev in pos.events" :key="ev.id" class="timeline-item">
            <strong>{{ ev.date }} · 官方水平 {{ ev.observedPrice }}%</strong>
            <div class="hint">{{ ev.summary }}</div>
          </div>
        </div>
      </div>

      <div v-if="!saas.visiblePositions.length" class="empty">本行当前未担任任何存续票据的计算代理人</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {reactive, watchEffect} from 'vue';
import {ElMessage} from 'element-plus';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();
const officialLevels = reactive<Record<string, number>>({});

watchEffect(() => {
  for (const p of saas.visiblePositions) {
    if (officialLevels[p.id] == null) officialLevels[p.id] = 100.5;
  }
});

async function submitOfficial(posId: string) {
  try {
    await saas.recordObservation(posId, officialLevels[posId] ?? 100, '2026-12-01');
    ElMessage.success('计算代理人官方结果已同步至分销台与买方');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '确认观察失败');
  }
}
</script>
