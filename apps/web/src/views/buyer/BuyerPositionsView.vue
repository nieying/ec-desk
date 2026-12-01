<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>客户持仓与存续跟踪</h1>
        <p>按终端客户查看已起息票据与 OTC 头寸，官方事件与观察价格由计算代理人确认。</p>
      </div>
      <div class="actions">
        <el-select v-model="filterClientId" clearable placeholder="按终端客户筛选" style="width: 220px">
          <el-option v-for="c in saas.visibleEndClients" :key="c.id" :label="c.name" :value="c.id" />
        </el-select>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="pos in filteredPositions" :key="pos.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ pos.isin }}</span> · <strong>{{ pos.productName }} · {{ pos.underlying }}</strong>
            <div class="hint">
              终端客户：{{ pos.endClientName }} · 托管行：{{ pos.custodianName }} · 计算代理人：{{ pos.calcAgentName }}
            </div>
          </div>
          <span class="badge" :class="posClass(pos.status)">{{ posText(pos.status) }}</span>
        </div>

        <div class="price-box">
          <div class="metric">
            <small>名义本金</small>
            <strong>{{ pos.notional.toLocaleString() }} {{ pos.currency }}</strong>
          </div>
          <div class="metric">
            <small>关键线（执行/敲出/敲入）</small>
            <strong>{{ pos.strikePct }}% / {{ pos.koPct ?? '-' }}% / {{ pos.kiPct ?? '无' }}{{ pos.kiPct ? '%' : '' }}</strong>
          </div>
          <div class="metric">
            <small>已付票息 / 累股</small>
            <strong class="teal">
              {{ pos.productCode === 'AQ' || pos.productCode === 'DQ' ? `${pos.accumulatedShares.toLocaleString()} 股` : `${pos.paidCouponAmount.toLocaleString()} ${pos.currency}` }}
            </strong>
          </div>
          <div class="metric">
            <small>敲入状态 / 待补期数</small>
            <strong :class="pos.kiTriggered ? 'danger' : ''">{{ pos.kiTriggered ? '已敲入' : '未敲入' }} · 待补 {{ pos.missedPeriods }} 期</strong>
          </div>
        </div>

        <div class="timeline">
          <div
            v-for="ev in pos.events"
            :key="ev.id"
            class="timeline-item"
            :class="{ki: ev.type === 'ki' || ev.type === 'mature_shares', ko: ev.type === 'ko'}"
          >
            <div class="row-top" style="margin-bottom: 2px">
              <strong>{{ ev.date }} · 观察水平 {{ ev.observedPrice }}%</strong>
              <span class="badge teal">计算代理人已确认</span>
            </div>
            <div class="hint" style="color: var(--ink)">{{ ev.summary }}</div>
          </div>
        </div>
      </div>

      <div v-if="!filteredPositions.length" class="empty">当前买方机构暂无存续持仓</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue';
import {useSaasStore} from '@/stores/saas';
import type {LifecyclePosition} from '@ec-desk/shared';

const saas = useSaasStore();
const filterClientId = ref('');

const filteredPositions = computed(() =>
  saas.visiblePositions.filter((p) => !filterClientId.value || p.endClientId === filterClientId.value),
);

function posText(s: LifecyclePosition['status']) {
  return {
    active: '存续中',
    knocked_out: '已提前敲出',
    matured_par: '到期还本',
    matured_shares: '到期接股票/杠杆结算',
  }[s];
}

function posClass(s: LifecyclePosition['status']) {
  if (s === 'active') return 'teal';
  if (s === 'knocked_out') return 'amber';
  if (s === 'matured_shares') return 'danger';
  return 'ink';
}
</script>
