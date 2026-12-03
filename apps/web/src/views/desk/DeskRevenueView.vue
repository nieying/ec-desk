<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台收入与 IB 返佣台账</h1>
        <p>仅分销台收入、交易台与管理层可见。自动依据已成交订单的 UF、对客毛利与外部介绍人（IB）返佣率核算净收入。</p>
      </div>
    </div>

    <MetricStrip :items="revenueMetrics" />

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
          <tr v-if="!rows.length">
            <td colspan="8" class="empty">暂无已成交订单收入记录</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed} from 'vue';
import {calcOrderRevenue} from '@ec-desk/shared';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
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

const revenueMetrics = computed<MetricStripItem[]>(() => [
  {key: 'notional', label: '已成交名义规模', value: `${totals.value.notional.toLocaleString()} USD`, tone: 'neutral', clickable: false},
  {key: 'uf', label: '分销 UF 总收入', value: `${totals.value.uf.toLocaleString()} USD`, tone: 'indigo', clickable: false},
  {key: 'ib', label: '应付 IB 返佣', value: `${totals.value.ib.toLocaleString()} USD`, tone: 'amber', clickable: false},
  {key: 'net', label: '分销台净收入', value: `${totals.value.net.toLocaleString()} USD`, tone: 'teal', clickable: false},
]);
</script>
