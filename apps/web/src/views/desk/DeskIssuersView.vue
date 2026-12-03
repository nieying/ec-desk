<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>发行商管理（Issuers）</h1>
        <p>
          维护出票银行准入档案、主体信用评级、报价接入通道（FIX/API 直连或 Email/人工）、支持定价产品清单与未到期敞口上限，并可一键开通发行商报价员账号。
        </p>
      </div>
      <div class="actions">
        <button
          v-if="auth.can('org:manage')"
          class="solid"
          type="button"
          data-testid="btn-open-create-issuer"
          @click="openCreate"
        >
          + 新增发行商
        </button>
      </div>
    </div>

    <div v-if="createdCred" class="cred-banner" data-testid="issuer-created-cred">
      <div>
        <strong>发行商 {{ createdCred.orgName }} 已创建，首任报价员账号已开通</strong>
        <div class="hint" style="margin-top: 4px">
          登录邮箱：<span class="mono">{{ createdCred.email }}</span> · 岗位：发行商报价员（issuer_quoter） · 一次性初始密码：
          <span class="mono pwd-chip">{{ createdCred.tempPassword }}</span>
        </div>
      </div>
      <div class="actions">
        <button class="ghost btn-sm" type="button" @click="copyCred">复制账号密码</button>
        <button class="ghost btn-sm" type="button" @click="createdCred = null">关闭</button>
      </div>
    </div>

    <MetricStrip :items="issuerMetrics" />

    <div class="filter-bar">
      <el-input
        v-model="keyword"
        placeholder="搜索发行商名称、代码或评级..."
        clearable
        style="max-width: 280px"
      />
      <div class="sub-tabs" style="margin: 0">
        <button type="button" :class="{on: channelFilter === ''}" @click="channelFilter = ''">全部通道</button>
        <button type="button" :class="{on: channelFilter === 'FIX_API'}" @click="channelFilter = 'FIX_API'">FIX / API 直连</button>
        <button type="button" :class="{on: channelFilter === 'EMAIL'}" @click="channelFilter = 'EMAIL'">Email 询价</button>
        <button type="button" :class="{on: channelFilter === 'MANUAL'}" @click="channelFilter = 'MANUAL'">人工报价</button>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="iss in filteredIssuers" :key="iss.id" class="card-panel" :data-testid="`issuer-card-${iss.id}`">
        <div class="row-top">
          <div class="title-block">
            <div class="title-line">
              <strong class="short-title">{{ saas.orgLabel(iss) }}</strong>
              <span v-if="iss.shortCode && iss.shortCode !== iss.name" class="full-name-sub">{{ iss.name }}</span>
              <span v-if="iss.creditRating" class="badge indigo">{{ iss.creditRating }}</span>
              <span class="badge" :class="channelBadgeClass(iss.quoteChannel)">
                {{ channelLabel(iss.quoteChannel) }}
              </span>
              <span class="badge" :class="iss.status === 'active' ? 'teal' : 'danger'">
                {{ iss.status === 'active' ? '正常准入' : '已暂停' }}
              </span>
            </div>
            <div class="hint" style="margin-top: 4px">
              定价邮箱：<span class="mono">{{ iss.contactEmail }}</span>
              · 关联合约 {{ relatedContractCount(iss.id) }} 条
              · 机构 ID：<span class="mono">{{ iss.id }}</span>
            </div>
          </div>
          <div class="actions">
            <button
              v-if="auth.can('org:manage')"
              class="ghost btn-sm"
              type="button"
              :data-testid="`btn-edit-issuer-${iss.id}`"
              @click="openEdit(iss)"
            >
              编辑配置
            </button>
            <button
              v-if="auth.can('org:manage')"
              class="ghost btn-sm"
              :class="{danger: iss.status === 'active'}"
              type="button"
              @click="toggleStatus(iss)"
            >
              {{ iss.status === 'active' ? '暂停出票' : '恢复准入' }}
            </button>
          </div>
        </div>

        <div class="exposure-box">
          <div class="exposure-head">
            <span>未到期敞口占用（Counterparty Exposure）</span>
            <span class="mono">
              已用 {{ formatUsd(iss.usedCreditUsd || 0) }} / 上限 {{ formatUsd(iss.creditLimitUsd || 0) }}
              （{{ utilizationPct(iss) }}%）
            </span>
          </div>
          <div class="exposure-track">
            <div
              class="exposure-fill"
              :class="{warn: utilizationPct(iss) >= 70, danger: utilizationPct(iss) >= 90}"
              :style="{width: `${Math.min(100, utilizationPct(iss))}%`}"
            ></div>
          </div>
        </div>

        <div class="prod-section">
          <div class="prod-label">
            <span>支持定价 / 出票产品（已启用 {{ (iss.supportedProducts || []).length }} / {{ catalog.products.length }}）</span>
            <div class="actions">
              <button
                v-if="auth.can('org:manage')"
                class="ghost btn-xs"
                type="button"
                @click="toggleExpandProducts(iss.id)"
              >
                {{ expandedProductOrgs.has(iss.id) ? '收起产品配置' : '配置全部产品' }}
              </button>
            </div>
          </div>
          <div v-if="expandedProductOrgs.has(iss.id)" class="chips">
            <button
              v-for="prod in catalog.products"
              :key="prod.code"
              type="button"
              class="atom"
              :class="{on: isProductSupported(iss, prod.code)}"
              :disabled="!auth.can('org:manage')"
              @click="toggleSupportedProduct(iss.id, prod.code)"
            >
              {{ prod.code }}
            </button>
          </div>
          <div v-else class="chips">
            <span
              v-for="code in iss.supportedProducts || []"
              :key="code"
              class="code-pill mono"
            >
              {{ code }}
            </span>
            <span v-if="!(iss.supportedProducts || []).length" class="hint">暂未启用任何产品</span>
          </div>
        </div>
      </div>

      <div v-if="!filteredIssuers.length" class="card-panel empty-box">
        暂无符合条件的发行商记录
      </div>
    </div>

    <div v-if="drawerOpen" class="sheet-backdrop" @click="drawerOpen = false"></div>
    <aside v-if="drawerOpen" class="sheet" data-testid="issuer-drawer">
      <h2>{{ editingId ? '编辑发行商配置' : '新增发行商' }}</h2>

      <div class="form-grid-2">
        <label class="field">
          <span>发行商简称（全站展示）*</span>
          <el-input
            v-model="form.shortCode"
            placeholder="如 BNP / JPM / Citic CLSA / DBS"
            data-testid="input-issuer-code"
          />
        </label>
        <label class="field">
          <span>发行商全称 *</span>
          <el-input
            v-model="form.name"
            placeholder="例如 BNP Paribas"
            data-testid="input-issuer-name"
          />
        </label>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>主体信用评级</span>
          <el-input
            v-model="form.creditRating"
            placeholder="如 A (S&P) / A1"
            data-testid="input-issuer-rating"
          />
        </label>
        <label class="field">
          <span>报价接入通道 *</span>
          <el-select v-model="form.quoteChannel" style="width: 100%" data-testid="select-issuer-channel">
            <el-option label="FIX / API 电子直连（自动模拟回价）" value="FIX_API" />
            <el-option label="Email 路由（建待回价单）" value="EMAIL" />
            <el-option label="人工报价 / 电话代录（建待回价单）" value="MANUAL" />
          </el-select>
        </label>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>定价 / 交易联系邮箱 *</span>
          <el-input
            v-model="form.contactEmail"
            placeholder="sp-desk@bank.com"
            data-testid="input-issuer-email"
          />
        </label>
        <label class="field">
          <span>未到期敞口上限（USD）</span>
          <el-input
            v-model.number="form.creditLimitUsd"
            type="number"
            :min="0"
            :step="5000000"
            data-testid="input-issuer-limit"
          />
        </label>
      </div>

      <div class="field">
        <div class="prod-label" style="margin-bottom: 6px">
          <span>支持定价 / 出票的产品（已选 {{ form.supportedProducts.length }} 个）</span>
          <div class="actions">
            <button class="ghost btn-xs" type="button" @click="selectAllProducts">全选</button>
            <button class="ghost btn-xs" type="button" @click="form.supportedProducts = []">清空</button>
          </div>
        </div>
        <div class="chips">
          <button
            v-for="prod in catalog.products"
            :key="prod.code"
            type="button"
            class="atom"
            :class="{on: form.supportedProducts.includes(prod.code)}"
            @click="toggleFormProduct(prod.code)"
          >
            {{ prod.code }}
          </button>
        </div>
      </div>

      <div v-if="!editingId" class="quoter-box">
        <div class="quoter-toggle">
          <div>
            <strong>同步开通首任发行商报价员账号</strong>
            <div class="hint">开通后该发行商可登录发行商工作台接收询价与 Last Look</div>
          </div>
          <el-switch v-model="form.createQuoter" data-testid="switch-issuer-quoter" />
        </div>
        <div v-if="form.createQuoter" class="form-grid-2" style="margin-top: 10px">
          <label class="field">
            <span>报价员姓名 *</span>
            <el-input
              v-model="form.quoterName"
              placeholder="例如 Alex Chen (SG Desk)"
              data-testid="input-issuer-quoter-name"
            />
          </label>
          <label class="field">
            <span>报价员登录邮箱 *</span>
            <el-input
              v-model="form.quoterEmail"
              placeholder="quoter@sgcib.com"
              data-testid="input-issuer-quoter-email"
            />
          </label>
        </div>
      </div>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="drawerOpen = false">取消</button>
        <button
          class="solid"
          type="button"
          :disabled="submitting"
          data-testid="btn-submit-issuer"
          @click="submit"
        >
          {{ submitting ? '保存中...' : editingId ? '保存修改' : '确认新增发行商' }}
        </button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import type {IssuerQuoteChannel, Organization} from '@ec-desk/shared';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const catalog = useCatalog();
const saas = useSaasStore();

const keyword = ref('');
const channelFilter = ref<'' | IssuerQuoteChannel>('');

const issuerMetrics = computed<MetricStripItem[]>(() => [
  {
    key: 'active',
    label: '活跃发行商',
    value: activeIssuers.value.length,
    suffix: `/${saas.issuerOrgs.length}`,
    tone: 'teal',
    clickable: false,
  },
  {key: 'fix', label: 'FIX / API 直连', value: fixChannelCount.value, tone: 'indigo', clickable: false},
  {key: 'limit', label: '总敞口上限', value: formatUsdShort(totalCreditLimit.value), tone: 'neutral', clickable: false},
  {
    key: 'used',
    label: '已用敞口',
    value: formatUsdShort(totalUsedCredit.value),
    suffix: `(${overallUtilizationPct.value}%)`,
    tone: 'amber',
    clickable: false,
  },
]);
const drawerOpen = ref(false);
const editingId = ref<string | null>(null);
const submitting = ref(false);
const createdCred = ref<{orgName: string; email: string; tempPassword: string} | null>(null);
const expandedProductOrgs = ref<Set<string>>(new Set());

function toggleExpandProducts(orgId: string) {
  const next = new Set(expandedProductOrgs.value);
  if (next.has(orgId)) next.delete(orgId);
  else next.add(orgId);
  expandedProductOrgs.value = next;
}

const form = reactive({
  name: '',
  shortCode: '',
  creditRating: '',
  quoteChannel: 'FIX_API' as IssuerQuoteChannel,
  contactEmail: '',
  creditLimitUsd: 50_000_000,
  supportedProducts: [] as string[],
  createQuoter: false,
  quoterName: '',
  quoterEmail: '',
});

const activeIssuers = computed(() => saas.issuerOrgs.filter((o) => o.status === 'active'));
const fixChannelCount = computed(
  () => activeIssuers.value.filter((o) => !o.quoteChannel || o.quoteChannel === 'FIX_API').length,
);
const totalCreditLimit = computed(() =>
  saas.issuerOrgs.reduce((acc, o) => acc + (o.creditLimitUsd || 0), 0),
);
const totalUsedCredit = computed(() =>
  saas.issuerOrgs.reduce((acc, o) => acc + (o.usedCreditUsd || 0), 0),
);
const overallUtilizationPct = computed(() => {
  if (!totalCreditLimit.value) return '0.0';
  return ((totalUsedCredit.value / totalCreditLimit.value) * 100).toFixed(1);
});

const filteredIssuers = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return saas.issuerOrgs.filter((o) => {
    if (channelFilter.value) {
      const ch = o.quoteChannel || 'FIX_API';
      if (ch !== channelFilter.value) return false;
    }
    if (!kw) return true;
    return (
      o.name.toLowerCase().includes(kw) ||
      (o.shortCode || '').toLowerCase().includes(kw) ||
      (o.creditRating || '').toLowerCase().includes(kw) ||
      o.contactEmail.toLowerCase().includes(kw)
    );
  });
});

function channelLabel(ch?: IssuerQuoteChannel) {
  if (ch === 'EMAIL') return 'Email 路由';
  if (ch === 'MANUAL') return '人工报价';
  return 'FIX / API 直连';
}

function channelBadgeClass(ch?: IssuerQuoteChannel) {
  if (ch === 'EMAIL') return 'amber';
  if (ch === 'MANUAL') return '';
  return 'teal';
}

function utilizationPct(org: Organization) {
  if (!org.creditLimitUsd) return 0;
  return Number((((org.usedCreditUsd || 0) / org.creditLimitUsd) * 100).toFixed(1));
}

function formatUsd(val: number) {
  return `USD ${Math.round(val).toLocaleString('en-US')}`;
}

function formatUsdShort(val: number) {
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  return `$${Math.round(val).toLocaleString('en-US')}`;
}

function relatedContractCount(issuerId: string) {
  return saas.contracts.filter((c) => c.status === 'active' && c.issuerOrgIds.includes(issuerId)).length;
}

function isProductSupported(org: Organization, code: string) {
  return (org.supportedProducts || []).includes(code);
}

function openCreate() {
  editingId.value = null;
  form.name = '';
  form.shortCode = '';
  form.creditRating = 'A+ (S&P) / Aa3';
  form.quoteChannel = 'FIX_API';
  form.contactEmail = '';
  form.creditLimitUsd = 50_000_000;
  form.supportedProducts = catalog.products.map((p) => p.code);
  form.createQuoter = false;
  form.quoterName = '';
  form.quoterEmail = '';
  drawerOpen.value = true;
}

function openEdit(org: Organization) {
  editingId.value = org.id;
  form.name = org.name;
  form.shortCode = org.shortCode || '';
  form.creditRating = org.creditRating || '';
  form.quoteChannel = org.quoteChannel || 'FIX_API';
  form.contactEmail = org.contactEmail;
  form.creditLimitUsd = org.creditLimitUsd ?? 50_000_000;
  form.supportedProducts = [...(org.supportedProducts || [])];
  form.createQuoter = false;
  drawerOpen.value = true;
}

function selectAllProducts() {
  form.supportedProducts = catalog.products.map((p) => p.code);
}

function toggleFormProduct(code: string) {
  const idx = form.supportedProducts.indexOf(code);
  if (idx >= 0) form.supportedProducts.splice(idx, 1);
  else form.supportedProducts.push(code);
}

async function toggleSupportedProduct(orgId: string, code: string) {
  try {
    await saas.toggleOrgProduct(orgId, code);
    ElMessage.success('已更新发行商支持产品');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

async function toggleStatus(org: Organization) {
  try {
    const next = org.status === 'active' ? 'suspended' : 'active';
    await saas.updateOrganization(org.id, {status: next});
    ElMessage.success(next === 'active' ? `已恢复 ${org.name} 准入` : `已暂停 ${org.name} 出票`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '状态切换失败');
  }
}

async function submit() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写发行商名称');
    return;
  }
  if (!form.contactEmail.trim() || !form.contactEmail.includes('@')) {
    ElMessage.warning('请填写有效的定价联系邮箱');
    return;
  }
  submitting.value = true;
  try {
    if (editingId.value) {
      await saas.updateOrganization(editingId.value, {
        name: form.name.trim(),
        shortCode: form.shortCode.trim(),
        creditRating: form.creditRating.trim(),
        quoteChannel: form.quoteChannel,
        contactEmail: form.contactEmail.trim(),
        creditLimitUsd: Number(form.creditLimitUsd || 0),
        supportedProducts: [...form.supportedProducts],
      });
      ElMessage.success('发行商配置已保存');
    } else {
      const res = await saas.createOrganization({
        name: form.name.trim(),
        shortCode: form.shortCode.trim(),
        roleType: 'issuer',
        creditRating: form.creditRating.trim(),
        quoteChannel: form.quoteChannel,
        contactEmail: form.contactEmail.trim(),
        creditLimitUsd: Number(form.creditLimitUsd || 0),
        supportedProducts: [...form.supportedProducts],
        initialAdmin: form.createQuoter
          ? {
              displayName: form.quoterName.trim(),
              email: form.quoterEmail.trim(),
            }
          : undefined,
      });
      if (res.adminUser && res.tempPassword) {
        createdCred.value = {
          orgName: res.org.name,
          email: res.adminUser.email,
          tempPassword: res.tempPassword,
        };
      }
      ElMessage.success(`已新增发行商 ${res.org.name}`);
    }
    drawerOpen.value = false;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败');
  } finally {
    submitting.value = false;
  }
}

async function copyCred() {
  if (!createdCred.value) return;
  const text = `发行商: ${createdCred.value.orgName}\n邮箱: ${createdCred.value.email}\n初始密码: ${createdCred.value.tempPassword}`;
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success('已复制到剪贴板');
  } catch {
    ElMessage.info(text);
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

.cred-banner {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  margin-bottom: 16px;
  border-radius: 10px;
  border: 1px solid var(--teal);
  background: var(--surface-2);
}

.pwd-chip {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 600;
}

.title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.short-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}

.full-name-sub {
  font-size: 12px;
  color: var(--ink-3, #64748b);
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

.exposure-box {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--surface-2);
  border: 1px solid var(--line);
}

.exposure-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-2, var(--ink));
  margin-bottom: 6px;
}

.exposure-track {
  height: 7px;
  border-radius: 99px;
  background: var(--surface-3);
  overflow: hidden;
}

.exposure-fill {
  height: 100%;
  border-radius: 99px;
  background: var(--teal, #0d9488);
  transition: width 0.25s ease;
}

.exposure-fill.warn {
  background: #d97706;
}

.exposure-fill.danger {
  background: #dc2626;
}

.prod-section {
  margin-top: 12px;
}

.prod-label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  margin-bottom: 8px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.quoter-box {
  margin-top: 14px;
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}

.quoter-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.btn-xs {
  padding: 2px 8px;
  font-size: 12px;
}

.empty-box {
  text-align: center;
  color: var(--ink-3, #64748b);
  padding: 32px;
}
</style>
