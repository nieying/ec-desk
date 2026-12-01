<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台收入与 IB 返佣台账</h1>
        <p>仅分销台收入、交易台与管理层可见。自动依据已成交订单的 UF、对客毛利与外部介绍人（IB）返佣率核算净收入。</p>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <small>已成交名义规模</small>
        <strong>{{ totals.notional.toLocaleString() }} USD</strong>
        <span>含 confirmed & settled 订单</span>
      </div>
      <div class="kpi-card">
        <small>分销 UF 总收入</small>
        <strong>{{ totals.uf.toLocaleString() }} USD</strong>
        <span>内部账本核算</span>
      </div>
      <div class="kpi-card">
        <small>应付 IB 介绍费</small>
        <strong>{{ totals.ib.toLocaleString() }} USD</strong>
        <span>按客户挂靠 IB bp 计提</span>
      </div>
      <div class="kpi-card">
        <small>分销台净收入</small>
        <strong>{{ totals.net.toLocaleString() }} USD</strong>
        <span>UF 减除 IB 返佣</span>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>订单编号</th>
            <th>买方 & 终端客户</th>
            <th>产品</th>
            <th>名义规模</th>
            <th>UF (%)</th>
            <th>UF 金额</th>
            <th>IB 返佣</th>
            <th>分销净收入</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.order.id">
            <td class="mono"><strong>{{ row.order.code }}</strong></td>
            <td>{{ row.order.buyerOrgName }} · {{ row.order.endClientName }}</td>
            <td>{{ row.order.productName }}</td>
            <td class="mono">{{ row.order.notional.toLocaleString() }} {{ row.order.currency }}</td>
            <td class="mono">{{ row.order.uf }}%</td>
            <td class="mono">{{ row.rev.ufAmount.toLocaleString() }}</td>
            <td class="mono">{{ row.rev.ibRebateAmount.toLocaleString() }} ({{ row.order.ibRebateBps }}bp)</td>
            <td class="mono teal"><strong>{{ row.rev.netDeskRevenue.toLocaleString() }}</strong></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed} from 'vue';
import {calcOrderRevenue} from '@ec-desk/shared';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();

const rows = computed(() =>
  saas.orders
    .filter((o) => o.status === 'confirmed' || o.status === 'settled')
    .map((order) => ({order, rev: calcOrderRevenue(order)})),
);

const totals = computed(() =>
  rows.value.reduce(
    (acc, r) => {
      acc.notional += r.order.notional;
      acc.uf += r.rev.ufAmount;
      acc.ib += r.rev.ibRebateAmount;
      acc.net += r.rev.netDeskRevenue;
      return acc;
    },
    {notional: 0, uf: 0, ib: 0, net: 0},
  ),
);
</script>
