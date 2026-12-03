<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>发行商合约配置 · {{ auth.user?.orgName }}</h1>
        <p>
          按<strong>每家发行商逐行管理签约通道</strong>：平台分销通道由平台分销台开通；本机构管理员可针对全平台全部
          {{ activeIssuers.length }} 家活跃发行商自主配置<strong>自有直签通道</strong>（独立设定直签账号、默认 UF、询价/下单权限、适用产品与交收托管行），同一发行商支持双通道并行比价。
        </p>
      </div>
      <div class="actions">
        <button
          v-if="auth.can('contract:manage')"
          class="solid"
          type="button"
          data-testid="btn-open-create-contract"
          @click="openOwnDrawer()"
        >
          + 新增自有直签发行商
        </button>
      </div>
    </div>

    <MetricStrip
      :items="contractMetrics"
      :active-key="statusFilter"
      @select="onContractMetricSelect"
    />

    <div class="filter-bar">
      <el-input
        v-model="keyword"
        placeholder="搜索发行商简称、全称或直签账号（如 BNP / JPM / DBS）..."
        clearable
        style="max-width: 340px"
      />
      <div class="sub-tabs" style="margin: 0">
        <button type="button" :class="{on: statusFilter === 'all'}" @click="statusFilter = 'all'">
          全部 ({{ issuerRows.length }})
        </button>
        <button type="button" :class="{on: statusFilter === 'connected'}" @click="statusFilter = 'connected'">
          已开通 ({{ connectedIssuerCount }})
        </button>
        <button type="button" :class="{on: statusFilter === 'platform'}" @click="statusFilter = 'platform'">
          平台分销 ({{ platformContracts.length }})
        </button>
        <button type="button" :class="{on: statusFilter === 'own'}" @click="statusFilter = 'own'">
          自有直签 ({{ ownContracts.length }})
        </button>
        <button type="button" :class="{on: statusFilter === 'dual'}" @click="statusFilter = 'dual'">
          双通道 ({{ dualChannelCount }})
        </button>
        <button type="button" :class="{on: statusFilter === 'none'}" @click="statusFilter = 'none'">
          未开通 ({{ issuerRows.length - connectedIssuerCount }})
        </button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th style="min-width: 190px">发行商（简称 / 全称）</th>
            <th style="min-width: 240px">平台分销通道（S&amp;P）</th>
            <th style="min-width: 270px">机构自有直签通道（买方自主配置）</th>
            <th style="min-width: 190px">适用产品 & 默认托管行</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in filteredRows"
            :key="row.issuer.id"
            :data-testid="`issuer-matrix-row-${row.issuer.id}`"
          >
            <td>
              <div class="issuer-head">
                <strong class="issuer-short">{{ saas.orgLabel(row.issuer) }}</strong>
                <span v-if="row.platform && row.own" class="badge indigo">双通道</span>
                <span v-if="row.issuer.creditRating" class="rating-pill">{{ row.issuer.creditRating }}</span>
              </div>
              <div v-if="row.issuer.shortCode && row.issuer.shortCode !== row.issuer.name" class="hint">
                {{ row.issuer.name }}
              </div>
              <div class="hint mono" style="font-size: 11px; margin-top: 2px">
                支持 {{ (row.issuer.supportedProducts || []).length }} 款产品 ·
                {{ row.issuer.quoteChannel === 'EMAIL' ? 'Email' : row.issuer.quoteChannel === 'MANUAL' ? '人工' : 'FIX / API' }}
              </div>
            </td>

            <!-- 平台分销通道列 -->
            <td>
              <div v-if="row.platform" class="channel-cell">
                <div class="channel-top">
                  <span class="badge" :class="row.platform.status === 'active' ? 'teal' : 'danger'">
                    {{ row.platform.status === 'active' ? '已开通' : '已停用' }}
                  </span>
                  <strong class="mono teal">{{ row.platform.defaultUfBps }} bps</strong>
                  <span class="perm-pill" :class="{off: !row.platform.allowQuote}">
                    {{ row.platform.allowQuote ? '可询价' : '禁询价' }}
                  </span>
                  <span class="perm-pill" :class="{off: !row.platform.allowOrder, warn: !row.platform.allowOrder}">
                    {{ row.platform.allowOrder ? '可下单' : '仅询价' }}
                  </span>
                </div>
                <div class="hint" style="margin-top: 4px">
                  {{ row.platform.lastLookEnabled ? 'Last Look 开启' : '直通模式' }} · 生效 {{ row.platform.effectiveDate }}
                </div>
                <div v-if="auth.can('contract:manage')" class="cell-actions">
                  <button class="ghost btn-xs" type="button" @click="openPlatformAdjustDrawer(row.platform)">
                    调整托管/产品
                  </button>
                  <button
                    class="ghost btn-xs"
                    :class="{danger: row.platform.status === 'active'}"
                    type="button"
                    @click="toggleStatus(row.platform)"
                  >
                    {{ row.platform.status === 'active' ? '停用' : '启用' }}
                  </button>
                </div>
              </div>
              <div v-else class="hint">
                平台未开通分销通道
                <div style="font-size: 11px; margin-top: 2px">如需借用平台通道请联系平台管理员</div>
              </div>
            </td>

            <!-- 机构自有直签通道列 -->
            <td>
              <div v-if="row.own" class="channel-cell">
                <div class="channel-top">
                  <span class="badge" :class="row.own.status === 'active' ? 'indigo' : 'danger'">
                    {{ row.own.status === 'active' ? '自有已签' : '已停用' }}
                  </span>
                  <strong class="mono">{{ row.own.defaultUfBps }} bps</strong>
                  <span class="perm-pill" :class="{off: !row.own.allowQuote}">
                    {{ row.own.allowQuote ? '可询价' : '禁询价' }}
                  </span>
                  <span class="perm-pill" :class="{off: !row.own.allowOrder, warn: !row.own.allowOrder}">
                    {{ row.own.allowOrder ? '可下单' : '仅询价' }}
                  </span>
                </div>
                <div class="hint" style="margin-top: 4px">
                  <span v-if="row.own.channelAccount" class="mono">账号 {{ row.own.channelAccount }} · </span>
                  {{ row.own.lastLookEnabled ? 'Last Look' : '直通' }} · {{ row.own.effectiveDate }}
                </div>
                <div v-if="auth.can('contract:manage')" class="cell-actions">
                  <button
                    class="ghost btn-xs"
                    type="button"
                    :data-testid="`btn-edit-own-${row.issuer.id}`"
                    @click="openOwnDrawer(row.issuer.id, row.own)"
                  >
                    编辑
                  </button>
                  <button
                    class="ghost btn-xs"
                    :class="{danger: row.own.status === 'active'}"
                    type="button"
                    @click="toggleStatus(row.own)"
                  >
                    {{ row.own.status === 'active' ? '停用' : '启用' }}
                  </button>
                  <button class="ghost btn-xs danger" type="button" @click="removeContract(row.own)">
                    删除
                  </button>
                </div>
              </div>
              <div v-else>
                <button
                  v-if="auth.can('contract:manage')"
                  class="ghost btn-sm"
                  type="button"
                  :data-testid="`btn-config-own-${row.issuer.id}`"
                  @click="openOwnDrawer(row.issuer.id)"
                >
                  + 配置 {{ saas.orgLabel(row.issuer) }} 自有直签
                </button>
                <span v-else class="hint">未配置自有直签</span>
              </div>
            </td>

            <!-- 适用产品 & 托管行汇总列 -->
            <td>
              <template v-if="row.platform || row.own">
                <div class="hint">
                  产品：<strong>{{ mergedProductCount(row) }}</strong> 款
                </div>
                <div class="mini-tags" style="margin-top: 4px">
                  <span v-for="code in mergedProductPreview(row)" :key="code" class="mini-tag mono">{{ code }}</span>
                  <span v-if="mergedProductCount(row) > 5" class="mini-tag">+{{ mergedProductCount(row) - 5 }}</span>
                </div>
                <div class="hint" style="margin-top: 6px">
                  托管行：<strong>{{ mergedCustodiansText(row) }}</strong>
                </div>
              </template>
              <span v-else class="hint">-</span>
            </td>
          </tr>
          <tr v-if="!filteredRows.length">
            <td colspan="4" class="empty">暂无匹配的发行商记录</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 单家发行商合约配置抽屉 -->
    <div v-if="drawerOpen" class="sheet-backdrop" @click="drawerOpen = false"></div>
    <aside v-if="drawerOpen" class="sheet" data-testid="contract-drawer">
      <h2>
        {{
          drawerMode === 'platform'
            ? `调整平台分销通道 · ${saas.issuerLabel(form.issuerOrgId)}`
            : editingId
              ? `编辑自有直签通道 · ${saas.issuerLabel(form.issuerOrgId)}`
              : '配置机构自有直签发行商'
        }}
      </h2>
      <p class="hint">
        <template v-if="drawerMode === 'platform'">
          平台分销通道的费率与开通权限由分销台维护，本机构管理员可调整默认交收托管行与适用产品子集。
        </template>
        <template v-else>
          每条自有合约对应<strong>单一发行商</strong>，可独立设定该银行的直签账号、默认 UF、允许询价/下单权限、适用产品与默认托管行。
        </template>
      </p>

      <div class="field-row" style="margin-top: 12px">
        <label class="field">
          <span>目标发行商 *</span>
          <el-select
            v-model="form.issuerOrgId"
            filterable
            :disabled="Boolean(editingId)"
            placeholder="搜索并选择发行商（如 BNP / DBS / JPM）"
            style="width: 100%"
            data-testid="select-contract-issuer"
          >
            <el-option
              v-for="iss in selectableOwnIssuers"
              :key="iss.id"
              :label="saas.orgLabel(iss)"
              :value="iss.id"
            >
              <span>{{ saas.orgLabel(iss) }}</span>
              <span style="float: right; color: var(--el-text-color-secondary); font-size: 12px">
                {{ iss.name }}
              </span>
            </el-option>
          </el-select>
        </label>
        <label class="field">
          <span>合约显示名称（留空自动生成）</span>
          <el-input
            v-model="form.name"
            :placeholder="`${saas.issuerLabel(form.issuerOrgId, '发行商')} · ${drawerMode === 'own' ? '自有直签' : '平台分销'}`"
            data-testid="input-contract-name"
          />
        </label>
      </div>

      <div v-if="drawerMode === 'own'" class="field-row">
        <label class="field">
          <span>直签协议号 / FIX 路由账号（选填）</span>
          <el-input
            v-model="form.channelAccount"
            placeholder="例如 JEFF-BNP-FIX01 / MDA-2026-08"
            data-testid="input-contract-account"
          />
        </label>
        <label class="field">
          <span>合约生效日期 *</span>
          <el-input v-model="form.effectiveDate" placeholder="YYYY-MM-DD" />
        </label>
      </div>

      <div v-if="drawerMode === 'own'" class="field-row">
        <label class="field">
          <span>默认合约价差 / UF（bps）</span>
          <el-input
            v-model.number="form.defaultUfBps"
            type="number"
            :min="0"
            :max="500"
            data-testid="input-contract-uf"
          />
          <small class="hint">0 ~ 500 bps（{{ (Number(form.defaultUfBps || 0) / 100).toFixed(2) }}%）</small>
        </label>
        <label class="field">
          <span>发行商 Last Look</span>
          <div style="padding-top: 8px">
            <el-switch v-model="form.lastLookEnabled" active-text="开启" inactive-text="直通" />
          </div>
        </label>
      </div>

      <div v-if="drawerMode === 'own'" class="perm-box">
        <div class="perm-item">
          <div>
            <strong>允许询价 / 获取报价（Quote）</strong>
            <div class="hint">开启后，本机构用户发起询价时可路由至该发行商</div>
          </div>
          <el-switch v-model="form.allowQuote" data-testid="switch-allow-quote" />
        </div>
        <div class="perm-item">
          <div>
            <strong>允许确认下单（Order）</strong>
            <div class="hint">关闭则仅作比价参考通道，前端与服务端均拦截下单</div>
          </div>
          <el-switch v-model="form.allowOrder" data-testid="switch-allow-order" />
        </div>
      </div>

      <div class="field" style="margin-top: 12px">
        <div class="field-head">
          <span>适用结构化产品（已选 {{ form.productCodes.length }} 个）</span>
          <div class="actions">
            <button class="ghost btn-xs" type="button" @click="selectIssuerSupportedProducts">
              按发行商支持产品勾选
            </button>
            <button class="ghost btn-xs" type="button" @click="form.productCodes = allowedProducts.map((p) => p.code)">
              全选已授权
            </button>
          </div>
        </div>
        <div class="chips" style="margin-top: 6px">
          <button
            v-for="prod in catalog.products"
            :key="prod.code"
            type="button"
            class="atom"
            :class="{on: form.productCodes.includes(prod.code)}"
            :disabled="!isProductAllowed(prod.code)"
            :title="isProductAllowed(prod.code) ? '' : '平台未给本机构开通该产品'"
            @click="toggleSelection(form.productCodes, prod.code)"
          >
            {{ prod.code }}
            <small v-if="!isProductAllowed(prod.code)">(未开通)</small>
          </button>
        </div>
      </div>

      <div class="field">
        <span>默认交收托管行（已选 {{ form.custodianOrgIds.length }} 家）</span>
        <el-select
          v-model="form.custodianOrgIds"
          multiple
          filterable
          collapse-tags
          collapse-tags-tooltip
          placeholder="搜索并选择默认交收托管行（如 JB SG / UBS HK / DBS HK）"
          style="width: 100%; margin-top: 6px"
          data-testid="select-contract-custodians"
        >
          <el-option
            v-for="cus in selectableCustodians"
            :key="cus.id"
            :label="saas.orgLabel(cus)"
            :value="cus.id"
          >
            <span>{{ saas.orgLabel(cus) }}</span>
            <span style="float: right; color: var(--el-text-color-secondary); font-size: 12px">
              {{ [cus.jurisdiction, cus.clearingSystem].filter(Boolean).join(' · ') }}
            </span>
          </el-option>
        </el-select>
      </div>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="drawerOpen = false">取消</button>
        <button
          class="solid"
          type="button"
          :disabled="submitting"
          data-testid="btn-submit-contract"
          @click="submitContract"
        >
          {{ submitting ? '保存中...' : editingId ? '保存修改' : '确认开通自有直签' }}
        </button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref} from 'vue';
import {ElMessage, ElMessageBox} from 'element-plus';
import type {ContractMode, OrgContract, Organization} from '@ec-desk/shared';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const catalog = useCatalog();
const saas = useSaasStore();

const keyword = ref('');
const statusFilter = ref<'all' | 'connected' | 'platform' | 'own' | 'dual' | 'none'>('all');

const contractMetrics = computed<MetricStripItem[]>(() => [
  {
    key: 'connected',
    label: '已开通发行商',
    value: connectedIssuerCount.value,
    suffix: `/${activeIssuers.value.length}`,
    tone: 'teal',
    hint: `共 ${activeIssuers.value.length} 家活跃发行商可对接（点击筛选已开通）`,
  },
  {
    key: 'platform',
    label: '平台分销通道',
    value: platformContracts.value.length,
    tone: 'teal',
    hint: `生效 ${platformContracts.value.filter((c) => c.status === 'active').length} 条 · 走平台通道`,
  },
  {
    key: 'own',
    label: '自有直签通道',
    value: ownContracts.value.length,
    tone: 'indigo',
    hint: `生效 ${ownContracts.value.filter((c) => c.status === 'active').length} 条 · 买方自主管理`,
  },
  {
    key: 'dual',
    label: '双通道并行',
    value: dualChannelCount.value,
    tone: 'amber',
    hint: '同时拥有平台分销与自有直签通道的发行商',
  },
  {
    key: 'orderable',
    label: '可下单 / 仅询价',
    value: `${orderableCount.value} / ${quoteOnlyCount.value}`,
    tone: 'neutral',
    hint: '按每家发行商独立控制询价与下单权限',
    clickable: false,
  },
]);

function onContractMetricSelect(key: string) {
  if (['all', 'connected', 'platform', 'own', 'dual', 'none'].includes(key)) {
    statusFilter.value = statusFilter.value === key ? 'all' : (key as typeof statusFilter.value);
  }
}
const drawerOpen = ref(false);
const drawerMode = ref<ContractMode>('own');
const editingId = ref<string | null>(null);
const submitting = ref(false);

const form = reactive({
  issuerOrgId: '',
  name: '',
  channelAccount: '',
  productCodes: [] as string[],
  custodianOrgIds: [] as string[],
  defaultUfBps: 30,
  allowQuote: true,
  allowOrder: true,
  lastLookEnabled: true,
  effectiveDate: '2026-12-01',
});

const activeIssuers = computed(() => saas.issuerOrgs.filter((i) => i.status === 'active'));
const selectableCustodians = computed(() =>
  saas.custodianOrgs.filter((c) => c.status === 'active' || form.custodianOrgIds.includes(c.id)),
);
const allowedProductCodes = computed(() => saas.currentBuyerOrg?.allowedProducts || []);
const allowedProducts = computed(() =>
  catalog.products.filter((p) => !allowedProductCodes.value.length || allowedProductCodes.value.includes(p.code)),
);

const platformContracts = computed(() => saas.contracts.filter((c) => c.mode === 'platform'));
const ownContracts = computed(() => saas.contracts.filter((c) => c.mode === 'own'));

interface IssuerMatrixRow {
  issuer: Organization;
  platform?: OrgContract;
  own?: OrgContract;
}

const issuerRows = computed<IssuerMatrixRow[]>(() => {
  const rows = activeIssuers.value.map((issuer) => {
    const platform = saas.contracts.find((c) => c.mode === 'platform' && c.issuerOrgId === issuer.id);
    const own = saas.contracts.find((c) => c.mode === 'own' && c.issuerOrgId === issuer.id);
    return {issuer, platform, own};
  });
  // 已开通通道的发行商自动置顶（双通道 > 单通道 > 未开通），同级别按简称字母排序
  return rows.sort((a, b) => {
    const score = (r: IssuerMatrixRow) =>
      (r.platform?.status === 'active' ? 2 : r.platform ? 1 : 0) +
      (r.own?.status === 'active' ? 2 : r.own ? 1 : 0);
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return saas.orgLabel(a.issuer).localeCompare(saas.orgLabel(b.issuer));
  });
});

const connectedIssuerCount = computed(
  () => issuerRows.value.filter((r) => r.platform || r.own).length,
);
const dualChannelCount = computed(
  () => issuerRows.value.filter((r) => r.platform && r.own).length,
);
const orderableCount = computed(
  () => saas.contracts.filter((c) => c.status === 'active' && c.allowOrder).length,
);
const quoteOnlyCount = computed(
  () => saas.contracts.filter((c) => c.status === 'active' && c.allowQuote && !c.allowOrder).length,
);

const filteredRows = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return issuerRows.value.filter((r) => {
    if (statusFilter.value === 'connected' && !r.platform && !r.own) return false;
    if (statusFilter.value === 'platform' && !r.platform) return false;
    if (statusFilter.value === 'own' && !r.own) return false;
    if (statusFilter.value === 'dual' && !(r.platform && r.own)) return false;
    if (statusFilter.value === 'none' && (r.platform || r.own)) return false;
    if (!kw) return true;
    return (
      (r.issuer.shortCode || '').toLowerCase().includes(kw) ||
      r.issuer.name.toLowerCase().includes(kw) ||
      (r.own?.channelAccount || '').toLowerCase().includes(kw) ||
      (r.platform?.name || '').toLowerCase().includes(kw)
    );
  });
});

// 新增自有直签时，排除已建过自有直签的发行商（编辑时保留当前）
const selectableOwnIssuers = computed(() => {
  if (editingId.value) return activeIssuers.value;
  const existingOwnIds = new Set(ownContracts.value.map((c) => c.issuerOrgId));
  return activeIssuers.value.filter((i) => !existingOwnIds.has(i.id));
});

function isProductAllowed(code: string) {
  return !allowedProductCodes.value.length || allowedProductCodes.value.includes(code);
}

function toggleSelection(arr: string[], val: string) {
  const idx = arr.indexOf(val);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(val);
}

function selectIssuerSupportedProducts() {
  const iss = saas.issuerOrgs.find((i) => i.id === form.issuerOrgId);
  const supported = iss?.supportedProducts || [];
  const next = allowedProducts.value
    .map((p) => p.code)
    .filter((code) => !supported.length || supported.includes(code));
  form.productCodes = next.length ? next : allowedProducts.value.map((p) => p.code);
}

function mergedProductCodes(row: IssuerMatrixRow): string[] {
  const set = new Set<string>();
  for (const c of row.platform?.productCodes || []) set.add(c);
  for (const c of row.own?.productCodes || []) set.add(c);
  return Array.from(set);
}

function mergedProductCount(row: IssuerMatrixRow) {
  return mergedProductCodes(row).length;
}

function mergedProductPreview(row: IssuerMatrixRow) {
  return mergedProductCodes(row).slice(0, 5);
}

function mergedCustodiansText(row: IssuerMatrixRow) {
  const ids = Array.from(
    new Set([...(row.own?.custodianOrgIds || []), ...(row.platform?.custodianOrgIds || [])]),
  );
  if (!ids.length) return '按客户默认托管行';
  return ids.map((id) => saas.custodianLabel(id, id)).join(' / ');
}

function openOwnDrawer(issuerOrgId?: string, existing?: OrgContract) {
  drawerMode.value = 'own';
  if (existing) {
    editingId.value = existing.id;
    form.issuerOrgId = existing.issuerOrgId;
    form.name = existing.name;
    form.channelAccount = existing.channelAccount || '';
    form.productCodes = [...existing.productCodes];
    form.custodianOrgIds = [...existing.custodianOrgIds];
    form.defaultUfBps = existing.defaultUfBps;
    form.allowQuote = existing.allowQuote;
    form.allowOrder = existing.allowOrder;
    form.lastLookEnabled = existing.lastLookEnabled;
    form.effectiveDate = existing.effectiveDate;
  } else {
    editingId.value = null;
    const defaultIssuer = issuerOrgId || selectableOwnIssuers.value[0]?.id || '';
    form.issuerOrgId = defaultIssuer;
    form.name = '';
    form.channelAccount = '';
    form.custodianOrgIds = saas.custodianOrgs.slice(0, 1).map((c) => c.id);
    form.defaultUfBps = 30;
    form.allowQuote = true;
    form.allowOrder = true;
    form.lastLookEnabled = true;
    form.effectiveDate = '2026-12-01';
    selectIssuerSupportedProducts();
  }
  drawerOpen.value = true;
}

function openPlatformAdjustDrawer(ctr: OrgContract) {
  drawerMode.value = 'platform';
  editingId.value = ctr.id;
  form.issuerOrgId = ctr.issuerOrgId;
  form.name = ctr.name;
  form.channelAccount = ctr.channelAccount || '';
  form.productCodes = [...ctr.productCodes];
  form.custodianOrgIds = [...ctr.custodianOrgIds];
  form.defaultUfBps = ctr.defaultUfBps;
  form.allowQuote = ctr.allowQuote;
  form.allowOrder = ctr.allowOrder;
  form.lastLookEnabled = ctr.lastLookEnabled;
  form.effectiveDate = ctr.effectiveDate;
  drawerOpen.value = true;
}

async function submitContract() {
  if (!form.issuerOrgId) {
    ElMessage.warning('请选择一家目标发行商');
    return;
  }
  submitting.value = true;
  try {
    if (editingId.value) {
      if (drawerMode.value === 'platform') {
        await saas.updateContract(editingId.value, {
          name: form.name,
          productCodes: [...form.productCodes],
          custodianOrgIds: [...form.custodianOrgIds],
        });
      } else {
        await saas.updateContract(editingId.value, {
          name: form.name,
          mode: 'own',
          issuerOrgId: form.issuerOrgId,
          channelAccount: form.channelAccount,
          productCodes: [...form.productCodes],
          custodianOrgIds: [...form.custodianOrgIds],
          defaultUfBps: form.defaultUfBps,
          allowQuote: form.allowQuote,
          allowOrder: form.allowOrder,
          lastLookEnabled: form.lastLookEnabled,
          effectiveDate: form.effectiveDate,
        });
      }
      ElMessage.success('发行商合约配置已保存');
    } else {
      await saas.createContract({
        name: form.name,
        mode: 'own',
        issuerOrgId: form.issuerOrgId,
        channelAccount: form.channelAccount,
        productCodes: [...form.productCodes],
        custodianOrgIds: [...form.custodianOrgIds],
        defaultUfBps: form.defaultUfBps,
        allowQuote: form.allowQuote,
        allowOrder: form.allowOrder,
        lastLookEnabled: form.lastLookEnabled,
        effectiveDate: form.effectiveDate,
      });
      ElMessage.success(`已为 ${saas.issuerLabel(form.issuerOrgId)} 开通自有直签通道`);
    }
    drawerOpen.value = false;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败');
  } finally {
    submitting.value = false;
  }
}

async function toggleStatus(ctr: OrgContract) {
  try {
    const next = ctr.status === 'active' ? 'inactive' : 'active';
    await saas.updateContract(ctr.id, {status: next});
    ElMessage.success(next === 'active' ? `已启用 ${ctr.name}` : `已停用 ${ctr.name}`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '切换状态失败');
  }
}

async function removeContract(ctr: OrgContract) {
  try {
    await ElMessageBox.confirm(`确认删除「${ctr.name}」？删除后该自有直签通道将不再参与询价与下单。`, '删除自有直签合约', {
      type: 'warning',
      confirmButtonText: '确认删除',
      cancelButtonText: '取消',
    });
    await saas.deleteContract(ctr.id);
    ElMessage.success('已删除自有直签通道');
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') {
      ElMessage.error(err instanceof Error ? err.message : '删除失败');
    }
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

.issuer-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.issuer-short {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink);
}

.rating-pill {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  color: var(--ink-2, var(--ink));
}

.channel-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.channel-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.perm-pill {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 99px;
  background: rgba(13, 148, 136, 0.12);
  color: var(--teal, #0d9488);
  font-weight: 600;
}

.perm-pill.warn {
  background: rgba(217, 119, 6, 0.14);
  color: #b45309;
}

.perm-pill.off:not(.warn) {
  background: rgba(220, 38, 38, 0.1);
  color: #b91c1c;
}

.cell-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.mini-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.mini-tag {
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--surface-2);
  border: 1px solid var(--line);
}

.perm-box {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.perm-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.btn-xs {
  padding: 2px 8px;
  font-size: 12px;
}
</style>
