<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>SaaS 机构准入、白名单与合约总览</h1>
        <p>
          平台管理员可创建买方机构、发行商、托管行与 IB，同步开通首任机构管理员，并控制各买方机构的产品与发行商授权边界。
        </p>
      </div>
      <div class="actions">
        <router-link to="/desk/issuers" class="ghost btn-sm" style="text-decoration: none; display: inline-flex; align-items: center">
          发行商管理 →
        </router-link>
        <router-link to="/desk/custodians" class="ghost btn-sm" style="text-decoration: none; display: inline-flex; align-items: center">
          托管行管理 →
        </router-link>
        <button
          v-if="auth.can('org:manage')"
          class="solid"
          type="button"
          data-testid="btn-open-create-org"
          @click="openCreateOrg"
        >
          + 创建机构
        </button>
      </div>
    </div>

    <MetricStrip :items="orgMetrics" :active-key="roleFilter || 'all'" @select="onOrgMetricSelect" />

    <div class="sub-tabs">
      <button type="button" :class="{on: roleFilter === ''}" @click="roleFilter = ''">全部 ({{ saas.orgs.length }})</button>
      <button type="button" :class="{on: roleFilter === 'buyer'}" @click="roleFilter = 'buyer'">买方机构 ({{ saas.buyerOrgs.length }})</button>
      <button type="button" :class="{on: roleFilter === 'issuer'}" @click="roleFilter = 'issuer'">发行商 ({{ saas.issuerOrgs.length }})</button>
      <button type="button" :class="{on: roleFilter === 'custodian'}" @click="roleFilter = 'custodian'">托管行 ({{ saas.custodianOrgs.length }})</button>
      <button type="button" :class="{on: roleFilter === 'ib'}" @click="roleFilter = 'ib'">IB ({{ saas.ibOrgs.length }})</button>
    </div>

    <div class="list-stack">
      <div v-for="org in filteredOrgs" :key="org.id" class="card-panel">
        <div class="row-top">
          <div>
            <strong>{{ org.name }}</strong>
            <span class="mono hint" style="margin-left: 8px">{{ org.id }}</span>
            <div class="hint">
              {{ roleTypeText(org.roleType) }} {{ org.buyerType ? `· ${org.buyerType}` : '' }} · {{ org.contactEmail }}
            </div>
          </div>
          <div class="actions">
            <span class="badge" :class="org.status === 'active' ? 'teal' : 'danger'">
              {{ org.status === 'active' ? '正常准入' : '已暂停' }}
            </span>
            <button
              v-if="auth.can('org:manage') && org.roleType !== 'desk'"
              class="ghost btn-sm"
              type="button"
              @click="openEditOrg(org)"
            >
              编辑
            </button>
            <button
              v-if="auth.can('org:manage') && org.roleType !== 'desk'"
              class="ghost btn-sm"
              :class="{danger: org.status === 'active'}"
              type="button"
              @click="toggleOrgStatus(org)"
            >
              {{ org.status === 'active' ? '暂停' : '恢复' }}
            </button>
          </div>
        </div>

        <div v-if="org.roleType === 'buyer'" class="buyer-risk-bar">
          <span class="risk-pill">
            <small>每日询价上限</small>
            <strong class="mono">{{ org.dailyRfqLimit ? `${org.dailyRfqLimit} 次/日` : '不限' }}</strong>
          </span>
          <span class="risk-pill">
            <small>交易订单审批</small>
            <strong>{{ org.orderApprovalEnabled === false ? '未开通' : '已开通' }}</strong>
          </span>
          <span v-if="org.orderApprovalEnabled !== false" class="risk-pill">
            <small>单笔内部审批阈值</small>
            <strong class="mono">
              {{ org.approvalThresholdUsd ? `${org.approvalThresholdUsd.toLocaleString()} USD` : '仅复杂结构审批' }}
            </strong>
          </span>
          <span class="risk-pill">
            <small>业务模块</small>
            <strong>{{ summarizeBuyerModules(org) }}</strong>
          </span>
        </div>

        <div v-else-if="org.roleType === 'issuer'" style="margin: 10px 0">
          <div class="hint" style="margin-bottom: 6px">
            <span v-if="org.shortCode" class="mono" style="margin-right: 8px">[{{ org.shortCode }}]</span>
            <span v-if="org.creditRating" style="margin-right: 8px">评级 {{ org.creditRating }}</span>
            <span>通道：{{ org.quoteChannel === 'EMAIL' ? 'Email 路由' : org.quoteChannel === 'MANUAL' ? '人工报价' : 'FIX / API 直连' }}</span>
            <span v-if="org.supportedProducts?.length"> · 支持 {{ org.supportedProducts.length }} 类产品</span>
          </div>
          <template v-if="org.creditLimitUsd">
            <div class="row-top" style="margin-bottom: 4px">
              <span class="hint">发行商未到期敞口（Counterparty Exposure）</span>
              <span class="mono hint">
                {{ (org.usedCreditUsd || 0).toLocaleString() }} / {{ org.creditLimitUsd.toLocaleString() }} USD
              </span>
            </div>
            <div class="progress-track">
              <div
                class="progress-fill"
                :style="{width: `${Math.min(100, Math.round(((org.usedCreditUsd || 0) / org.creditLimitUsd) * 100))}%`}"
              ></div>
            </div>
          </template>
        </div>

        <div v-else-if="org.roleType === 'custodian'" class="hint" style="margin: 8px 0">
          SWIFT/BIC：<span class="mono">{{ org.swiftBic || '-' }}</span>
          · 清算通道：<strong>{{ org.clearingSystem || 'Euroclear' }}</strong>
          <span v-if="org.jurisdiction"> · 辖区：{{ org.jurisdiction }}</span>
          <span v-if="org.supportedCurrencies?.length"> · 币种：{{ org.supportedCurrencies.join('/') }}</span>
        </div>

        <template v-if="org.roleType === 'buyer'">
          <div style="margin-top: 12px">
            <div class="hint" style="margin-bottom: 6px">
              平台授权产品白名单{{ auth.can('org:manage') ? '（点击切换，机构管理员配置合约不可超出此边界）' : '（只读）' }}：
            </div>
            <div class="chips">
              <button
                v-for="prod in catalog.products"
                :key="prod.id"
                type="button"
                class="atom"
                :class="{on: org.allowedProducts?.includes(prod.code)}"
                :disabled="!auth.can('org:manage')"
                @click="toggleProduct(org.id, prod.code, prod.name)"
              >
                {{ prod.name }}
              </button>
            </div>
          </div>

          <!-- 该机构已配置的「机构 × 发行商」签约通道摘要（已彻底替代冗余白名单） -->
          <div class="contract-summary">
            <div class="row-top" style="margin-bottom: 8px">
              <span class="hint">
                <strong>发行商签约通道</strong>（已开通
                {{ uniqueIssuerCountForOrg(org.id) }} 家发行商 · 共
                {{ contractsForOrg(org.id).length }} 条通道，其中平台分销
                {{ contractsForOrg(org.id).filter((c) => c.mode === 'platform').length }} 条 / 自有直签
                {{ contractsForOrg(org.id).filter((c) => c.mode === 'own').length }} 条）
              </span>
              <div class="actions">
                <button
                  v-if="auth.can('contract:manage')"
                  class="ghost btn-sm"
                  type="button"
                  :data-testid="`btn-batch-contracts-${org.id}`"
                  @click="openBatchContractDrawer(org, 'platform')"
                >
                  + 开通平台分销
                </button>
                <button
                  v-if="auth.can('contract:manage')"
                  class="ghost btn-sm"
                  type="button"
                  :data-testid="`btn-batch-own-contracts-${org.id}`"
                  @click="openBatchContractDrawer(org, 'own')"
                >
                  + 代配自有直签
                </button>
              </div>
            </div>
            <div v-if="contractsForOrg(org.id).length" class="contract-tags">
              <div v-for="c in contractsForOrg(org.id)" :key="c.id" class="contract-pill">
                <strong class="issuer-pill-name">{{ saas.issuerLabel(c.issuerOrgId, c.name) }}</strong>
                <span class="badge" :class="c.mode === 'own' ? 'indigo' : 'teal'">
                  {{ c.mode === 'own' ? '自有直签' : '平台分销' }}
                </span>
                <span class="mono hint">{{ c.defaultUfBps }} bps</span>
                <span class="hint">
                  {{ c.allowQuote ? '询价' : '' }}{{ c.allowQuote && c.allowOrder ? '+' : '' }}{{ c.allowOrder ? '下单' : '仅询价' }}
                  · {{ c.productCodes.length }} 产品
                </span>
                <span v-if="c.channelAccount" class="mono hint">[{{ c.channelAccount }}]</span>
                <span class="badge" :class="c.status === 'active' ? 'teal' : 'danger'">
                  {{ c.status === 'active' ? '生效' : '停用' }}
                </span>
                <button
                  v-if="auth.can('contract:manage')"
                  class="ghost btn-xs"
                  type="button"
                  @click="openEditSingleContract(org, c)"
                >
                  编辑
                </button>
              </div>
            </div>
            <div v-else class="hint">
              尚未开通任何发行商通道。可点击右上角「+ 批量开通发行商通道」为该机构开通平台分销或代配自有直签。
            </div>
          </div>
        </template>
      </div>

      <div v-if="!filteredOrgs.length" class="card-panel empty">暂无机构记录</div>
    </div>

    <!-- 创建机构抽屉 -->
    <div v-if="createOpen" class="sheet-backdrop" @click="createOpen = false"></div>
    <aside v-if="createOpen" class="sheet">
      <h2>创建新机构</h2>
      <p class="hint">创建买方机构时，可直接为其开通首任「机构管理员」，由机构管理员登录管理本机构用户与合约。</p>

      <label class="field" style="margin-top: 12px">
        <span>机构角色类型</span>
        <el-select v-model="createForm.roleType" style="width: 100%" data-testid="select-org-role">
          <el-option label="买方机构（EAM / 私行 / 券商 / 家办 / 基金）" value="buyer" />
          <el-option label="出票发行商（Issuer Bank）" value="issuer" />
          <el-option label="托管银行（Custodian）" value="custodian" />
          <el-option label="外部介绍人（IB）" value="ib" />
        </el-select>
      </label>

      <div class="field-row">
        <label class="field">
          <span>机构名称</span>
          <el-input v-model="createForm.name" placeholder="如：Zurich Horizon EAM" data-testid="input-org-name" />
        </label>
        <label class="field">
          <span>联系邮箱</span>
          <el-input v-model="createForm.contactEmail" placeholder="desk@org.com" data-testid="input-org-email" />
        </label>
      </div>

      <template v-if="createForm.roleType === 'buyer'">
        <label class="field">
          <span>买方细分类型</span>
          <el-select v-model="createForm.buyerType" style="width: 100%">
            <el-option label="EAM 外部资产管理人" value="EAM" />
            <el-option label="PrivateBank 私人银行" value="PrivateBank" />
            <el-option label="Broker 持牌券商" value="Broker" />
            <el-option label="FamilyOffice 家族办公室" value="FamilyOffice" />
            <el-option label="Fund 基金/资管" value="Fund" />
            <el-option label="IFA 独立理财顾问" value="IFA" />
            <el-option label="Corporate 企业财资" value="Corporate" />
          </el-select>
        </label>

        <div class="field-row">
          <label class="field">
            <span>每日询价上限（次/日，0 为不限）</span>
            <el-input
              v-model.number="createForm.dailyRfqLimit"
              type="number"
              :min="0"
              :step="10"
              data-testid="input-org-daily-rfq-limit"
            />
          </label>
          <label class="field">
            <span>交易订单审批</span>
            <div style="margin-top: 6px">
              <el-switch v-model="createForm.orderApprovalEnabled" active-text="开通" inactive-text="关闭" data-testid="switch-org-order-approval" />
            </div>
            <p class="hint" style="margin: 6px 0 0">关闭后新单不经内部审批，直接送发行商 Last Look。有待审单时不可关闭。</p>
          </label>
        </div>
        <label v-if="createForm.orderApprovalEnabled" class="field">
          <span>单笔内部审批阈值（USD，0 为仅复杂结构）</span>
          <el-input
            v-model.number="createForm.approvalThresholdUsd"
            type="number"
            :min="0"
            :step="100000"
            data-testid="input-org-approval-threshold"
          />
        </label>
        <div class="field" data-testid="buyer-modules-create">
          <span>业务模块与子功能（默认全开，与岗位权限取交集）</span>
          <p class="hint" style="margin: 6px 0 8px">关闭模块后该机构侧栏不显示对应菜单；子功能控制按钮与写接口。</p>
          <div v-for="mod in moduleCatalog" :key="mod.key" class="module-config-card">
            <div class="row-top" style="margin-bottom: 6px">
              <div>
                <strong>{{ mod.label }}</strong>
                <div class="hint">{{ mod.description }}</div>
              </div>
              <el-switch v-model="createForm.buyerBusinessModules[mod.key].enabled" active-text="开通" inactive-text="关闭" />
            </div>
            <div v-if="createForm.buyerBusinessModules[mod.key].enabled" class="module-feature-list">
              <label v-for="feat in mod.features" :key="feat.key" class="module-feature-item">
                <input v-model="createForm.buyerBusinessModules[mod.key].features[feat.key]" type="checkbox" />
                <span>
                  <strong>{{ feat.label }}</strong>
                  <small class="hint">{{ feat.description }}</small>
                </span>
              </label>
            </div>
          </div>
        </div>
      </template>

      <label v-if="createForm.roleType === 'issuer'" class="field">
        <span>发行商未到期敞口上限（USD，Counterparty Limit）</span>
        <el-input
          v-model.number="createForm.creditLimitUsd"
          type="number"
          :min="0"
          :step="5000000"
          data-testid="input-issuer-exposure-limit"
        />
      </label>

      <template v-if="createForm.roleType === 'buyer'">
        <div class="field">
          <span>初始授权产品白名单（已选 {{ createForm.allowedProducts.length }} 个）</span>
          <div class="chips" style="margin-top: 6px">
            <button
              v-for="prod in catalog.products"
              :key="prod.code"
              type="button"
              class="atom"
              :class="{on: createForm.allowedProducts.includes(prod.code)}"
              @click="toggleSelection(createForm.allowedProducts, prod.code)"
            >
              {{ prod.name }}
            </button>
          </div>
        </div>

        <div class="field">
          <span>初始开通平台分销通道的发行商（选填 · 已选 {{ createForm.allowedIssuers.length }} 家）</span>
          <div class="chips" style="margin-top: 6px; max-height: 150px; overflow-y: auto">
            <button
              v-for="iss in saas.issuerOrgs"
              :key="iss.id"
              type="button"
              class="atom"
              :class="{on: createForm.allowedIssuers.includes(iss.id)}"
              :title="iss.name"
              @click="toggleSelection(createForm.allowedIssuers, iss.id)"
            >
              {{ saas.orgLabel(iss) }}
            </button>
          </div>
        </div>

        <div class="admin-init-box">
          <div class="row-top" style="margin-bottom: 8px">
            <strong>同时开通首任机构管理员（buyer_admin）</strong>
            <el-switch v-model="createForm.withInitialAdmin" />
          </div>
          <p class="hint" style="margin: 0 0 8px">
            开通后系统生成一次性初始密码，该管理员登录后可为本机构创建下属用户并配置交易合约。
          </p>
          <div v-if="createForm.withInitialAdmin" class="field-row">
            <label class="field">
              <span>管理员姓名</span>
              <el-input
                v-model="createForm.adminName"
                placeholder="如：Sophia Admin"
                data-testid="input-org-admin-name"
              />
            </label>
            <label class="field">
              <span>管理员登录邮箱</span>
              <el-input
                v-model="createForm.adminEmail"
                placeholder="admin@org.com"
                data-testid="input-org-admin-email"
              />
            </label>
          </div>
        </div>
      </template>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="createOpen = false">取消</button>
        <button class="solid" type="button" data-testid="btn-submit-create-org" @click="submitCreateOrg">
          确认创建机构
        </button>
      </div>
    </aside>

    <!-- 编辑机构抽屉 -->
    <div v-if="editTarget" class="sheet-backdrop" @click="editTarget = null"></div>
    <aside v-if="editTarget" class="sheet">
      <h2>编辑机构 · {{ editTarget.name }}</h2>
      <label class="field" style="margin-top: 12px">
        <span>机构名称</span>
        <el-input v-model="editForm.name" />
      </label>
      <label class="field">
        <span>联系邮箱</span>
        <el-input v-model="editForm.contactEmail" />
      </label>
      <template v-if="editTarget.roleType === 'buyer'">
        <div class="field-row">
          <label class="field">
            <span>每日询价上限（次/日，0 为不限）</span>
            <el-input v-model.number="editForm.dailyRfqLimit" type="number" :min="0" :step="10" />
          </label>
          <label class="field">
            <span>交易订单审批</span>
            <div style="margin-top: 6px">
              <el-switch v-model="editForm.orderApprovalEnabled" active-text="开通" inactive-text="关闭" />
            </div>
            <p class="hint" style="margin: 6px 0 0">
              关闭后<strong>新单</strong>不经内部审批，直接送发行商 Last Look。若仍有待内部审批订单，系统会禁止关闭，须先全部通过或否决。
            </p>
          </label>
        </div>
        <label v-if="editForm.orderApprovalEnabled" class="field">
          <span>单笔内部审批阈值（USD）</span>
          <el-input v-model.number="editForm.approvalThresholdUsd" type="number" :min="0" :step="100000" />
        </label>
        <div class="field" data-testid="buyer-modules-edit">
          <span>业务模块与子功能（默认全开，与岗位权限取交集）</span>
          <p class="hint" style="margin: 6px 0 8px">
            关闭模块后该机构侧栏不显示对应菜单；子功能控制按钮与写接口。关闭「交易订单」模块或「内部审批」子功能前，须先清空待内部审批订单。
          </p>
          <div v-for="mod in moduleCatalog" :key="mod.key" class="module-config-card">
            <div class="row-top" style="margin-bottom: 6px">
              <div>
                <strong>{{ mod.label }}</strong>
                <div class="hint">{{ mod.description }}</div>
              </div>
              <el-switch v-model="editForm.buyerBusinessModules[mod.key].enabled" active-text="开通" inactive-text="关闭" />
            </div>
            <div v-if="editForm.buyerBusinessModules[mod.key].enabled" class="module-feature-list">
              <label v-for="feat in mod.features" :key="feat.key" class="module-feature-item">
                <input v-model="editForm.buyerBusinessModules[mod.key].features[feat.key]" type="checkbox" />
                <span>
                  <strong>{{ feat.label }}</strong>
                  <small class="hint">{{ feat.description }}</small>
                </span>
              </label>
            </div>
          </div>
        </div>
      </template>
      <label v-else-if="editTarget.roleType === 'issuer'" class="field">
        <span>发行商未到期敞口上限（USD）</span>
        <el-input v-model.number="editForm.creditLimitUsd" type="number" :min="0" :step="5000000" />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="editTarget = null">取消</button>
        <button class="solid" type="button" @click="submitEditOrg">保存变更</button>
      </div>
    </aside>

    <!-- 批量开通 / 编辑单家发行商合约抽屉 -->
    <div v-if="contractOrg" class="sheet-backdrop" @click="contractOrg = null"></div>
    <aside v-if="contractOrg" class="sheet">
      <h2>
        {{
          editingContractId
            ? `编辑发行商通道 · ${saas.issuerLabel(contractForm.singleIssuerOrgId)} (${contractOrg.name})`
            : `批量开通发行商通道 · ${contractOrg.name}`
        }}
      </h2>
      <p class="hint">
        <template v-if="editingContractId">
          单家发行商逐行配置：修改该发行商通道的费率、询价/下单权限、直签账号、适用产品与交收托管行。
        </template>
        <template v-else>
          勾选多家发行商后，系统将为<strong>每家发行商分别生成独立的签约通道记录</strong>（若该机构已存在同模式通道则自动更新）。
        </template>
      </p>

      <div class="field-row" style="margin-top: 12px">
        <label class="field">
          <span>通道模式</span>
          <el-select v-model="contractForm.mode" :disabled="Boolean(editingContractId)" style="width: 100%">
            <el-option label="平台分销通道（S&P）" value="platform" />
            <el-option label="机构自有直签通道（买方直签）" value="own" />
          </el-select>
        </label>
        <label class="field">
          <span>生效日期</span>
          <el-input v-model="contractForm.effectiveDate" placeholder="2026-12-01" />
        </label>
      </div>

      <div v-if="editingContractId" class="field-row">
        <label class="field">
          <span>合约显示名称</span>
          <el-input v-model="contractForm.name" placeholder="留空自动按发行商简称命名" />
        </label>
        <label class="field">
          <span>直签协议号 / FIX 账号（选填）</span>
          <el-input v-model="contractForm.channelAccount" placeholder="如 JEFF-BNP-FIX01" />
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span>默认价差 / UF（bps）</span>
          <el-input v-model.number="contractForm.defaultUfBps" type="number" :min="0" :max="500" />
        </label>
        <label class="field">
          <span>开启 Last Look</span>
          <div style="padding-top: 6px"><el-switch v-model="contractForm.lastLookEnabled" /></div>
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span>允许询价 / 获取报价</span>
          <div style="padding-top: 4px">
            <el-switch v-model="contractForm.allowQuote" active-text="允许" inactive-text="禁止" />
          </div>
        </label>
        <label class="field">
          <span>允许确认下单</span>
          <div style="padding-top: 4px">
            <el-switch v-model="contractForm.allowOrder" active-text="允许" inactive-text="仅询价" />
          </div>
        </label>
      </div>

      <div v-if="!editingContractId" class="field">
        <div class="row-top" style="margin-bottom: 6px">
          <span>选择要开通通道的发行商（已选 {{ contractForm.issuerOrgIds.length }} 家）</span>
          <div class="actions">
            <button
              class="ghost btn-xs"
              type="button"
              @click="contractForm.issuerOrgIds = saas.issuerOrgs.filter((i) => i.status === 'active').map((i) => i.id)"
            >
              全选
            </button>
            <button class="ghost btn-xs" type="button" @click="contractForm.issuerOrgIds = []">清空</button>
          </div>
        </div>
        <div class="chips" style="max-height: 160px; overflow-y: auto; padding: 6px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2)">
          <button
            v-for="iss in saas.issuerOrgs.filter((i) => i.status === 'active')"
            :key="iss.id"
            type="button"
            class="atom"
            :class="{on: contractForm.issuerOrgIds.includes(iss.id)}"
            :title="iss.name"
            @click="toggleSelection(contractForm.issuerOrgIds, iss.id)"
          >
            {{ saas.orgLabel(iss) }}
          </button>
        </div>
      </div>

      <div class="field">
        <span>适用产品（仅限该机构已授权产品白名单）</span>
        <div class="chips" style="margin-top: 6px">
          <button
            v-for="prod in allowedProductsFor(contractOrg)"
            :key="prod.code"
            type="button"
            class="atom"
            :class="{on: contractForm.productCodes.includes(prod.code)}"
            @click="toggleSelection(contractForm.productCodes, prod.code)"
          >
            {{ prod.code }}
          </button>
        </div>
      </div>

      <div class="field">
        <span>默认交收托管行</span>
        <el-select
          v-model="contractForm.custodianOrgIds"
          multiple
          filterable
          collapse-tags
          placeholder="选择默认交收托管行"
          style="width: 100%; margin-top: 6px"
        >
          <el-option
            v-for="cus in saas.custodianOrgs.filter((c) => c.status === 'active')"
            :key="cus.id"
            :label="saas.orgLabel(cus)"
            :value="cus.id"
          />
        </el-select>
      </div>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="contractOrg = null">取消</button>
        <div class="actions">
          <button
            v-if="editingContractId"
            class="ghost danger"
            type="button"
            @click="deleteSingleContract"
          >
            删除此通道
          </button>
          <button class="solid" type="button" @click="submitDeskContract">
            {{ editingContractId ? '保存通道变更' : `确认批量开通 (${contractForm.issuerOrgIds.length} 家)` }}
          </button>
        </div>
      </div>
    </aside>

    <!-- 一次性首任机构管理员密码展示框 -->
    <div v-if="issuedAdminCred" class="sheet-backdrop" @click="issuedAdminCred = null"></div>
    <aside v-if="issuedAdminCred" class="sheet">
      <h2>机构已创建 · 首任机构管理员初始密码</h2>
      <p class="hint">
        请将以下一次性凭证交付给 <strong>{{ issuedAdminCred.orgName }}</strong> 机构管理员。首次登录后需强制修改密码，之后可自主创建本机构用户与配置合约。
      </p>
      <div class="cred-box mono">
        <div>机构名称：<strong>{{ issuedAdminCred.orgName }}</strong></div>
        <div style="margin-top: 6px">管理员邮箱：<strong>{{ issuedAdminCred.email }}</strong></div>
        <div style="margin-top: 6px">
          临时密码：<strong data-testid="org-admin-temp-password">{{ issuedAdminCred.tempPassword }}</strong>
        </div>
      </div>
      <div class="sheet-actions">
        <span></span>
        <button class="solid" type="button" @click="issuedAdminCred = null">我已安全记录</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import {
  BUYER_BUSINESS_MODULE_CATALOG,
  defaultBuyerBusinessModules,
  normalizeBuyerBusinessModules,
  summarizeBuyerModules,
  type BuyerBusinessModules,
  type BuyerOrgType,
  type ContractMode,
  type Organization,
  type OrgRoleType,
} from '@ec-desk/shared';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const catalog = useCatalog();
const saas = useSaasStore();
const roleFilter = ref('');

const orgMetrics = computed<MetricStripItem[]>(() => [
  {key: 'all', label: '全部机构', value: saas.orgs.length, tone: 'neutral'},
  {
    key: 'buyer',
    label: '买方机构',
    value: saas.buyerOrgs.length,
    tone: 'teal',
    hint: `正常准入 ${saas.buyerOrgs.filter((o) => o.status === 'active').length} 家`,
  },
  {
    key: 'issuer',
    label: '出票发行商',
    value: saas.issuerOrgs.length,
    tone: 'indigo',
    hint: '活跃定价与出票通道',
  },
  {
    key: 'custodian',
    label: '托管行',
    value: saas.custodianOrgs.length,
    tone: 'amber',
    hint: `另有 IB ${saas.ibOrgs.length} 家`,
  },
  {
    key: 'contracts',
    label: '生效合约',
    value: saas.contracts.filter((c) => c.status === 'active').length,
    suffix: `/${saas.contracts.length}`,
    tone: 'teal',
    clickable: false,
  },
]);

function onOrgMetricSelect(key: string) {
  roleFilter.value = key === 'all' ? '' : key;
}

const createOpen = ref(false);
const issuedAdminCred = ref<{orgName: string; email: string; tempPassword: string} | null>(null);
const createForm = reactive({
  roleType: 'buyer' as OrgRoleType,
  name: '',
  contactEmail: '',
  buyerType: 'EAM' as BuyerOrgType,
  dailyRfqLimit: 50,
  orderApprovalEnabled: true,
  approvalThresholdUsd: 1_000_000,
  buyerBusinessModules: defaultBuyerBusinessModules() as BuyerBusinessModules,
  creditLimitUsd: 50_000_000,
  allowedProducts: [] as string[],
  allowedIssuers: [] as string[],
  withInitialAdmin: true,
  adminName: '',
  adminEmail: '',
});

const moduleCatalog = BUYER_BUSINESS_MODULE_CATALOG;

const editTarget = ref<Organization | null>(null);
const editForm = reactive({
  name: '',
  contactEmail: '',
  dailyRfqLimit: 50,
  orderApprovalEnabled: true,
  approvalThresholdUsd: 1_000_000,
  buyerBusinessModules: defaultBuyerBusinessModules() as BuyerBusinessModules,
  creditLimitUsd: 50_000_000,
});

const contractOrg = ref<Organization | null>(null);
const editingContractId = ref<string | null>(null);
const contractForm = reactive({
  name: '',
  mode: 'platform' as ContractMode,
  singleIssuerOrgId: '',
  issuerOrgIds: [] as string[],
  productCodes: [] as string[],
  custodianOrgIds: [] as string[],
  defaultUfBps: 60,
  allowQuote: true,
  allowOrder: true,
  channelAccount: '',
  lastLookEnabled: true,
  effectiveDate: '2026-12-01',
});

const filteredOrgs = computed(() =>
  saas.orgs.filter((o) => !roleFilter.value || o.roleType === roleFilter.value),
);

function contractsForOrg(orgId: string) {
  return saas.contracts.filter((c) => c.orgId === orgId);
}

function uniqueIssuerCountForOrg(orgId: string) {
  return new Set(contractsForOrg(orgId).map((c) => c.issuerOrgId).filter(Boolean)).size;
}

function allowedProductsFor(org: Organization) {
  const allowed = org.allowedProducts || [];
  return catalog.products.filter((p) => !allowed.length || allowed.includes(p.code));
}

function toggleSelection(arr: string[], val: string) {
  const idx = arr.indexOf(val);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(val);
}

function roleTypeText(t: string) {
  const map: Record<string, string> = {
    buyer: '买方机构 BUYER',
    desk: '分销平台 DESK',
    issuer: '出票发行商 ISSUER',
    custodian: '托管银行 CUSTODIAN',
    ib: '外部介绍人 IB',
  };
  return map[t] || t.toUpperCase();
}

function openCreateOrg() {
  createForm.roleType = 'buyer';
  createForm.name = '';
  createForm.contactEmail = '';
  createForm.buyerType = 'EAM';
  createForm.dailyRfqLimit = 50;
  createForm.orderApprovalEnabled = true;
  createForm.approvalThresholdUsd = 1_000_000;
  createForm.buyerBusinessModules = defaultBuyerBusinessModules();
  createForm.creditLimitUsd = 50_000_000;
  createForm.allowedProducts = ['FCN', 'STEP_FCN', 'PHOENIX', 'ELN', 'AQ', 'DQ', 'VAN'].filter((code) =>
    catalog.products.some((p) => p.code === code),
  );
  // 默认勾选常用 4 家主发行商开通平台分销通道，管理员可随时增减
  const defaultCoreIssuers = ['org-jpm', 'org-gs', 'org-ubs', 'org-ms'];
  createForm.allowedIssuers = saas.issuerOrgs
    .filter((i) => defaultCoreIssuers.includes(i.id))
    .map((i) => i.id);
  createForm.withInitialAdmin = true;
  createForm.adminName = '';
  createForm.adminEmail = '';
  createOpen.value = true;
}

async function submitCreateOrg() {
  try {
    const res = await saas.createOrganization({
      name: createForm.name,
      roleType: createForm.roleType,
      buyerType: createForm.roleType === 'buyer' ? createForm.buyerType : undefined,
      dailyRfqLimit: createForm.roleType === 'buyer' ? createForm.dailyRfqLimit : undefined,
      orderApprovalEnabled: createForm.roleType === 'buyer' ? createForm.orderApprovalEnabled : undefined,
      approvalThresholdUsd: createForm.roleType === 'buyer' ? createForm.approvalThresholdUsd : undefined,
      buyerBusinessModules:
        createForm.roleType === 'buyer' ? normalizeBuyerBusinessModules(createForm.buyerBusinessModules) : undefined,
      creditLimitUsd: createForm.roleType === 'issuer' ? createForm.creditLimitUsd : undefined,
      allowedProducts: createForm.roleType === 'buyer' ? [...createForm.allowedProducts] : undefined,
      contactEmail: createForm.contactEmail,
      initialAdmin:
        createForm.roleType === 'buyer' && createForm.withInitialAdmin
          ? {displayName: createForm.adminName, email: createForm.adminEmail}
          : undefined,
    });
    // 若选择了初始平台分销发行商，自动为每家发行商生成独立的平台分销通道合约
    if (createForm.roleType === 'buyer' && createForm.allowedIssuers.length && createForm.allowedProducts.length) {
      await saas.batchUpsertContracts({
        orgId: res.org.id,
        mode: 'platform',
        issuerOrgIds: [...createForm.allowedIssuers],
        productCodes: [...createForm.allowedProducts],
        custodianOrgIds: saas.custodianOrgs.slice(0, 1).map((c) => c.id),
        defaultUfBps: 60,
        allowQuote: true,
        allowOrder: true,
        lastLookEnabled: true,
        effectiveDate: '2026-12-01',
      });
    }
    createOpen.value = false;
    ElMessage.success(`已创建机构：${res.org.name}`);
    if (res.adminUser && res.tempPassword) {
      issuedAdminCred.value = {
        orgName: res.org.name,
        email: res.adminUser.email,
        tempPassword: res.tempPassword,
      };
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '创建机构失败');
  }
}

function openEditOrg(org: Organization) {
  editTarget.value = org;
  editForm.name = org.name;
  editForm.contactEmail = org.contactEmail;
  editForm.dailyRfqLimit = org.dailyRfqLimit ?? 50;
  editForm.orderApprovalEnabled = org.orderApprovalEnabled !== false;
  editForm.approvalThresholdUsd = org.approvalThresholdUsd ?? 1_000_000;
  editForm.buyerBusinessModules = normalizeBuyerBusinessModules(org.buyerBusinessModules);
  editForm.creditLimitUsd = org.creditLimitUsd ?? 50_000_000;
}

async function submitEditOrg() {
  if (!editTarget.value) return;
  try {
    await saas.updateOrganization(editTarget.value.id, {
      name: editForm.name,
      contactEmail: editForm.contactEmail,
      ...(editTarget.value.roleType === 'buyer'
        ? {
            dailyRfqLimit: editForm.dailyRfqLimit,
            orderApprovalEnabled: editForm.orderApprovalEnabled,
            approvalThresholdUsd: editForm.approvalThresholdUsd,
            buyerBusinessModules: normalizeBuyerBusinessModules(editForm.buyerBusinessModules),
          }
        : {}),
      ...(editTarget.value.roleType === 'issuer'
        ? {creditLimitUsd: editForm.creditLimitUsd}
        : {}),
    });
    editTarget.value = null;
    ElMessage.success('机构资料已更新');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新机构失败');
  }
}

async function toggleOrgStatus(org: Organization) {
  try {
    const next = org.status === 'active' ? 'suspended' : 'active';
    await saas.updateOrganization(org.id, {status: next});
    ElMessage.success(next === 'active' ? `已恢复 ${org.name} 准入` : `已暂停 ${org.name}`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '状态切换失败');
  }
}

async function toggleProduct(orgId: string, code: string, name: string) {
  if (!auth.can('org:manage')) return;
  try {
    await saas.toggleOrgProduct(orgId, code);
    ElMessage.success(`已更新机构产品白名单：${name}`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '切换失败');
  }
}

function openBatchContractDrawer(org: Organization, defaultMode: ContractMode = 'platform') {
  contractOrg.value = org;
  editingContractId.value = null;
  contractForm.name = '';
  contractForm.mode = defaultMode;
  contractForm.singleIssuerOrgId = '';
  contractForm.issuerOrgIds = [];
  contractForm.productCodes = allowedProductsFor(org).map((p) => p.code);
  contractForm.custodianOrgIds = saas.custodianOrgs.slice(0, 1).map((c) => c.id);
  contractForm.defaultUfBps = defaultMode === 'own' ? 30 : 60;
  contractForm.allowQuote = true;
  contractForm.allowOrder = true;
  contractForm.channelAccount = '';
  contractForm.lastLookEnabled = true;
  contractForm.effectiveDate = '2026-12-01';
}

function openEditSingleContract(org: Organization, ctr: (typeof saas.contracts)[number]) {
  contractOrg.value = org;
  editingContractId.value = ctr.id;
  contractForm.name = ctr.name;
  contractForm.mode = ctr.mode;
  contractForm.singleIssuerOrgId = ctr.issuerOrgId;
  contractForm.issuerOrgIds = [ctr.issuerOrgId];
  contractForm.productCodes = [...ctr.productCodes];
  contractForm.custodianOrgIds = [...ctr.custodianOrgIds];
  contractForm.defaultUfBps = ctr.defaultUfBps;
  contractForm.allowQuote = ctr.allowQuote;
  contractForm.allowOrder = ctr.allowOrder;
  contractForm.channelAccount = ctr.channelAccount || '';
  contractForm.lastLookEnabled = ctr.lastLookEnabled;
  contractForm.effectiveDate = ctr.effectiveDate;
}

async function submitDeskContract() {
  if (!contractOrg.value) return;
  try {
    if (editingContractId.value) {
      await saas.updateContract(editingContractId.value, {
        name: contractForm.name,
        mode: contractForm.mode,
        issuerOrgId: contractForm.singleIssuerOrgId,
        productCodes: [...contractForm.productCodes],
        custodianOrgIds: [...contractForm.custodianOrgIds],
        defaultUfBps: contractForm.defaultUfBps,
        allowQuote: contractForm.allowQuote,
        allowOrder: contractForm.allowOrder,
        channelAccount: contractForm.channelAccount,
        lastLookEnabled: contractForm.lastLookEnabled,
        effectiveDate: contractForm.effectiveDate,
      });
      ElMessage.success('已更新该发行商通道配置');
    } else {
      if (!contractForm.issuerOrgIds.length) {
        ElMessage.warning('请至少选择 1 家发行商');
        return;
      }
      const list = await saas.batchUpsertContracts({
        orgId: contractOrg.value.id,
        mode: contractForm.mode,
        issuerOrgIds: [...contractForm.issuerOrgIds],
        productCodes: [...contractForm.productCodes],
        custodianOrgIds: [...contractForm.custodianOrgIds],
        defaultUfBps: contractForm.defaultUfBps,
        allowQuote: contractForm.allowQuote,
        allowOrder: contractForm.allowOrder,
        lastLookEnabled: contractForm.lastLookEnabled,
        effectiveDate: contractForm.effectiveDate,
      });
      ElMessage.success(`已为 ${contractOrg.value.name} 批量配置 ${list.length} 家发行商通道`);
    }
    contractOrg.value = null;
    editingContractId.value = null;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存发行商通道失败');
  }
}

async function deleteSingleContract() {
  if (!editingContractId.value) return;
  try {
    await saas.deleteContract(editingContractId.value);
    ElMessage.success('已删除该发行商通道');
    contractOrg.value = null;
    editingContractId.value = null;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除通道失败');
  }
}
</script>

<style scoped>
.buyer-risk-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 10px 0;
}

.risk-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  font-size: 12.5px;
}

.risk-pill small {
  color: var(--ink-3);
  font-size: 12px;
}

.contract-summary {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
}

.contract-tags {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.contract-pill {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  font-size: 12.5px;
}

.admin-init-box {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}

.module-config-card {
  margin-top: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface-2);
}

.module-feature-list {
  display: grid;
  gap: 8px;
  margin-top: 8px;
}

.module-feature-item {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  font-size: 13px;
  cursor: pointer;
}

.module-feature-item input {
  margin-top: 3px;
}

.module-feature-item small {
  display: block;
  margin-top: 2px;
}

.cred-box {
  margin-top: 14px;
  padding: 14px;
  border-radius: 10px;
  background: var(--code-bg);
  color: var(--code-ink);
  font-size: 13.5px;
}
</style>
