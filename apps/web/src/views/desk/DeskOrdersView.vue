<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>全平台订单、风控与托管结算</h1>
        <p>支持录入外部谈妥与已发行二级再卖订单；跟踪内部审批、发行商 Last Look，并一键生成 ISIN 起息入存续。</p>
      </div>
      <button class="solid" type="button" @click="drawerOpen = true">录入外部 / 二级再卖订单</button>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>订单 / 来源</th>
            <th>买方 & 终端客户</th>
            <th>发行商 & 托管行</th>
            <th>产品与规模</th>
            <th>内部裸价 / UF / 对客价</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ord in saas.orders" :key="ord.id">
            <td>
              <strong class="mono">{{ ord.code }}</strong>
              <div><span class="badge">{{ ord.source }}</span></div>
            </td>
            <td>
              <strong>{{ ord.buyerOrgName }}</strong>
              <div class="hint">{{ ord.endClientName }}</div>
            </td>
            <td>
              <div>{{ ord.issuerName }}</div>
              <div class="hint">{{ ord.custodianName }}</div>
            </td>
            <td>
              <strong>{{ ord.productName }}</strong>
              <div class="mono hint">{{ ord.notional.toLocaleString() }} {{ ord.currency }}</div>
            </td>
            <td class="mono">
              裸 {{ ord.nakedPrice }}% · UF {{ ord.uf }}% · <strong class="teal">客 {{ ord.clientPrice }}%</strong>
            </td>
            <td>
              <span class="badge" :class="ord.status === 'settled' || ord.status === 'confirmed' ? 'teal' : 'amber'">
                {{ ord.status }}
              </span>
              <div v-if="ord.riskBlockedReason" class="hint danger">{{ ord.riskBlockedReason }}</div>
            </td>
            <td>
              <div class="actions">
                <button
                  v-if="ord.status === 'pending_approval'"
                  class="ghost"
                  type="button"
                  @click="saas.approveOrder(ord.id, true)"
                >
                  代确认风控通过
                </button>
                <button
                  v-if="ord.status === 'confirmed'"
                  class="teal-btn"
                  type="button"
                  @click="settleOrder(ord.id)"
                >
                  发托管指令并起息入存续
                </button>
                <span v-else-if="ord.isin" class="mono hint">{{ ord.isin }}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="drawerOpen" class="sheet-backdrop" @click="drawerOpen = false"></div>
    <aside v-if="drawerOpen" class="sheet">
      <h2>录入外部谈妥 / 二级再卖订单</h2>
      <label class="field">
        <span>订单来源</span>
        <el-select v-model="form.source" style="width: 100%">
          <el-option label="外面电话/邮件已经谈妥" value="external" />
          <el-option label="已发行票据二级再卖出" value="secondary" />
        </el-select>
      </label>
      <label class="field">
        <span>买方机构</span>
        <el-select v-model="form.buyerOrgId" style="width: 100%">
          <el-option v-for="b in saas.buyerOrgs" :key="b.id" :label="b.name" :value="b.id" />
        </el-select>
      </label>
      <label class="field">
        <span>终端客户</span>
        <el-select v-model="form.endClientId" style="width: 100%">
          <el-option v-for="c in saas.endClients" :key="c.id" :label="c.name" :value="c.id" />
        </el-select>
      </label>
      <label class="field">
        <span>出票发行商</span>
        <el-select v-model="form.issuerOrgId" style="width: 100%">
          <el-option v-for="i in saas.issuerOrgs" :key="i.id" :label="i.name" :value="i.id" />
        </el-select>
      </label>
      <div class="form-grid-2">
        <label class="field"><span>产品代码</span><el-input v-model="form.productCode" /></label>
        <label class="field"><span>名义本金</span><el-input v-model.number="form.notional" type="number" /></label>
        <label class="field"><span>内部裸价(%)</span><el-input v-model.number="form.nakedPrice" type="number" /></label>
        <label class="field"><span>UF(%)</span><el-input v-model.number="form.uf" type="number" /></label>
      </div>
      <label class="field"><span>对客价(%)</span><el-input v-model.number="form.clientPrice" type="number" /></label>
      <label v-if="form.source === 'secondary'" class="field"><span>存量 ISIN</span><el-input v-model="form.isin" /></label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="drawerOpen = false">取消</button>
        <button class="solid" type="button" @click="saveExternal">保存订单</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import {useSaasStore} from '@/stores/saas';
import type {OrderSource} from '@ec-desk/shared';

const saas = useSaasStore();
const drawerOpen = ref(false);
const form = reactive({
  source: 'external' as OrderSource,
  buyerOrgId: 'org-eam-1',
  endClientId: 'ec-1',
  issuerOrgId: 'org-jpm',
  productCode: 'FCN',
  productName: 'FCN',
  currency: 'USD',
  notional: 500_000,
  clientPrice: 99,
  nakedPrice: 97.8,
  uf: 1.2,
  isin: '',
  underlying: 'NVDA.US, AAPL.US',
  tenor: '6',
});

async function settleOrder(id: string) {
  try {
    await saas.assignIsinAndSettle(id, '', '');
    ElMessage.success('已配发 ISIN、抄送托管行，并将头寸转入存续跟踪');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '起息失败');
  }
}

async function saveExternal() {
  try {
    await saas.createOfflineOrSecondaryOrder({...form});
    ElMessage.success('订单已录入并完成确认');
    drawerOpen.value = false;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '录单失败');
  }
}
</script>
