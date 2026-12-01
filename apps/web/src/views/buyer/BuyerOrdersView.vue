<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>买方订单与内部审批</h1>
        <p>覆盖询价成交、外部录入、二级再卖及 Marketplace 拼单订单。合规/审批岗可否决订单但不可改价格。</p>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>订单编号 / 来源</th>
            <th>产品与标的</th>
            <th>终端客户 & 托管行</th>
            <th>名义规模</th>
            <th>对客价</th>
            <th>出票行</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ord in saas.visibleOrders" :key="ord.id">
            <td>
              <strong class="mono">{{ ord.code }}</strong>
              <div><span class="badge">{{ sourceLabel(ord.source) }}</span></div>
            </td>
            <td>
              <strong>{{ ord.productName }}</strong>
              <div class="hint">{{ ord.terms.underlying || '-' }} · {{ ord.terms.tenor || '-' }}m</div>
            </td>
            <td>
              <div>{{ ord.endClientName }}</div>
              <div class="hint">{{ ord.custodianName }}</div>
            </td>
            <td class="mono">{{ ord.notional.toLocaleString() }} {{ ord.currency }}</td>
            <td>
              <strong class="mono">{{ ord.clientPrice }}%</strong>
              <div v-if="ord.previousClientPrice != null" class="hint amber">
                重报前：{{ ord.previousClientPrice }}%
              </div>
            </td>
            <td>{{ ord.issuerName }}</td>
            <td><span class="badge" :class="orderClass(ord.status)">{{ orderLabel(ord.status) }}</span></td>
            <td>
              <div v-if="ord.status === 'pending_approval'" class="actions">
                <button class="teal-btn" type="button" @click="approve(ord.id, true)">审批通过</button>
                <button class="ghost danger" type="button" @click="approve(ord.id, false)">否决</button>
              </div>
              <div v-else-if="ord.status === 'repriced'" class="actions">
                <button class="teal-btn" type="button" @click="respondReprice(ord.id, true)">接受新价</button>
                <button class="ghost danger" type="button" @click="respondReprice(ord.id, false)">放弃</button>
              </div>
              <span v-else class="hint">{{ ord.isin ? `ISIN ${ord.isin}` : '流转中' }}</span>
            </td>
          </tr>
          <tr v-if="!saas.visibleOrders.length">
            <td colspan="8" class="empty">当前机构暂无订单</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import {ElMessage} from 'element-plus';
import {useSaasStore} from '@/stores/saas';
import type {OrderSource, OrderStatus} from '@ec-desk/shared';

const saas = useSaasStore();

async function approve(id: string, ok: boolean) {
  try {
    await saas.approveOrder(id, ok);
    ElMessage.success(ok ? '内部审批已通过，订单进入发行商 Last Look' : '审批岗已否决该订单');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '审批失败');
  }
}

async function respondReprice(id: string, accept: boolean) {
  try {
    await saas.buyerRespondReprice(id, accept);
    ElMessage.success(accept ? '已接受重报对客价，订单锁定成交' : '已放弃重报订单');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

function sourceLabel(src: OrderSource) {
  return {rfq: '询价接受', external: '外部谈妥', secondary: '二级再卖', marketplace: '拼单成交'}[src];
}

function orderLabel(s: OrderStatus) {
  return {
    pending_approval: '待内部审批',
    rejected_internal: '审批否决',
    pending_last_look: '待发行商确认',
    repriced: '发行商重报待确认',
    declined_issuer: '发行商拒单',
    confirmed: '已锁定成交',
    settled: '已起息入存续',
  }[s];
}

function orderClass(s: OrderStatus) {
  if (s === 'confirmed' || s === 'settled') return 'teal';
  if (s === 'pending_approval' || s === 'pending_last_look' || s === 'repriced') return 'amber';
  if (s === 'rejected_internal' || s === 'declined_issuer') return 'danger';
  return '';
}
</script>
