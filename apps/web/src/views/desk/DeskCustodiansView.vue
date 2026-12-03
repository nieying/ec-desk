<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>托管行管理（Custodians）</h1>
        <p>
          维护终端客户与合约的交收托管行主数据，包括 SWIFT / BIC 代码、清算结算通道、司法辖区、支持交收币种以及成交确认与 ISIN 抄送邮箱。
        </p>
      </div>
      <div class="actions">
        <button
          v-if="auth.can('org:manage')"
          class="solid"
          type="button"
          data-testid="btn-open-create-custodian"
          @click="openCreate"
        >
          + 新增托管行
        </button>
      </div>
    </div>

    <MetricStrip :items="custodianMetrics" />

    <div class="filter-bar">
      <el-input
        v-model="keyword"
        placeholder="搜索托管行名称、SWIFT / BIC 或辖区..."
        clearable
        style="max-width: 300px"
      />
      <div class="sub-tabs" style="margin: 0">
        <button type="button" :class="{on: clearingFilter === ''}" @click="clearingFilter = ''">全部清算通道</button>
        <button type="button" :class="{on: clearingFilter === 'Euroclear'}" @click="clearingFilter = 'Euroclear'">Euroclear</button>
        <button type="button" :class="{on: clearingFilter === 'Clearstream'}" @click="clearingFilter = 'Clearstream'">Clearstream</button>
        <button type="button" :class="{on: clearingFilter === 'DTC'}" @click="clearingFilter = 'DTC'">DTC</button>
        <button type="button" :class="{on: clearingFilter === 'CMU'}" @click="clearingFilter = 'CMU'">CMU</button>
        <button type="button" :class="{on: clearingFilter === 'Multi'}" @click="clearingFilter = 'Multi'">Multi</button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>托管行简称 / 全称</th>
            <th>SWIFT / BIC</th>
            <th>清算系统 & 辖区</th>
            <th>支持交收币种</th>
            <th>结算抄送 / 联系邮箱</th>
            <th>关联客户 / 合约</th>
            <th>状态</th>
            <th v-if="auth.can('org:manage')">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="cus in filteredCustodians" :key="cus.id" :data-testid="`custodian-row-${cus.id}`">
            <td>
              <div class="name-cell">
                <strong class="short-title">{{ saas.orgLabel(cus) }}</strong>
              </div>
              <div v-if="cus.shortCode && cus.shortCode !== cus.name" class="hint" style="margin-top: 2px">
                {{ cus.name }}
              </div>
              <div class="mono hint" style="font-size: 11px">{{ cus.id }}</div>
            </td>
            <td class="mono">{{ cus.swiftBic || '-' }}</td>
            <td>
              <span class="badge indigo">{{ cus.clearingSystem || 'Euroclear' }}</span>
              <div class="hint" style="margin-top: 4px">{{ cus.jurisdiction || '未标注辖区' }}</div>
            </td>
            <td>
              <div class="ccy-list">
                <span v-for="ccy in cus.supportedCurrencies || ['USD']" :key="ccy" class="ccy-tag mono">
                  {{ ccy }}
                </span>
              </div>
            </td>
            <td>
              <div class="mono">{{ cus.settlementEmail || cus.contactEmail }}</div>
              <div v-if="cus.settlementEmail && cus.settlementEmail !== cus.contactEmail" class="hint mono">
                日常：{{ cus.contactEmail }}
              </div>
            </td>
            <td>
              <span>{{ clientCount(cus.id) }} 客户</span>
              <span class="hint"> · {{ contractCount(cus.id) }} 合约</span>
            </td>
            <td>
              <span class="badge" :class="cus.status === 'active' ? 'teal' : 'danger'">
                {{ cus.status === 'active' ? '正常准入' : '已暂停' }}
              </span>
            </td>
            <td v-if="auth.can('org:manage')">
              <div class="actions">
                <button
                  class="ghost btn-sm"
                  type="button"
                  :data-testid="`btn-edit-custodian-${cus.id}`"
                  @click="openEdit(cus)"
                >
                  编辑
                </button>
                <button
                  class="ghost btn-sm"
                  :class="{danger: cus.status === 'active'}"
                  type="button"
                  @click="toggleStatus(cus)"
                >
                  {{ cus.status === 'active' ? '暂停' : '恢复' }}
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="!filteredCustodians.length">
            <td :colspan="auth.can('org:manage') ? 8 : 7" class="empty">暂无符合条件的托管行记录</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="drawerOpen" class="sheet-backdrop" @click="drawerOpen = false"></div>
    <aside v-if="drawerOpen" class="sheet" data-testid="custodian-drawer">
      <h2>{{ editingId ? '编辑托管行' : '新增托管行' }}</h2>

      <div class="form-grid-2">
        <label class="field">
          <span>托管行简称（全站展示）*</span>
          <el-input
            v-model="form.shortCode"
            placeholder="例如 JB SG / UBS HK / DBS HK"
            data-testid="input-custodian-code"
          />
        </label>
        <label class="field">
          <span>托管行全称 *</span>
          <el-input
            v-model="form.name"
            placeholder="例如 Bank Julius Baer & Co. Ltd., Singapore Branch"
            data-testid="input-custodian-name"
          />
        </label>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>SWIFT / BIC 代码</span>
          <el-input
            v-model="form.swiftBic"
            placeholder="例如 HSBCHKHHHKH"
            data-testid="input-custodian-swift"
          />
        </label>
        <label class="field">
          <span>清算结算系统 *</span>
          <el-select v-model="form.clearingSystem" style="width: 100%" data-testid="select-custodian-clearing">
            <el-option label="Euroclear" value="Euroclear" />
            <el-option label="Clearstream" value="Clearstream" />
            <el-option label="DTC" value="DTC" />
            <el-option label="CMU" value="CMU" />
            <el-option label="Multi（多清算通道）" value="Multi" />
          </el-select>
        </label>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>托管司法辖区</span>
          <el-input
            v-model="form.jurisdiction"
            placeholder="如 Hong Kong / Singapore / Switzerland"
            data-testid="input-custodian-jurisdiction"
          />
        </label>
        <label class="field">
          <span>日常联系邮箱 *</span>
          <el-input
            v-model="form.contactEmail"
            placeholder="custody@bank.com"
            data-testid="input-custodian-email"
          />
        </label>
      </div>

      <label class="field">
        <span>成交确认与 ISIN 结算抄送邮箱</span>
        <el-input
          v-model="form.settlementEmail"
          placeholder="留空则默认同日常联系邮箱"
          data-testid="input-custodian-settlement-email"
        />
      </label>

      <div class="field">
        <span>支持交收币种（已选 {{ form.supportedCurrencies.length }} 种）</span>
        <div class="chips" style="margin-top: 6px">
          <button
            v-for="ccy in ALL_CURRENCIES"
            :key="ccy"
            type="button"
            class="atom"
            :class="{on: form.supportedCurrencies.includes(ccy)}"
            @click="toggleCurrency(ccy)"
          >
            {{ ccy }}
          </button>
        </div>
      </div>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="drawerOpen = false">取消</button>
        <button
          class="solid"
          type="button"
          :disabled="submitting"
          data-testid="btn-submit-custodian"
          @click="submit"
        >
          {{ submitting ? '保存中...' : editingId ? '保存修改' : '确认新增托管行' }}
        </button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import type {ClearingSystem, Organization} from '@ec-desk/shared';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const ALL_CURRENCIES = ['USD', 'HKD', 'EUR', 'SGD', 'CHF', 'GBP', 'JPY', 'CNH', 'AUD'];

const auth = useAuthStore();
const saas = useSaasStore();

const keyword = ref('');
const clearingFilter = ref<'' | ClearingSystem>('');

const custodianMetrics = computed<MetricStripItem[]>(() => [
  {
    key: 'active',
    label: '活跃托管行',
    value: activeCustodians.value.length,
    suffix: `/${saas.custodianOrgs.length}`,
    tone: 'teal',
    clickable: false,
  },
  {
    key: 'clearing',
    label: '覆盖清算系统',
    value: uniqueClearingSystems.value.length,
    tone: 'indigo',
    hint: uniqueClearingSystems.value.join(' / ') || '-',
    clickable: false,
  },
  {key: 'clients', label: '关联终端客户', value: linkedClientTotal.value, tone: 'amber', clickable: false},
  {key: 'contracts', label: '关联合约条数', value: linkedContractTotal.value, tone: 'neutral', clickable: false},
]);
const drawerOpen = ref(false);
const editingId = ref<string | null>(null);
const submitting = ref(false);

const form = reactive({
  name: '',
  shortCode: '',
  swiftBic: '',
  clearingSystem: 'Euroclear' as ClearingSystem,
  jurisdiction: '',
  contactEmail: '',
  settlementEmail: '',
  supportedCurrencies: ['USD', 'HKD', 'EUR', 'SGD'] as string[],
});

const activeCustodians = computed(() => saas.custodianOrgs.filter((o) => o.status === 'active'));
const uniqueClearingSystems = computed(() =>
  Array.from(new Set(activeCustodians.value.map((o) => o.clearingSystem || 'Euroclear'))),
);
const linkedClientTotal = computed(() => saas.endClients.length);
const linkedContractTotal = computed(
  () => saas.contracts.filter((c) => c.custodianOrgIds && c.custodianOrgIds.length > 0).length,
);

const filteredCustodians = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return saas.custodianOrgs.filter((o) => {
    if (clearingFilter.value && (o.clearingSystem || 'Euroclear') !== clearingFilter.value) {
      return false;
    }
    if (!kw) return true;
    return (
      o.name.toLowerCase().includes(kw) ||
      (o.shortCode || '').toLowerCase().includes(kw) ||
      (o.swiftBic || '').toLowerCase().includes(kw) ||
      (o.jurisdiction || '').toLowerCase().includes(kw) ||
      o.contactEmail.toLowerCase().includes(kw)
    );
  });
});

function clientCount(cusId: string) {
  return saas.endClients.filter((c) => c.custodianOrgId === cusId).length;
}

function contractCount(cusId: string) {
  return saas.contracts.filter((c) => (c.custodianOrgIds || []).includes(cusId)).length;
}

function openCreate() {
  editingId.value = null;
  form.name = '';
  form.shortCode = '';
  form.swiftBic = '';
  form.clearingSystem = 'Euroclear';
  form.jurisdiction = 'Hong Kong';
  form.contactEmail = '';
  form.settlementEmail = '';
  form.supportedCurrencies = ['USD', 'HKD', 'EUR', 'SGD'];
  drawerOpen.value = true;
}

function openEdit(cus: Organization) {
  editingId.value = cus.id;
  form.name = cus.name;
  form.shortCode = cus.shortCode || '';
  form.swiftBic = cus.swiftBic || '';
  form.clearingSystem = cus.clearingSystem || 'Euroclear';
  form.jurisdiction = cus.jurisdiction || '';
  form.contactEmail = cus.contactEmail;
  form.settlementEmail = cus.settlementEmail || '';
  form.supportedCurrencies = [...(cus.supportedCurrencies || ['USD'])];
  drawerOpen.value = true;
}

function toggleCurrency(ccy: string) {
  const idx = form.supportedCurrencies.indexOf(ccy);
  if (idx >= 0) form.supportedCurrencies.splice(idx, 1);
  else form.supportedCurrencies.push(ccy);
}

async function toggleStatus(cus: Organization) {
  try {
    const next = cus.status === 'active' ? 'suspended' : 'active';
    await saas.updateOrganization(cus.id, {status: next});
    ElMessage.success(next === 'active' ? `已恢复托管行 ${cus.name}` : `已暂停托管行 ${cus.name}`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '状态切换失败');
  }
}

async function submit() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写托管行名称');
    return;
  }
  if (!form.contactEmail.trim() || !form.contactEmail.includes('@')) {
    ElMessage.warning('请填写有效的联系邮箱');
    return;
  }
  if (!form.supportedCurrencies.length) {
    ElMessage.warning('请至少选择一种支持交收币种');
    return;
  }
  submitting.value = true;
  try {
    if (editingId.value) {
      await saas.updateOrganization(editingId.value, {
        name: form.name.trim(),
        shortCode: form.shortCode.trim(),
        swiftBic: form.swiftBic.trim(),
        clearingSystem: form.clearingSystem,
        jurisdiction: form.jurisdiction.trim(),
        contactEmail: form.contactEmail.trim(),
        settlementEmail: form.settlementEmail.trim() || form.contactEmail.trim(),
        supportedCurrencies: [...form.supportedCurrencies],
      });
      ElMessage.success('托管行配置已保存');
    } else {
      const res = await saas.createOrganization({
        name: form.name.trim(),
        shortCode: form.shortCode.trim(),
        roleType: 'custodian',
        swiftBic: form.swiftBic.trim(),
        clearingSystem: form.clearingSystem,
        jurisdiction: form.jurisdiction.trim(),
        contactEmail: form.contactEmail.trim(),
        settlementEmail: form.settlementEmail.trim() || form.contactEmail.trim(),
        supportedCurrencies: [...form.supportedCurrencies],
      });
      ElMessage.success(`已新增托管行 ${res.org.name}`);
    }
    drawerOpen.value = false;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.name-cell {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.code-pill {
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--ink);
  border: 1px solid var(--line);
  font-size: 12px;
  font-weight: 600;
}

.ccy-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.ccy-tag {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--ink);
  border: 1px solid var(--line);
  font-size: 11px;
  font-weight: 600;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>
