<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>终端客户（End Client）与托管名录</h1>
        <p>终端投资人与托管行不登录系统，作为适当性校验、持仓归属和成交抄送对象保存在主数据中。</p>
      </div>
      <button class="solid" type="button" @click="drawerOpen = true">新增终端客户</button>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>客户名称</th>
            <th>类型</th>
            <th>风险等级</th>
            <th>PI 适当性</th>
            <th>负责投顾</th>
            <th>托管行 & 账号</th>
            <th>关联 IB</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in saas.visibleEndClients" :key="c.id">
            <td><strong>{{ c.name }}</strong></td>
            <td>{{ c.clientType }}</td>
            <td><span class="badge">{{ c.riskLevel }}</span></td>
            <td><span class="badge" :class="c.isPI ? 'teal' : 'danger'">{{ c.isPI ? '专业投资者' : '非PI' }}</span></td>
            <td>{{ c.advisorName }}</td>
            <td>
              <div>{{ custodianName(c.custodianOrgId) }}</div>
              <div class="mono hint">{{ c.custodianAccount }}</div>
            </td>
            <td class="hint">{{ c.ibOrgId ? `${ibName(c.ibOrgId)} (${c.ibRebateBps}bp)` : '-' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="drawerOpen" class="sheet-backdrop" @click="drawerOpen = false"></div>
    <aside v-if="drawerOpen" class="sheet">
      <h2>新增终端客户</h2>
      <label class="field"><span>客户名称</span><el-input v-model="form.name" placeholder="例如 Li Family Office" /></label>
      <label class="field">
        <span>客户类型</span>
        <el-select v-model="form.clientType" style="width: 100%">
          <el-option label="高净值个人 HNWI" value="HNWI" />
          <el-option label="家族信托 FamilyTrust" value="FamilyTrust" />
          <el-option label="基金 Fund" value="Fund" />
          <el-option label="企业 Corporate" value="Corporate" />
        </el-select>
      </label>
      <label class="field">
        <span>风险等级</span>
        <el-select v-model="form.riskLevel" style="width: 100%">
          <el-option label="Conservative" value="Conservative" />
          <el-option label="Balanced" value="Balanced" />
          <el-option label="Growth" value="Growth" />
          <el-option label="Aggressive" value="Aggressive" />
        </el-select>
      </label>
      <label class="field"><span>负责投顾</span><el-input v-model="form.advisorName" /></label>
      <label class="field">
        <span>托管行</span>
        <el-select v-model="form.custodianOrgId" style="width: 100%">
          <el-option v-for="cus in saas.custodianOrgs" :key="cus.id" :label="cus.name" :value="cus.id" />
        </el-select>
      </label>
      <label class="field"><span>托管账号</span><el-input v-model="form.custodianAccount" /></label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="drawerOpen = false">取消</button>
        <button class="solid" type="button" @click="saveClient">保存客户</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import {useSaasStore} from '@/stores/saas';
import type {EndClient} from '@ec-desk/shared';

const saas = useSaasStore();
const drawerOpen = ref(false);
const form = reactive<Omit<EndClient, 'id'>>({
  buyerOrgId: saas.session.buyerOrgId,
  name: '',
  clientType: 'FamilyTrust',
  riskLevel: 'Growth',
  isPI: true,
  custodianOrgId: 'cus-ubs',
  custodianAccount: 'CH93-0023-0000-01',
  advisorName: 'Alice PM',
});

function custodianName(id: string) {
  return saas.orgs.find((o) => o.id === id)?.name || id;
}

function ibName(id: string) {
  return saas.orgs.find((o) => o.id === id)?.name || id;
}

async function saveClient() {
  if (!form.name.trim()) {
    ElMessage.error('请填写客户名称');
    return;
  }
  try {
    await saas.addEndClient({...form, buyerOrgId: saas.session.buyerOrgId});
    ElMessage.success('终端客户已添加');
    drawerOpen.value = false;
    form.name = '';
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败');
  }
}
</script>
