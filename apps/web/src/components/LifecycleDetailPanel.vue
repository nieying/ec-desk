<template>
  <div class="panel-card">
    <div class="row-between" style="margin-bottom: 12px">
      <div>
        <div class="chips" style="margin-bottom: 6px">
          <span class="chip dark">{{ pos.productName }}</span>
          <span class="chip mono">{{ pos.isin }}</span>
          <span class="chip" :class="pos.status === 'active' ? 'teal' : 'amber'">{{ POS_STATUS_LABEL[pos.status] }}</span>
          <span v-if="pos.kiTriggered" class="chip danger">已敲入 (KI)</span>
        </div>
        <h2 class="panel-title" style="margin: 0; font-size: 22px">{{ pos.underlying }} · {{ fmtMoney(pos.notional, pos.currency) }}</h2>
        <div class="hint" style="margin-top: 4px">
          终端客户：{{ pos.endClientName }} · 托管行：{{ pos.custodianName }} · 计算代理人：{{ pos.calcAgentName }}
        </div>
      </div>
      <div style="text-align: right">
        <div class="hint">下一观察日</div>
        <strong class="mono">{{ pos.nextObservationDate }}</strong>
      </div>
    </div>

    <div class="kpi-strip" style="margin-bottom: 16px">
      <div class="kpi-card">
        <span>进度</span>
        <strong>第 {{ pos.currentPeriod }} / {{ pos.totalPeriods }} 期</strong>
      </div>
      <div class="kpi-card">
        <span>执行 / 敲出 / 敲入</span>
        <strong>{{ pos.strikePct }}% / {{ pos.koPct ?? '—' }}% / {{ pos.kiType === 'NONE' ? '无' : `${pos.kiPct}% (${pos.kiType})` }}</strong>
      </div>
      <div v-if="pos.productCode === 'AQ' || pos.productCode === 'DQ'" class="kpi-card">
        <span>已累计股数</span>
        <strong>{{ pos.accumulatedShares.toLocaleString() }} 股</strong>
      </div>
      <div v-else-if="pos.productCode === 'STEP_SCN'" class="kpi-card">
        <span>累计滚存条件票息</span>
        <strong>{{ fmtMoney(pos.accruedCouponAmount, pos.currency) }}</strong>
      </div>
      <div v-else class="kpi-card">
        <span>已派发票息</span>
        <strong>{{ fmtMoney(pos.paidCouponAmount, pos.currency) }}</strong>
      </div>
    </div>

    <div v-if="canSimulate && pos.status === 'active'" class="price-box internal" style="margin-bottom: 16px">
      <div class="row-between">
        <div>
          <strong style="font-size: 14px">{{ simulateTitle }}</strong>
          <div class="hint">
            输入官方观察表现（%），系统按产品规则自动判定敲入、递减敲出、Memory 补息或杠杆接股
          </div>
        </div>
        <div class="actions">
          <el-input-number v-model="obsPrice" :min="1" :max="300" :precision="1" size="small" style="width: 120px" />
          <el-date-picker v-model="obsDate" type="date" value-format="YYYY-MM-DD" size="small" style="width: 140px" />
          <button type="button" class="solid sm" @click="submitObs">确认本轮观察</button>
        </div>
      </div>
    </div>

    <h3 style="margin: 0 0 10px; font-size: 15px">存续事件账本</h3>
    <div v-if="!pos.events.length" class="empty">暂无存续事件记录</div>
    <div v-else class="table-box" style="box-shadow: none">
      <table class="data-table">
        <thead>
          <tr>
            <th>日期</th>
            <th>观察水平</th>
            <th>事件判定</th>
            <th>现金流 / 股数</th>
            <th>官方确认</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ev in [...pos.events].reverse()" :key="ev.id">
            <td class="mono">{{ ev.date }}</td>
            <td class="mono">{{ ev.observedPrice }}%</td>
            <td>{{ ev.summary }}</td>
            <td class="mono">
              <span v-if="ev.cashAmount">{{ fmtMoney(ev.cashAmount, pos.currency) }}</span>
              <span v-if="ev.sharesCount">{{ ev.sharesCount.toLocaleString() }} 股</span>
              <span v-if="!ev.cashAmount && !ev.sharesCount">—</span>
            </td>
            <td><span class="chip teal">{{ ev.verifiedByCalcAgent ? pos.calcAgentName : '待确认' }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import {ref} from 'vue';
import type {LifecyclePosition} from '@ec-desk/shared';
import {fmtMoney, POS_STATUS_LABEL} from '@/utils/format';

defineProps<{
  pos: LifecyclePosition;
  canSimulate: boolean;
  simulateTitle?: string;
}>();

const emit = defineEmits<{
  simulate: [observedPrice: number, date: string];
}>();

const obsPrice = ref(94);
const obsDate = ref('2026-12-28');

function submitObs() {
  emit('simulate', obsPrice.value, obsDate.value);
}
</script>
