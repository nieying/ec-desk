<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Last Look 终确认与证券发行（{{ saas.currentIssuerOrg?.name }}）</h1>
        <p>仅展示由本行出票的订单。买方接受报价后，发行商需按当下市场做最后确认、重报或拒单；成交后分配 ISIN 与 Valoren。</p>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>订单编号</th>
            <th>对手方</th>
            <th>产品与规模</th>
            <th>本行内部价</th>
            <th>状态</th>
            <th>ISIN / 操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ord in saas.visibleOrders" :key="ord.id">
            <td class="mono"><strong>{{ ord.code }}</strong></td>
            <td>EasyConnect 分销台</td>
            <td>
              <strong>{{ ord.productName }}</strong>
              <div class="mono hint">{{ ord.notional.toLocaleString() }} {{ ord.currency }}</div>
            </td>
            <td class="mono">{{ ord.nakedPrice }}%</td>
            <td><span class="badge" :class="ord.status === 'confirmed' || ord.status === 'settled' ? 'teal' : 'amber'">{{ ord.status }}</span></td>
            <td>
              <div v-if="ord.status === 'pending_last_look'" class="actions">
                <button class="teal-btn" type="button" @click="doLastLook(ord.id, 'confirm')">确认成交</button>
                <el-input v-model.number="repriceInputs[ord.id]" type="number" size="small" style="width: 96px" placeholder="重报对客价" />
                <button class="ghost" type="button" @click="doLastLook(ord.id, 'reprice')">重报</button>
                <button class="ghost danger" type="button" @click="doLastLook(ord.id, 'decline')">拒单</button>
              </div>
              <div v-else-if="ord.status === 'confirmed'" class="actions">
                <el-input v-model="isinInputs[ord.id]" size="small" placeholder="ISIN (如 XS29...)" style="width: 150px" />
                <button class="solid" type="button" @click="issueNote(ord.id)">分配 ISIN 并起息</button>
              </div>
              <span v-else class="mono hint">{{ ord.isin || '-' }}</span>
            </td>
          </tr>
          <tr v-if="!saas.visibleOrders.length">
            <td colspan="6" class="empty">本行暂无订单</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import {reactive, watchEffect} from 'vue';
import {ElMessage} from 'element-plus';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();
const repriceInputs = reactive<Record<string, number>>({});
const isinInputs = reactive<Record<string, string>>({});

watchEffect(() => {
  for (const o of saas.visibleOrders) {
    if (repriceInputs[o.id] == null) repriceInputs[o.id] = o.clientPrice;
    if (isinInputs[o.id] == null) isinInputs[o.id] = o.isin || `XS2900${o.code.slice(-4)}88`;
  }
});

async function doLastLook(id: string, action: 'confirm' | 'reprice' | 'decline') {
  try {
    await saas.lastLookOrder(id, action, repriceInputs[id]);
    ElMessage.success(action === 'confirm' ? '已确认成交' : action === 'reprice' ? '已重报价格给买方确认' : '已拒绝订单');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

async function issueNote(id: string) {
  try {
    await saas.assignIsinAndSettle(id, isinInputs[id] || '', '');
    ElMessage.success('已配发 ISIN 并转入计算代理人存续');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '起息失败');
  }
}
</script>
