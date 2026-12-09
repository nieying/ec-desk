<template>
  <div v-if="liveOrder" class="sheet-backdrop" @click="emit('close')"></div>
  <aside v-if="liveOrder" class="sheet sheet-wide" data-testid="order-detail-drawer">
    <!-- 顶部标题与核心标签 -->
    <div class="row-top drawer-head-row" style="margin-bottom: 10px">
      <div style="min-width: 0; flex: 1">
        <div class="actions" style="gap: 6px; align-items: center; flex-wrap: wrap">
          <h2 style="margin: 0">{{ liveOrder.code }}</h2>
          <span class="badge">{{ sourceLabel(liveOrder.source) }}</span>
          <span v-if="liveOrder.direction === 'unwind'" class="badge danger">提前平仓 Unwind</span>
          <span
            class="badge"
            :class="liveOrder.placedByMode === 'self_directed' ? 'indigo' : 'teal'"
          >
            {{ liveOrder.placedByMode === 'self_directed' ? '终端客户自主下单' : '机构代客下单' }}
          </span>
          <span v-if="liveOrder.contractMode === 'own'" class="badge indigo">自有直签合约</span>
          <span v-else-if="liveOrder.contractMode === 'platform'" class="badge">平台分销合约</span>
          <span v-if="liveOrder.isSplitParent" class="badge amber">母单已拆账</span>
          <span v-if="liveOrder.parentOrderId" class="badge indigo">拆分子单</span>
          <span class="badge" :class="statusMeta.badgeClass">{{ statusMeta.label }}</span>
        </div>
        <p class="hint" style="margin: 4px 0 0">
          {{ liveOrder.productName }} ({{ liveOrder.productCode }}) · 下单时间 {{ liveOrder.createdAt }}
          <template v-if="liveOrder.suitabilityStatus">
            · 适当性：
            <strong :style="{color: liveOrder.suitabilityStatus === 'passed' ? 'var(--teal)' : 'var(--amber)'}">
              {{ liveOrder.suitabilityStatus === 'passed' ? '通过' : '待复核' }}
            </strong>
          </template>
        </p>
      </div>
      <button class="ghost btn-sm drawer-close-btn" type="button" @click="emit('close')">关闭</button>
    </div>

    <!-- 全流程可视化步骤条（支持点击快捷切换至对应操作 Tab） -->
    <div class="order-stepper" data-testid="order-flow-stepper">
      <template v-if="statusMeta.stepIndex >= 0">
        <button
          v-for="(step, idx) in FLOW_STEPS"
          :key="step.key"
          type="button"
          class="step-node step-btn"
          :class="{
            done: idx < statusMeta.stepIndex,
            active: idx === statusMeta.stepIndex,
          }"
          :title="`点击查看「${step.label}」对应操作`"
          @click="jumpToStep(idx)"
        >
          <span class="step-dot">{{ idx < statusMeta.stepIndex ? '✓' : idx + 1 }}</span>
          <span class="step-label">{{ step.label }}</span>
        </button>
      </template>
      <div v-else class="terminal-banner">
        <strong>{{ statusMeta.label }}</strong>
        <span>该订单已终止，所有核心条款与修改历史已只读归档。</span>
      </div>
    </div>

    <div v-if="liveOrder.riskBlockedReason" class="contract-alert" style="margin-bottom: 10px">
      <span>风控提示：{{ liveOrder.riskBlockedReason }}</span>
    </div>
    <div
      v-if="liveOrder.suitabilityNote && liveOrder.suitabilityStatus !== 'passed'"
      class="contract-alert"
      style="margin-bottom: 10px"
    >
      <span>适当性提示：{{ liveOrder.suitabilityNote }}</span>
    </div>

    <!-- 分页标签栏 -->
    <div class="drawer-tabs">
      <button
        type="button"
        class="tab-btn"
        :class="{active: activeTab === 'overview'}"
        data-testid="tab-order-overview"
        @click="activeTab = 'overview'"
      >
        概览与条款
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{active: activeTab === 'workflow'}"
        data-testid="tab-order-workflow"
        @click="activeTab = 'workflow'"
      >
        流程与修改
        <span v-if="editableFields.length" class="tab-pill">可编辑</span>
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{active: activeTab === 'ts'}"
        data-testid="tab-order-ts"
        @click="activeTab = 'ts'"
      >
        定盘 / Final TS 与文档 ({{ (liveOrder.documents || []).length }})
      </button>
      <button
        type="button"
        class="tab-btn"
        :class="{active: activeTab === 'history'}"
        data-testid="tab-order-history"
        @click="activeTab = 'history'"
      >
        变更记录 ({{ (liveOrder.modifications || []).length }})
      </button>
    </div>

    <!-- ==================== TAB 1: 概览与条款 ==================== -->
    <template v-if="activeTab === 'overview'">
      <section class="detail-section">
        <h3>交易对手、托管交割与适当性</h3>
        <div class="kv-grid">
          <div class="kv-item">
            <small>出票发行商</small>
            <strong>{{ saas.issuerLabel(liveOrder.issuerOrgId, liveOrder.issuerName) }}</strong>
            <span v-if="issuerFullName && issuerFullName !== saas.issuerLabel(liveOrder.issuerOrgId, liveOrder.issuerName)" class="hint">
              {{ issuerFullName }}
            </span>
          </div>
          <div class="kv-item">
            <small>签约通道</small>
            <template v-if="liveOrder.contractName">
              <div class="actions" style="gap: 6px; margin-top: 2px">
                <span class="badge" :class="liveOrder.contractMode === 'own' ? 'indigo' : 'teal'">
                  {{ liveOrder.contractMode === 'own' ? '自有直签' : '平台分销' }}
                </span>
                <strong>{{ liveOrder.contractName }}</strong>
              </div>
            </template>
            <span v-else class="hint">{{ liveOrder.source === 'marketplace' ? 'Tap-on 平台分销' : '默认渠道' }}</span>
          </div>
          <div class="kv-item">
            <small>买方机构</small>
            <strong>{{ isIssuer ? 'S&P 分销台（对手方脱敏）' : liveOrder.buyerOrgName }}</strong>
          </div>
          <div class="kv-item">
            <small>终端客户</small>
            <strong>{{ isIssuer ? '对发行商匿名隔离' : liveOrder.endClientName }}</strong>
          </div>
          <div class="kv-item">
            <small>交收托管行 & 交割进度</small>
            <strong>{{ isIssuer ? '由分销台运营协调交收' : saas.custodianLabel(liveOrder.custodianOrgId, liveOrder.custodianName) }}</strong>
            <span v-if="!isIssuer" class="hint" :style="{color: liveOrder.custodianStatus === 'confirmed' ? 'var(--teal)' : 'var(--amber)'}">
              {{ getCustodianStatusLabel(liveOrder.custodianStatus) }}
              <template v-if="liveOrder.custodianConfirmedAt"> · {{ liveOrder.custodianConfirmedAt }}</template>
              <template v-else-if="liveOrder.custodianSentAt"> · {{ liveOrder.custodianSentAt }}</template>
            </span>
          </div>
          <div class="kv-item">
            <small>ISIN / Valoren</small>
            <strong class="mono">{{ liveOrder.isin || '待发行配发' }}</strong>
            <span v-if="liveOrder.valoren" class="mono hint">Valoren: {{ liveOrder.valoren }}</span>
          </div>
          <div class="kv-item">
            <small>关键交易日期</small>
            <span class="mono hint">交易日：{{ liveOrder.tradeDate || '-' }} · 起息日：{{ liveOrder.issueDate || '待定' }}</span>
            <span class="mono hint">估值日：{{ liveOrder.finalValuationDate || '待定' }} · 到期日：{{ liveOrder.maturityDate || '待定' }}</span>
          </div>
          <div class="kv-item">
            <small>关联来源 / 母子单</small>
            <strong class="mono">{{ linkedSourceCode }}</strong>
            <span v-if="splitChildren.length" class="hint">
              已拆分 {{ splitChildren.length }} 笔子单：{{ splitChildren.map((c) => c.code).join(', ') }}
            </span>
          </div>
        </div>
      </section>

      <!-- 期初定盘价（若已录入） -->
      <section v-if="fixingEntries.length" class="detail-section">
        <h3>已锁定期初定盘价 (Initial Fixing Prices)</h3>
        <div class="kv-grid">
          <div v-for="[sym, px] in fixingEntries" :key="sym" class="kv-item">
            <small class="mono">{{ sym }}</small>
            <strong class="mono teal">{{ px }}</strong>
          </div>
        </div>
      </section>

      <!-- 下单执行参数与价格 -->
      <section class="detail-section">
        <h3>下单执行参数与成交定价</h3>
        <div class="kv-grid">
          <div class="kv-item">
            <small>下单方式</small>
            <strong>{{ getOrderExecutionLabel(liveOrder.orderType) }}</strong>
            <span v-if="liveOrder.orderType === 'LIMIT_PRICE' && liveOrder.limitPrice" class="mono hint">
              限价：{{ liveOrder.limitUnderlying }} @ {{ liveOrder.limitPrice }} {{ liveOrder.limitCurrency || liveOrder.currency }}
            </span>
          </div>
          <div class="kv-item">
            <small>下单币种</small>
            <div class="actions" style="gap: 6px; margin-top: 2px">
              <strong class="mono">{{ liveOrder.currency }}</strong>
              <span v-if="isQuanto" class="badge indigo">Quanto 汇兑保护</span>
            </div>
          </div>
          <div class="kv-item">
            <small>{{ quantityTitle }}</small>
            <template v-if="liveOrder.quantityMode === 'shares_per_day' && liveOrder.sharesPerDay">
              <strong class="mono">{{ liveOrder.sharesPerDay.toLocaleString() }} 股/日</strong>
              <span class="mono hint">
                参考 {{ (liveOrder.indicativeNotional || liveOrder.notional).toLocaleString() }} {{ liveOrder.currency }}
              </span>
            </template>
            <template v-else-if="liveOrder.quantityMode === 'total_shares' && liveOrder.totalShares">
              <strong class="mono">{{ liveOrder.totalShares.toLocaleString() }} 股</strong>
              <span class="mono hint">等效 {{ liveOrder.notional.toLocaleString() }} {{ liveOrder.currency }}</span>
            </template>
            <template v-else>
              <strong class="mono">{{ liveOrder.notional.toLocaleString() }} {{ liveOrder.currency }}</strong>
              <span v-if="liveOrder.denomination" class="mono hint">
                面额 {{ liveOrder.denomination.toLocaleString() }}
                <template v-if="liveOrder.notional % liveOrder.denomination === 0">
                  （{{ (liveOrder.notional / liveOrder.denomination).toLocaleString() }} 张）
                </template>
              </span>
            </template>
          </div>
          <div v-if="!isIssuer" class="kv-item">
            <small>{{ liveOrder.direction === 'unwind' ? '二级回购对客价' : '锁定对客价' }}</small>
            <strong class="mono teal" style="font-size: 16px">{{ liveOrder.clientPrice }}{{ solveSuffix }}</strong>
            <span v-if="liveOrder.previousClientPrice != null" class="hint amber">
              重报前：{{ liveOrder.previousClientPrice }}{{ solveSuffix }}
            </span>
          </div>
          <div v-if="isIssuer || canViewInternal" class="kv-item">
            <small>{{ isIssuer ? '本行成交裸价' : '内部裸价 / UF / 毛利' }}</small>
            <template v-if="isIssuer">
              <strong class="mono teal" style="font-size: 16px">{{ liveOrder.nakedPrice }}{{ solveSuffix }}</strong>
            </template>
            <template v-else>
              <strong class="mono">裸 {{ liveOrder.nakedPrice }}{{ solveSuffix }} · UF {{ liveOrder.uf }}%</strong>
              <span class="mono hint">毛利 {{ liveOrder.grossMargin }}% · IB 返佣 {{ liveOrder.ibRebateBps }} bps</span>
            </template>
          </div>
          <div class="kv-item">
            <small>适当性结论</small>
            <strong>{{ liveOrder.suitabilityNote || '已核验' }}</strong>
          </div>
        </div>
      </section>

      <!-- 产品条款参数 -->
      <section class="detail-section">
        <div class="row-top" style="margin-bottom: 8px">
          <h3 style="margin: 0">锁定产品条款参数</h3>
          <span class="hint">共 {{ formattedTerms.all.length }} 项条款</span>
        </div>
        <div v-if="formattedTerms.core.length" class="kv-grid">
          <div v-for="item in formattedTerms.core" :key="item.key" class="kv-item">
            <small>{{ item.label }}</small>
            <strong>{{ item.displayValue }}</strong>
          </div>
        </div>
        <template v-if="formattedTerms.advanced.length">
          <div class="sub-label">进阶与补充条款</div>
          <div class="kv-grid">
            <div v-for="item in formattedTerms.advanced" :key="item.key" class="kv-item">
              <small>{{ item.label }}</small>
              <strong>{{ item.displayValue }}</strong>
            </div>
          </div>
        </template>
      </section>

      <!-- Best Execution 合规比价凭证 -->
      <section
        v-if="!isIssuer && liveOrder.bestExecutionSnapshot && liveOrder.bestExecutionSnapshot.length"
        class="detail-section"
      >
        <h3>Best Execution 最佳执行比价快照</h3>
        <div class="table-wrap">
          <table class="data-table compact">
            <thead>
              <tr>
                <th>发行商</th>
                <th>签约通道</th>
                <th>对客报价</th>
                <th>有效期</th>
                <th>选择结果</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(q, idx) in liveOrder.bestExecutionSnapshot" :key="idx">
                <td><strong>{{ saas.issuerLabel(q.issuerOrgId, q.issuerName) }}</strong></td>
                <td>{{ q.contractName || (q.contractMode === 'own' ? '自有直签' : '平台分销') }}</td>
                <td class="mono">{{ q.clientPrice }}{{ solveSuffix }}</td>
                <td class="hint">{{ q.validUntil || '-' }}</td>
                <td>
                  <span class="badge" :class="q.selected ? 'teal' : ''">{{ q.selected ? '中标成交' : '比价落选' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <!-- ==================== TAB 2: 流程推进、分阶段修改与母单拆账 ==================== -->
    <template v-if="activeTab === 'workflow'">
      <!-- 流程推进操作栏 -->
      <section class="detail-section">
        <div class="row-top" style="margin-bottom: 8px">
          <h3 style="margin: 0">状态流程推进</h3>
          <span class="badge" :class="flowGuide.canActNow ? 'teal' : 'amber'">
            {{ flowGuide.canActNow ? '当前角色可推进下一步' : `等待：${flowGuide.owner}` }}
          </span>
        </div>

        <div class="flow-guide-box" :class="{active: flowGuide.canActNow}" data-testid="order-flow-guide">
          <div class="flow-guide-title">
            <strong>当前节点责任方：{{ flowGuide.owner }}</strong>
          </div>
          <p class="flow-guide-desc">{{ flowGuide.detail }}</p>
          <p v-if="!flowGuide.canActNow && flowGuide.switchHint" class="flow-guide-hint">
            {{ flowGuide.switchHint }}
          </p>
        </div>

        <div class="actions" style="flex-wrap: wrap; gap: 8px; margin-top: 10px">
          <!-- 1. 内部审批 -->
          <template v-if="liveOrder.status === 'pending_approval' && canApproveOrder && !isSelfClient">
            <button class="teal-btn btn-sm" type="button" data-testid="btn-drawer-approve" @click="doApprove(true)">
              审批通过并派发发行商
            </button>
            <button class="ghost danger btn-sm" type="button" @click="doApprove(false)">
              审批否决
            </button>
          </template>

          <!-- 2. 发行商 Last Look / 按合约分权代录回执 / 投行 API 自动回执 -->
          <template v-if="liveOrder.status === 'pending_last_look' && auth.can('order:last_look') && canActIssuerExec">
            <div class="exec-proxy-bar">
              <div class="actions" style="flex-wrap: wrap; gap: 8px; align-items: center">
                <el-input
                  v-model="externalRef"
                  size="small"
                  style="width: 210px"
                  placeholder="外部回执凭证（如 Bloomberg/邮件号，选填）"
                  data-testid="input-external-ref"
                />
                <button
                  class="teal-btn btn-sm"
                  type="button"
                  :disabled="submitting"
                  data-testid="btn-drawer-lastlook-confirm"
                  @click="doLastLook('confirm')"
                >
                  {{ isIssuer ? '确认成交 (Filled)' : isBuyer ? '代录发行商成交回执' : '分销台代录成交' }}
                </button>
                <button
                  v-if="saas.backend.demoFeatures"
                  class="solid btn-sm"
                  type="button"
                  :disabled="submitting"
                  data-testid="btn-sim-api-fill"
                  @click="doSimulateApi('fill')"
                >
                  ⚡ 模拟投行 API 自动回执成交
                </button>
              </div>
              <div class="actions" style="flex-wrap: wrap; gap: 8px; margin-top: 8px; align-items: center">
                <el-input
                  v-model.number="repriceVal"
                  type="number"
                  step="0.1"
                  size="small"
                  style="width: 115px"
                  placeholder="重报新对客价"
                />
                <button class="ghost btn-sm" type="button" :disabled="submitting" @click="doLastLook('reprice')">
                  {{ isIssuer ? '改价重报' : '代录改价重报' }}
                </button>
                <button class="ghost danger btn-sm" type="button" :disabled="submitting" @click="doLastLook('decline')">
                  {{ isIssuer ? '拒单' : '代录发行商拒单' }}
                </button>
              </div>
            </div>
          </template>

          <!-- 3. 买方回应重报 -->
          <template v-if="liveOrder.status === 'repriced' && auth.can('order:create') && isBuyer">
            <button class="teal-btn btn-sm" type="button" @click="doReplyReprice(true)">
              接受重报新价 {{ liveOrder.clientPrice }}{{ solveSuffix }}
            </button>
            <button class="ghost danger btn-sm" type="button" @click="doReplyReprice(false)">放弃关闭</button>
          </template>

          <!-- 4. 起息入存续 / 平仓交割 & 快捷跳转定盘 -->
          <template
            v-if="liveOrder.status === 'confirmed' && !liveOrder.isSplitParent && auth.can('order:confirm_ts') && canActIssuerExec"
          >
            <button
              class="teal-btn btn-sm"
              type="button"
              data-testid="btn-goto-ts-tab"
              @click="activeTab = 'ts'"
            >
              前往录入定盘价与 Final TS →
            </button>
          </template>
          <template
            v-if="
              (liveOrder.status === 'confirmed' || liveOrder.status === 'ts_confirmed') &&
              !liveOrder.isSplitParent &&
              auth.can('order:settle') &&
              canActIssuerExec
            "
          >
            <button class="solid btn-sm" type="button" :disabled="submitting || !!settlementBlock" data-testid="btn-drawer-settle" @click="doSettle">
              {{ liveOrder.direction === 'unwind' ? '确认平仓交割并更新存续持仓' : '确认起息并转入存续引擎' }}
            </button>
            <span v-if="settlementBlock" class="hint">{{ settlementBlock }}</span>
          </template>

          <!-- 5. 成交前撤单 -->
          <template v-if="canCancel && canAmendOrder && !isIssuer">
            <el-input
              v-model="cancelReason"
              size="small"
              placeholder="撤单原因（必填）"
              style="width: 210px"
              data-testid="input-cancel-reason"
            />
            <button
              class="ghost danger btn-sm"
              type="button"
              :disabled="submitting || !cancelReason.trim()"
              data-testid="btn-drawer-cancel"
              @click="doCancel"
            >
              撤销订单
            </button>
          </template>
        </div>

        <!-- 托管交割独立进度条 -->
        <div
          v-if="!isIssuer && (liveOrder.status === 'confirmed' || liveOrder.status === 'ts_confirmed') && !liveOrder.isSplitParent"
          class="sub-card"
          style="margin-top: 12px"
        >
          <div class="row-top" style="margin-bottom: 6px">
            <strong>托管行交割指令跟踪（{{ saas.custodianLabel(liveOrder.custodianOrgId, liveOrder.custodianName) }}）</strong>
            <span class="badge" :class="liveOrder.custodianStatus === 'confirmed' ? 'success' : liveOrder.custodianStatus === 'sent' ? 'indigo' : 'amber'">
              {{ getCustodianStatusLabel(liveOrder.custodianStatus) }}
            </span>
          </div>
          <div v-if="auth.can('order:custodian') && !isSelfClient" class="actions" style="gap: 8px; flex-wrap: wrap">
            <el-input v-model="custodianNote" size="small" placeholder="交割指令备注（如邮件发送编号/扣款确认）" style="flex: 1; min-width: 200px" />
            <button
              v-if="liveOrder.custodianStatus === 'not_sent' || !liveOrder.custodianStatus"
              class="ghost btn-sm"
              type="button"
              data-testid="btn-custodian-sent"
              @click="doCustodian('sent')"
            >
              标记已发托管指令
            </button>
            <button
              v-if="liveOrder.custodianStatus === 'sent' || (saas.backend.demoFeatures && liveOrder.custodianStatus !== 'confirmed')"
              class="teal-btn btn-sm"
              type="button"
              data-testid="btn-custodian-confirm"
              @click="doCustodian('confirmed')"
            >
              标记托管行已确认交割
            </button>
          </div>
        </div>
      </section>

      <!-- 分阶段修改订单信息表单 -->
      <section class="detail-section">
        <div class="row-top" style="margin-bottom: 8px">
          <h3 style="margin: 0">分阶段修改订单信息（留痕审计）</h3>
          <span class="hint">
            {{ editableFields.length ? `当前状态允许修改 ${editableFields.length} 类字段` : '当前状态或角色已锁定，不可修改核心字段' }}
          </span>
        </div>

        <template v-if="editableFields.length && canAmendOrder">
          <div class="edit-grid">
            <div v-if="canEdit('notional')" class="field">
              <label>名义本金 ({{ amendForm.currency }})</label>
              <el-input-number v-model="amendForm.notional" :min="1000" :step="50000" style="width: 100%" />
            </div>
            <div v-if="canEdit('currency')" class="field">
              <label>下单币种</label>
              <el-select v-model="amendForm.currency" style="width: 100%">
                <el-option v-for="c in ORDER_CURRENCIES" :key="c" :label="c" :value="c" />
              </el-select>
            </div>
            <div v-if="canEdit('orderType')" class="field">
              <label>下单方式</label>
              <el-select v-model="amendForm.orderType" style="width: 100%">
                <el-option v-for="opt in ORDER_EXECUTION_LIST" :key="opt.value" :label="opt.label" :value="opt.value" />
              </el-select>
            </div>
            <div v-if="canEdit('limitPrice') && amendForm.orderType === 'LIMIT_PRICE'" class="field">
              <label>限价触发价格</label>
              <el-input-number v-model="amendForm.limitPrice" :precision="2" :step="0.5" style="width: 100%" data-testid="input-amend-limit" />
            </div>
            <div v-if="canEdit('endClientId')" class="field">
              <label>分配终端客户</label>
              <el-select v-model="amendForm.endClientId" clearable placeholder="暂不指定" style="width: 100%">
                <el-option v-for="c in assignableClients" :key="c.id" :label="`${c.name} (${c.isPI ? 'PI' : '非PI'} · ${c.riskLevel})`" :value="c.id" />
              </el-select>
            </div>
            <div v-if="canEdit('custodianOrgId')" class="field">
              <label>交收托管行</label>
              <el-select v-model="amendForm.custodianOrgId" style="width: 100%">
                <el-option v-for="c in custodians" :key="c.id" :label="saas.custodianLabel(c.id, c.name)" :value="c.id" />
              </el-select>
            </div>
            <div v-if="canEdit('isin')" class="field">
              <label>ISIN 编码</label>
              <el-input v-model="amendForm.isin" placeholder="如 XS29..." />
            </div>
            <div v-if="canEdit('valoren')" class="field">
              <label>Valoren</label>
              <el-input v-model="amendForm.valoren" placeholder="如 1358..." />
            </div>
          </div>

          <div class="field" style="margin-top: 10px">
            <label>修改原因（必填，写入订单审计时间线）</label>
            <el-input
              v-model="amendForm.reason"
              placeholder="例如：盘中客户要求调整限价 / 成交后指定终端客户与托管账户"
              data-testid="input-amend-reason"
            />
          </div>
          <div class="actions" style="margin-top: 10px; align-items: center; gap: 10px; flex-wrap: wrap">
            <button
              class="teal-btn btn-sm"
              type="button"
              :disabled="submitting || !changedFieldLabels.length"
              data-testid="btn-submit-amend"
              @click="doAmend"
            >
              {{
                submitting
                  ? '保存中...'
                  : changedFieldLabels.length
                    ? `保存修改并记录留痕（已改 ${changedFieldLabels.length} 项）`
                    : '保存修改并记录留痕'
              }}
            </button>
            <span v-if="changedFieldLabels.length" class="hint" style="color: var(--teal)">
              待提交变更：{{ changedFieldLabels.join('、') }}
            </span>
            <span v-else class="hint">
              请先修改上方任意字段，再填写修改原因保存（修改字段本身不会直接把订单推进至下一状态）
            </span>
          </div>
        </template>
      </section>

      <!-- 母单拆分子单（Block Order Allocation） -->
      <section
        v-if="
          !isIssuer &&
          !isSelfClient &&
          canSplitOrder &&
          (liveOrder.status === 'confirmed' || liveOrder.status === 'ts_confirmed') &&
          !liveOrder.isSplitParent &&
          !liveOrder.parentOrderId &&
          liveOrder.direction !== 'unwind'
        "
        class="detail-section"
      >
        <div class="row-top" style="margin-bottom: 8px">
          <h3 style="margin: 0">母单拆分子单（Block Order Allocation）</h3>
          <button class="ghost btn-sm" type="button" @click="addSplitRow">+ 增加一笔子单</button>
        </div>
        <p class="hint" style="margin-top: 0">
          将母单总名义本金 <strong class="mono">{{ liveOrder.notional.toLocaleString() }} {{ liveOrder.currency }}</strong> 拆分至多位终端客户与托管行；子单自动继承母单条款、定盘价、ISIN 与 Final TS。
        </p>

        <div v-for="(row, idx) in splitRows" :key="idx" class="split-row">
          <el-select v-model="row.endClientId" placeholder="选择终端客户" size="small" style="flex: 1.4">
            <el-option v-for="c in assignableClients" :key="c.id" :label="c.name" :value="c.id" />
          </el-select>
          <el-select v-model="row.custodianOrgId" clearable placeholder="默认随客户托管行" size="small" style="flex: 1">
            <el-option v-for="c in custodians" :key="c.id" :label="saas.custodianLabel(c.id, c.name)" :value="c.id" />
          </el-select>
          <el-input-number v-model="row.notional" :min="1000" :step="50000" size="small" style="width: 150px" />
          <button v-if="splitRows.length > 2" class="ghost danger btn-sm" type="button" @click="splitRows.splice(idx, 1)">删</button>
        </div>

        <div class="row-top" style="margin-top: 8px">
          <span class="mono hint">
            已分配：<strong>{{ splitSum.toLocaleString() }}</strong> / {{ liveOrder.notional.toLocaleString() }} {{ liveOrder.currency }}
            （剩余 <strong :style="{color: Math.abs(splitDiff) < 0.01 ? 'var(--teal)' : 'var(--danger)'}">{{ splitDiff.toLocaleString() }}</strong>）
          </span>
          <button
            class="solid btn-sm"
            type="button"
            :disabled="submitting || Math.abs(splitDiff) > 0.01"
            data-testid="btn-submit-split"
            @click="doSplit"
          >
            确认拆分子单
          </button>
        </div>
      </section>
    </template>

    <!-- ==================== TAB 3: 定盘、Final TS 与文档流 ==================== -->
    <template v-if="activeTab === 'ts'">
      <!-- 发行商 / 分销台 / 自有直签买方管理员：定盘与确认 Final TS -->
      <section
        v-if="
          (liveOrder.status === 'confirmed' || liveOrder.status === 'ts_confirmed') &&
          auth.can('order:confirm_ts') &&
          canActIssuerExec
        "
        class="detail-section"
      >
        <div class="row-top" style="margin-bottom: 8px; flex-wrap: wrap; gap: 8px">
          <h3 style="margin: 0">期初定盘价 (Fixing) 与 Final Term Sheet 确认</h3>
          <div class="actions" style="flex-wrap: wrap; gap: 6px">
            <button
              v-if="liveOrder.status === 'confirmed' && saas.backend.demoFeatures"
              class="solid btn-sm"
              type="button"
              :disabled="submitting"
              data-testid="btn-sim-api-ts"
              @click="doSimulateApi('confirm_ts')"
            >
              ⚡ 模拟投行 API 自动定盘并出 Final TS
            </button>
            <button v-if="saas.backend.demoFeatures" class="ghost btn-sm" type="button" :disabled="fetchingQuotes" @click="fillFixingFromMarket">
              {{ fetchingQuotes ? '拉取行情中...' : '一键拉取 Yahoo 最新股价定盘' }}
            </button>
            <button class="ghost btn-sm" type="button" @click="recalcDatesFromTradeDate">
              按期限自动推算日期
            </button>
          </div>
        </div>

        <div class="edit-grid">
          <div v-for="sym in underlyingSymbols" :key="sym" class="field">
            <label class="mono">{{ sym }} 期初定盘价</label>
            <el-input-number v-model="tsForm.fixingPrices[sym]" :min="0" :step="0.01" style="width: 100%" />
          </div>
          <div class="field">
            <label>ISIN 编码</label>
            <el-input v-model="tsForm.isin" placeholder="录入正式 ISIN" data-testid="input-ts-isin" />
          </div>
          <div class="field">
            <label>Valoren</label>
            <el-input v-model="tsForm.valoren" placeholder="按 Final TS 录入（如有）" />
          </div>
          <div class="field">
            <label>交易日 (Trade Date)</label>
            <el-date-picker
              v-model="tsForm.tradeDate"
              type="date"
              value-format="YYYY-MM-DD"
              format="YYYY-MM-DD"
              placeholder="选择交易日"
              style="width: 100%"
              data-testid="picker-ts-trade-date"
              @change="onTradeDateChange"
            />
          </div>
          <div class="field">
            <label>起息日 (Issue Date)</label>
            <el-date-picker
              v-model="tsForm.issueDate"
              type="date"
              value-format="YYYY-MM-DD"
              format="YYYY-MM-DD"
              placeholder="选择起息日"
              style="width: 100%"
              data-testid="picker-ts-issue-date"
              @change="onIssueDateChange"
            />
          </div>
          <div class="field">
            <label>最终估值日 (Final Valuation)</label>
            <el-date-picker
              v-model="tsForm.finalValuationDate"
              type="date"
              value-format="YYYY-MM-DD"
              format="YYYY-MM-DD"
              placeholder="选择最终估值日"
              style="width: 100%"
              data-testid="picker-ts-final-val-date"
            />
          </div>
          <div class="field">
            <label>到期日 (Maturity Date)</label>
            <el-date-picker
              v-model="tsForm.maturityDate"
              type="date"
              value-format="YYYY-MM-DD"
              format="YYYY-MM-DD"
              placeholder="选择到期日"
              style="width: 100%"
              data-testid="picker-ts-maturity-date"
            />
          </div>
        </div>
        <p class="hint" style="margin: 6px 0 0">
          以上 4 个关键日期已按产品期限（{{ /^\d+$/.test(String(liveOrder.terms?.tenor || '')) ? `${liveOrder.terms?.tenor}m` : (liveOrder.terms?.tenor || '6m') }}）及标的交易所休市日历自动带入；修改交易日或起息日将自动联动推算后续日期，也可手工微调。
        </p>

        <div class="edit-grid" style="margin-top: 10px">
          <div class="field">
            <label>上传 Final Term Sheet (PDF/DOCX ≤ 3MB)</label>
            <div class="file-picker-row">
              <label class="file-pick-btn">
                <input
                  ref="finalTsFileInput"
                  data-testid="input-final-ts-file"
                  type="file"
                  accept=".pdf,.doc,.docx,.png,.jpg,.txt"
                  class="hidden-file-input"
                  @change="onSelectFinalTsFile"
                />
                <span>{{ tsForm.finalTsFileName ? '重新选择文件' : '选择 Final TS 文件' }}</span>
              </label>
              <span v-if="tsForm.finalTsFileName" class="file-picked-name" :title="tsForm.finalTsFileName">
                {{ tsForm.finalTsFileName }}
                <button type="button" class="clear-file-btn" @click="clearFinalTsFile">×</button>
              </span>
              <span v-else class="hint">正式确认需已归档的 Final TS</span>
            </div>
          </div>
          <div class="field">
            <label>定盘与 TS 确认说明</label>
            <el-input v-model="tsForm.reason" placeholder="如：正式出具 Final TS 并锁定收盘定盘价" />
          </div>
        </div>

        <div class="field" style="margin-top: 12px">
          <label>官方观察日历</label>
          <el-input v-model="tsForm.officialSchedule" type="textarea" :rows="3" data-testid="input-official-schedule"
            placeholder="按期次每行填写：原定日,实际观察日,敲出水平（选填）" />
          <span class="hint">日期用 YYYY-MM-DD；未顺延可只填一个日期。正式确认需录入全部观察期。</span>
        </div>

        <div class="actions" style="margin-top: 12px; flex-wrap: wrap; gap: 8px; align-items: center">
          <button class="teal-btn btn-sm" type="button" :disabled="submitting" data-testid="btn-confirm-ts" @click="doConfirmTs">
            {{ submitting ? '提交中...' : liveOrder.status === 'ts_confirmed' ? '更新定盘价 / Final TS 归档' : '确认期初定盘与 Final TS' }}
          </button>
          <button
            v-if="liveOrder.status === 'ts_confirmed' && !liveOrder.isSplitParent && auth.can('order:settle') && canActIssuerExec"
            class="solid btn-sm"
            type="button"
            :disabled="submitting || !!settlementBlock"
            data-testid="btn-ts-tab-settle"
            @click="doSettle"
          >
            {{ liveOrder.direction === 'unwind' ? '下一步：确认平仓交割' : '下一步：确认起息并转入存续引擎 →' }}
          </button>
        </div>
      </section>

      <!-- 通用文档流上传与列表 -->
      <section class="detail-section">
        <h3>订单文档流（Indicative TS / Final TS / 客户签单回执 / 托管指令）</h3>
        <div class="doc-upload-bar">
          <el-select v-model="docForm.type" size="small" style="width: 195px">
            <el-option v-for="t in allowedDocTypes" :key="t" :label="getOrderDocumentTypeLabel(t)" :value="t" />
          </el-select>
          <label class="file-pick-btn">
            <input
              ref="generalDocFileInput"
              type="file"
              accept=".pdf,.doc,.docx,.png,.jpg,.txt"
              class="hidden-file-input"
              @change="onSelectGeneralDocFile"
            />
            <span>{{ docForm.name ? '换文件' : '选择附件' }}</span>
          </label>
          <span v-if="docForm.name" class="file-picked-name" style="max-width: 170px" :title="docForm.name">
            {{ docForm.name }}
            <button type="button" class="clear-file-btn" @click="clearGeneralDocFile">×</button>
          </span>
          <el-input v-model="docForm.note" size="small" placeholder="文档备注（可选）" style="flex: 1; min-width: 130px" />
          <button class="teal-btn btn-sm" type="button" :disabled="submitting || !docForm.name" @click="doUploadDoc">
            上传归档
          </button>
        </div>

        <div v-if="(liveOrder.documents || []).length" class="doc-list">
          <div v-for="doc in liveOrder.documents" :key="doc.id" class="doc-item">
            <div>
              <div class="actions" style="gap: 6px; align-items: center">
                <span class="badge" :class="doc.type === 'final_ts' ? 'teal' : 'indigo'">
                  {{ getOrderDocumentTypeLabel(doc.type) }}
                </span>
                <strong>{{ doc.name }}</strong>
              </div>
              <div class="hint" style="margin-top: 2px">
                上传人：{{ doc.uploadedBy }} ({{ doc.uploadedRole || '-' }}) · {{ doc.uploadedAt }}
                <template v-if="doc.note"> · {{ doc.note }}</template>
              </div>
            </div>
            <button v-if="doc.contentBase64" class="ghost btn-sm" type="button" @click="downloadDoc(doc)">下载/预览</button>
          </div>
        </div>
        <p v-else class="hint" style="margin: 8px 0 0">暂无上传文档，可上传 Indicative TS、客户签单回执、Final TS 或托管指令归档。</p>
      </section>
    </template>

    <!-- ==================== TAB 4: 完整修改与流转记录 ==================== -->
    <template v-if="activeTab === 'history'">
      <section class="detail-section">
        <h3>全链路操作与修改留痕 (Modification Log)</h3>
        <div v-if="(liveOrder.modifications || []).length" class="mod-timeline">
          <div v-for="mod in liveOrder.modifications" :key="mod.id" class="mod-card">
            <div class="row-top" style="margin-bottom: 4px">
              <div class="actions" style="gap: 6px; align-items: center">
                <span class="badge indigo">{{ modActionLabel(mod.action) }}</span>
                <strong>{{ mod.actorName }}</strong>
                <span class="hint">{{ mod.actorRole }}</span>
              </div>
              <span class="mono hint">{{ mod.at }}</span>
            </div>
            <div style="font-size: 13px; margin-bottom: 6px">原因 / 说明：{{ mod.reason }}</div>
            <div v-if="mod.changes && mod.changes.length" class="diff-list">
              <div v-for="(c, i) in mod.changes" :key="i" class="diff-row">
                <span class="diff-label">{{ c.label }}：</span>
                <span class="diff-old">{{ formatOrderModDisplayValue(c.field, c.oldValue) }}</span>
                <span class="diff-arrow">→</span>
                <span class="diff-new">{{ formatOrderModDisplayValue(c.field, c.newValue) }}</span>
              </div>
            </div>
          </div>
        </div>
        <p v-else class="hint">暂无历史变更记录。</p>
      </section>
    </template>
  </aside>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {ElMessage} from 'element-plus';
import {
  canActAsIssuerExecution,
  canCancelOrderStatus,
  computeDefaultOrderDates,
  getCustodianStatusLabel,
  getEditableOrderFields,
  getOrderDocumentTypeLabel,
  formatOrderModDisplayValue,
  getOrderExecutionLabel,
  getOrderStatusMeta,
  ORDER_CURRENCIES,
  ORDER_EXECUTION_LIST,
  parseUnderlyings,
  type CustodianStatus,
  type OrderDocument,
  type OrderDocumentType,
  type OrderEditableField,
  type OrderExecutionType,
  type OrderModificationRecord,
  type TradeOrder,
} from '@ec-desk/shared';
import {api} from '../api/client';
import {useAuthStore} from '../stores/auth';
import {useCatalog} from '../stores/catalog';
import {useSaasStore} from '../stores/saas';
import {useBuyerModules} from '../composables/useBuyerModules';
import {buildFormattedOrderTerms} from '../utils/formatTerms';

const props = defineProps<{
  order: TradeOrder | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

const auth = useAuthStore();
const saas = useSaasStore();
const catalog = useCatalog();
const {hasFeature} = useBuyerModules();
/** 在途可批：仅看岗位权限，机构后来关掉 approve 子功能仍可清完待审单 */
const canApproveOrder = computed(() => auth.can('order:approve'));
const canAmendOrder = computed(() => auth.can('order:amend') && hasFeature('order', 'amend'));
const canSplitOrder = computed(() => auth.can('order:split') && hasFeature('order', 'split'));

const FLOW_STEPS = [
  {key: 'approval', label: '下单与审批'},
  {key: 'last_look', label: '委托 / Last Look'},
  {key: 'fixing', label: '成交定盘 Fixing'},
  {key: 'ts', label: 'Final TS & 托管'},
  {key: 'settled', label: '起息转存续'},
];

const activeTab = ref<'overview' | 'workflow' | 'ts' | 'history'>('overview');
const submitting = ref(false);
const fetchingQuotes = ref(false);
const repriceVal = ref<number | undefined>(undefined);
const cancelReason = ref('');
const custodianNote = ref('');

// 从 store 实时读取最新订单对象，确保操作后抽屉即时刷新
const liveOrder = computed<TradeOrder | null>(() => {
  if (!props.order) return null;
  return saas.orders.find((o) => o.id === props.order!.id) ?? props.order;
});

const isIssuer = computed(() => auth.user?.side === 'issuer');
const isDesk = computed(() => auth.user?.side === 'desk');
const isBuyer = computed(() => auth.user?.side === 'buyer');
const isSelfClient = computed(() => Boolean(auth.user?.linkedEndClientId));
const canViewInternal = computed(() => Boolean(auth.user?.canViewInternalPrice) && isDesk.value);

const statusMeta = computed(() => getOrderStatusMeta(liveOrder.value?.status || 'confirmed'));
const canCancel = computed(() => (liveOrder.value ? canCancelOrderStatus(liveOrder.value.status) : false));

const changedFieldLabels = computed(() => {
  const o = liveOrder.value;
  if (!o) return [];
  const changed: string[] = [];
  if (canEdit('notional') && Number(amendForm.notional) !== Number(o.notional)) changed.push('名义本金');
  if (canEdit('currency') && amendForm.currency !== o.currency) changed.push('下单币种');
  if (canEdit('orderType') && amendForm.orderType !== (o.orderType || 'MARKET_PRICE')) changed.push('下单方式');
  if (
    canEdit('limitPrice') &&
    amendForm.orderType === 'LIMIT_PRICE' &&
    Number(amendForm.limitPrice ?? 0) !== Number(o.limitPrice ?? 0)
  ) {
    changed.push('限价价格');
  }
  if (canEdit('endClientId') && (amendForm.endClientId || '') !== (o.endClientId || '')) changed.push('终端客户');
  if (canEdit('custodianOrgId') && (amendForm.custodianOrgId || '') !== (o.custodianOrgId || '')) changed.push('交收托管行');
  if (canEdit('isin') && (amendForm.isin || '') !== (o.isin || '')) changed.push('ISIN 编码');
  if (canEdit('valoren') && (amendForm.valoren || '') !== (o.valoren || '')) changed.push('Valoren');
  return changed;
});

const issuerExecAccess = computed(() => {
  if (!liveOrder.value || !auth.user) return {allowed: false, reason: ''};
  return canActAsIssuerExecution(liveOrder.value, auth.user.side, {
    isSelfDirectedEndClient: isSelfClient.value,
  });
});

const canActIssuerExec = computed(() => issuerExecAccess.value.allowed);

const flowGuide = computed(() => {
  const o = liveOrder.value;
  if (!o) return {owner: '-', detail: '', switchHint: '', canActNow: false};
  const issuerName = saas.issuerLabel(o.issuerOrgId, o.issuerName);
  const isOwnContract = o.contractMode === 'own';
  switch (o.status) {
    case 'pending_approval': {
      const canAct = canApproveOrder.value && !isSelfClient.value;
      return {
        owner: '买方机构管理员 / 审批岗（或分销台代确认）',
        detail:
          '订单因超过机构风控审批阈值或适当性需复核，处于内部审批环节。买方投顾与终端客户可改单/撤单，不可自批。',
        switchHint: '如需推进至执行阶段，请切换「买方 · 机构管理员」或「分销台」点击「审批通过并派发发行商」。',
        canActNow: canAct,
      };
    }
    case 'pending_last_look': {
      const canAct = auth.can('order:last_look') && canActIssuerExec.value;
      if (isOwnContract) {
        return {
          owner: '买方机构管理员（自有直签代录 / 投行 API） · 分销台',
          detail:
            `本单走「买方自有直签合约」，无需等待发行商 (${issuerName}) 人工登录本系统。买方机构管理员收到邮箱/Bloomberg 成交回执后可直接代录成交，或一键触发「模拟投行 API 自动回执」。`,
          switchHint:
            '当前账号（普通投顾 / 终端客户自主账号）不可代录成交；请切换「买方 · 机构管理员」或「分销台」代录回执或触发投行 API。',
          canActNow: canAct,
        };
      }
      return {
        owner: `分销台交易台（Desk 代录 / 投行 API） · 发行商（${issuerName}）`,
        detail:
          '本单走「平台分销合约」，无需发行商人工登录系统——由分销台交易员按 Bloomberg/邮箱回执代录，或经投行直连 API 自动回推成交。买方任何角色仅可改单或撤单，不可越权代录平台合约成交。',
        switchHint: '如需扭转至下一阶段（成交定盘），请切换「分销台交易台 / 平台管理员」或「发行商」点击代录回执或模拟投行 API。',
        canActNow: canAct,
      };
    }
    case 'repriced': {
      const canAct = auth.can('order:create') && isBuyer.value;
      return {
        owner: '买方下单人（终端客户本人 / 买方投顾 / 机构管理员）',
        detail: `发行商已重新报价为 ${o.clientPrice}${solveSuffix.value}，等待买方确认是否接受新价成交或放弃关闭。`,
        switchHint: '请切换买方下单账号点击「接受重报新价」或「放弃关闭」。',
        canActNow: canAct,
      };
    }
    case 'confirmed': {
      const canAct = (auth.can('order:confirm_ts') || auth.can('order:settle')) && canActIssuerExec.value;
      return {
        owner: isOwnContract ? '买方机构管理员（自有直签）或分销台运营' : `分销台运营（Desk / 投行 API）或发行商（${issuerName}）`,
        detail: isOwnContract
          ? '订单已锁定成交（自有直签合约）。请在「定盘 / Final TS 与文档」Tab 录入期初定盘价、ISIN、上传邮箱收到的 Final TS，或一键模拟投行 API 自动回推；同步可做母单拆账与托管跟踪。'
          : '订单已锁定成交（平台分销合约）。由分销台运营（或投行 API）在「定盘 / Final TS 与文档」Tab 录入定盘价、ISIN 并归档 Final TS；买方机构可同步做母单拆账或推进托管指令。',
        switchHint: isOwnContract
          ? '请切换「买方 · 机构管理员」或「分销台」录入定盘、Final TS 或确认起息。'
          : '请切换「分销台交易台 / 平台管理员」或「发行商」录入定盘、Final TS 或确认起息。',
        canActNow: canAct,
      };
    }
    case 'ts_confirmed': {
      const canAct = auth.can('order:settle') && canActIssuerExec.value;
      return {
        owner: isOwnContract ? '买方机构管理员（自有直签起息与托管） · 分销台' : '分销台运营 / 发行商（起息） · 买方机构（托管指令）',
        detail:
          '期初定盘与 Final Term Sheet 已确认归档。托管交割确认后，点击「确认起息并转入存续引擎」完成交割入库。',
        switchHint: isOwnContract
          ? '请切换「买方 · 机构管理员」或「分销台」点击确认起息。'
          : '请切换「分销台」或「发行商」点击确认起息。',
        canActNow: canAct,
      };
    }
    case 'settled':
      return {
        owner: '已完结 · 进入存续观察引擎',
        detail: '订单已完成起息并生成存续持仓，所有订单字段已只读归档。如需提前赎回，请前往「存续持仓」详情发起 Unwind 平仓。',
        switchHint: '',
        canActNow: false,
      };
    default:
      return {
        owner: '已终止归档',
        detail: '订单已处于终止状态（否决 / 拒单 / 撤单），不可继续推进或修改。',
        switchHint: '',
        canActNow: false,
      };
  }
});

const editableFields = computed<OrderEditableField[]>(() => {
  if (!liveOrder.value || !auth.user) return [];
  return getEditableOrderFields(liveOrder.value, auth.user.side, {
    isSelfDirectedEndClient: isSelfClient.value,
    canConfirmTs: auth.can('order:confirm_ts'),
  });
});

function canEdit(field: OrderEditableField) {
  return editableFields.value.includes(field);
}

const allowedDocTypes = computed<OrderDocumentType[]>(() => {
  if (isIssuer.value) return ['final_ts', 'indicative_ts', 'support_doc'];
  if (isBuyer.value) {
    if (canActIssuerExec.value && auth.can('order:confirm_ts')) {
      return ['final_ts', 'indicative_ts', 'client_confirm', 'custodian_instruction', 'support_doc'];
    }
    return ['indicative_ts', 'client_confirm', 'custodian_instruction', 'support_doc'];
  }
  return ['indicative_ts', 'final_ts', 'client_confirm', 'custodian_instruction', 'support_doc'];
});

const custodians = computed(() => saas.orgs.filter((o) => o.roleType === 'custodian'));
const assignableClients = computed(() => {
  if (!liveOrder.value) return [];
  return saas.endClients.filter((c) => c.buyerOrgId === liveOrder.value!.buyerOrgId);
});

const splitChildren = computed(() => {
  if (!liveOrder.value) return [];
  return saas.orders.filter((o) => o.parentOrderId === liveOrder.value!.id);
});

const underlyingSymbols = computed(() => {
  if (!liveOrder.value) return [];
  return parseUnderlyings(liveOrder.value.terms?.underlying || 'NVDA.US').map((u) => u.code);
});

const fixingEntries = computed(() => {
  const fp = liveOrder.value?.fixingPrices;
  if (!fp) return [];
  return Object.entries(fp);
});

const amendForm = reactive<{
  notional: number;
  currency: string;
  orderType: OrderExecutionType;
  limitUnderlying: string;
  limitPrice: number | undefined;
  endClientId: string;
  custodianOrgId: string;
  isin: string;
  valoren: string;
  reason: string;
}>({
  notional: 0,
  currency: 'USD',
  orderType: 'MARKET_PRICE',
  limitUnderlying: '',
  limitPrice: undefined,
  endClientId: '',
  custodianOrgId: '',
  isin: '',
  valoren: '',
  reason: '',
});

const tsForm = reactive<{
  isin: string;
  valoren: string;
  tradeDate: string;
  issueDate: string;
  finalValuationDate: string;
  maturityDate: string;
  fixingPrices: Record<string, number | undefined>;
  officialSchedule: string;
  finalTsFileName: string;
  finalTsBase64: string;
  finalTsMime: string;
  finalTsSize: number;
  reason: string;
}>({
  isin: '',
  valoren: '',
  tradeDate: '',
  issueDate: '',
  finalValuationDate: '',
  maturityDate: '',
  fixingPrices: {},
  officialSchedule: '',
  finalTsFileName: '',
  finalTsBase64: '',
  finalTsMime: 'application/pdf',
  finalTsSize: 0,
  reason: '',
});

const settlementBlock = computed(() => {
  const order = liveOrder.value;
  if (!order || saas.backend.demoFeatures) return '';
  if (order.direction !== 'unwind' && order.status !== 'ts_confirmed') return '请先确认定盘、Final TS 与官方日历。';
  if (order.custodianStatus !== 'confirmed') return '托管交割未确认。';
  if (order.direction !== 'unwind' && order.issueDate && order.issueDate > new Date().toISOString().slice(0, 10)) return '尚未到起息日。';
  return '';
});

const docForm = reactive<{
  type: OrderDocumentType;
  name: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
  note: string;
}>({
  type: 'indicative_ts',
  name: '',
  mimeType: 'application/pdf',
  sizeBytes: 0,
  contentBase64: '',
  note: '',
});

const splitRows = ref<Array<{endClientId: string; custodianOrgId?: string; notional: number}>>([]);

const splitSum = computed(() => splitRows.value.reduce((s, r) => s + Number(r.notional || 0), 0));
const splitDiff = computed(() => (liveOrder.value ? Math.round((liveOrder.value.notional - splitSum.value) * 100) / 100 : 0));

const finalTsFileInput = ref<HTMLInputElement | null>(null);
const generalDocFileInput = ref<HTMLInputElement | null>(null);

function jumpToStep(idx: number) {
  if (idx === 0 || idx === 1) {
    activeTab.value = 'workflow';
  } else if (idx === 2 || idx === 3) {
    activeTab.value = 'ts';
  } else {
    activeTab.value = 'overview';
  }
}

function recalcDatesFromTradeDate() {
  if (!liveOrder.value) return;
  const calc = computeDefaultOrderDates({
    underlying: liveOrder.value.terms?.underlying,
    tenor: liveOrder.value.terms?.tenor,
    tradeDate: tsForm.tradeDate || undefined,
  });
  tsForm.tradeDate = calc.tradeDate;
  tsForm.issueDate = calc.issueDate;
  tsForm.finalValuationDate = calc.finalValuationDate;
  tsForm.maturityDate = calc.maturityDate;
  ElMessage.success('已按产品期限及交易所休市日历自动推算关键日期');
}

function onTradeDateChange(val: string | null) {
  if (!val || !liveOrder.value) return;
  const calc = computeDefaultOrderDates({
    underlying: liveOrder.value.terms?.underlying,
    tenor: liveOrder.value.terms?.tenor,
    tradeDate: val,
  });
  tsForm.issueDate = calc.issueDate;
  tsForm.finalValuationDate = calc.finalValuationDate;
  tsForm.maturityDate = calc.maturityDate;
}

function onIssueDateChange(val: string | null) {
  if (!val || !liveOrder.value) return;
  const calc = computeDefaultOrderDates({
    underlying: liveOrder.value.terms?.underlying,
    tenor: liveOrder.value.terms?.tenor,
    tradeDate: tsForm.tradeDate || val,
    issueDate: val,
  });
  tsForm.finalValuationDate = calc.finalValuationDate;
  tsForm.maturityDate = calc.maturityDate;
}

function clearFinalTsFile() {
  tsForm.finalTsFileName = '';
  tsForm.finalTsBase64 = '';
  tsForm.finalTsSize = 0;
  if (finalTsFileInput.value) finalTsFileInput.value.value = '';
}

function clearGeneralDocFile() {
  docForm.name = '';
  docForm.contentBase64 = '';
  docForm.sizeBytes = 0;
  if (generalDocFileInput.value) generalDocFileInput.value.value = '';
}

function syncForms(o: TradeOrder | null) {
  if (!o) return;
  amendForm.notional = o.notional;
  amendForm.currency = o.currency;
  amendForm.orderType = o.orderType || 'MARKET_PRICE';
  amendForm.limitUnderlying = o.limitUnderlying || underlyingSymbols.value[0] || '';
  amendForm.limitPrice = o.limitPrice;
  amendForm.endClientId = o.endClientId || '';
  amendForm.custodianOrgId = o.custodianOrgId || '';
  amendForm.isin = o.isin || '';
  amendForm.valoren = o.valoren || '';
  amendForm.reason = '';
  repriceVal.value = o.clientPrice;
  cancelReason.value = '';
  custodianNote.value = '';

  const defaultDates = computeDefaultOrderDates({
    underlying: o.terms?.underlying,
    tenor: o.terms?.tenor,
    tradeDate: o.tradeDate || undefined,
    issueDate: o.issueDate || undefined,
  });
  tsForm.isin = o.isin || '';
  tsForm.valoren = o.valoren || '';
  tsForm.tradeDate = o.tradeDate || defaultDates.tradeDate;
  tsForm.issueDate = o.issueDate || defaultDates.issueDate;
  tsForm.finalValuationDate = o.finalValuationDate || defaultDates.finalValuationDate;
  tsForm.maturityDate = o.maturityDate || defaultDates.maturityDate;
  tsForm.fixingPrices = {};
  for (const u of parseUnderlyings(o.terms?.underlying || 'NVDA.US')) {
    tsForm.fixingPrices[u.code] = o.fixingPrices?.[u.code] ?? (saas.backend.demoFeatures ? u.defaultSpotPrice : undefined);
  }
  tsForm.officialSchedule = (o.officialSchedule ?? []).map(({scheduledDate, adjustedDate, koPct}) =>
    `${scheduledDate},${adjustedDate}${koPct == null ? '' : `,${koPct}`}`).join('\n');
  tsForm.finalTsFileName = '';
  tsForm.finalTsBase64 = '';
  tsForm.reason = '';
  if (finalTsFileInput.value) finalTsFileInput.value.value = '';

  docForm.type = allowedDocTypes.value[0];
  docForm.name = '';
  docForm.contentBase64 = '';
  docForm.note = '';
  if (generalDocFileInput.value) generalDocFileInput.value.value = '';

  const half = Math.round(o.notional / 2);
  splitRows.value = [
    {endClientId: assignableClients.value[0]?.id || '', custodianOrgId: '', notional: half},
    {endClientId: assignableClients.value[1]?.id || assignableClients.value[0]?.id || '', custodianOrgId: '', notional: o.notional - half},
  ];
}

watch(
  () => props.order?.id,
  () => {
    activeTab.value = 'overview';
    syncForms(liveOrder.value);
  },
  {immediate: true},
);

watch(liveOrder, (o) => {
  if (o) syncForms(o);
});

const formattedTerms = computed(() => {
  if (!liveOrder.value) return {core: [], advanced: [], extra: [], all: []};
  const res = buildFormattedOrderTerms({
    terms: liveOrder.value.terms,
    productCode: liveOrder.value.productCode,
    products: catalog.products,
    params: catalog.params,
  });
  return {...res, all: [...res.core, ...res.advanced, ...res.extra]};
});

const issuerFullName = computed(() =>
  liveOrder.value ? saas.orgFullName(liveOrder.value.issuerOrgId, liveOrder.value.issuerName) : '',
);

const isQuanto = computed(() => {
  if (!liveOrder.value) return false;
  const primary = parseUnderlyings(liveOrder.value.terms?.underlying || '')[0];
  return Boolean(primary && liveOrder.value.currency && primary.quoteCurrency !== liveOrder.value.currency);
});

const solveSuffix = computed(() => {
  const key = liveOrder.value?.solveKey || '';
  const atom = catalog.params.find((p) => p.key === key);
  return atom?.suffix ?? '%';
});

const quantityTitle = computed(() => {
  if (liveOrder.value?.quantityMode === 'shares_per_day') return '每日接股 / 累沽数量';
  if (liveOrder.value?.quantityMode === 'total_shares') return '总接股 / 行权股数';
  return '名义本金';
});

const linkedSourceCode = computed(() => {
  if (!liveOrder.value) return '-';
  if (liveOrder.value.parentOrderId) {
    const p = saas.orders.find((o) => o.id === liveOrder.value!.parentOrderId);
    return p ? `母单 ${p.code}` : liveOrder.value.parentOrderId;
  }
  if (liveOrder.value.rfqId) {
    const rfq = saas.rfqs.find((r) => r.id === liveOrder.value!.rfqId);
    return rfq ? rfq.code : liveOrder.value.rfqId;
  }
  if (liveOrder.value.listingId) {
    const l = saas.listings.find((item) => item.id === liveOrder.value!.listingId);
    return l ? l.code : liveOrder.value.listingId;
  }
  return liveOrder.value.source === 'unwind' ? '存续提前平仓' : '线下/二级录入';
});

function sourceLabel(s: TradeOrder['source']) {
  const map: Record<TradeOrder['source'], string> = {
    rfq: '询价成交',
    external: '外部谈妥',
    secondary: '二级再卖',
    marketplace: 'Tap-on 拼单',
    split: '母单拆账',
    unwind: '提前平仓',
  };
  return map[s] || s;
}

function modActionLabel(a: OrderModificationRecord['action']) {
  const map: Record<OrderModificationRecord['action'], string> = {
    create: '下单创建',
    amend: '修改订单',
    cancel: '撤单关闭',
    approve: '内部审批',
    last_look: 'Last Look',
    reprice_reply: '重报回应',
    fixing: '定盘录入',
    confirm_ts: '定盘与 Final TS',
    custodian: '托管交割',
    document: '文档归档',
    split: '母单拆单',
    settle: '起息交割',
    unwind: '提前平仓',
  };
  return map[a] || a;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}

async function onSelectFinalTsFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) {
    ElMessage.warning('附件大小请控制在 3MB 以内');
    return;
  }
  tsForm.finalTsFileName = file.name;
  tsForm.finalTsMime = file.type || 'application/pdf';
  tsForm.finalTsSize = file.size;
  tsForm.finalTsBase64 = await readFileAsBase64(file);
}

async function onSelectGeneralDocFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) {
    ElMessage.warning('附件大小请控制在 3MB 以内');
    return;
  }
  docForm.name = file.name;
  docForm.mimeType = file.type || 'application/pdf';
  docForm.sizeBytes = file.size;
  docForm.contentBase64 = await readFileAsBase64(file);
}

function downloadDoc(doc: OrderDocument) {
  if (!doc.contentBase64) return;
  const a = document.createElement('a');
  a.href = doc.contentBase64;
  a.download = doc.name;
  a.click();
}

async function fillFixingFromMarket() {
  if (!underlyingSymbols.value.length) return;
  fetchingQuotes.value = true;
  try {
    const quotes = await api.getMarketQuotes(underlyingSymbols.value);
    for (const sym of underlyingSymbols.value) {
      if (quotes[sym]?.price) {
        tsForm.fixingPrices[sym] = quotes[sym].price;
      }
    }
    ElMessage.success('已从 Yahoo 行情拉取最新股价并回填定盘价');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '拉取行情失败');
  } finally {
    fetchingQuotes.value = false;
  }
}

async function doApprove(approved: boolean) {
  if (!liveOrder.value) return;
  submitting.value = true;
  try {
    await saas.approveOrder(liveOrder.value.id, approved);
    ElMessage.success(approved ? '审批通过，已流转至发行商终确认' : '已否决该订单');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '审批失败');
  } finally {
    submitting.value = false;
  }
}

const externalRef = ref('');

async function doLastLook(action: 'confirm' | 'reprice' | 'decline') {
  if (!liveOrder.value) return;
  submitting.value = true;
  try {
    await saas.lastLookOrder(
      liveOrder.value.id,
      action,
      action === 'reprice' ? repriceVal.value : undefined,
      undefined,
      externalRef.value.trim() || undefined,
    );
    externalRef.value = '';
    if (action === 'confirm') {
      ElMessage.success('已确认成交，4 项关键日期已自动带入，请继续确认定盘价与 Final TS');
      if (auth.can('order:confirm_ts') && canActIssuerExec.value) {
        activeTab.value = 'ts';
      }
    } else {
      ElMessage.success(action === 'reprice' ? '已发送重报新价' : '已拒单');
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  } finally {
    submitting.value = false;
  }
}

async function doSimulateApi(step: 'fill' | 'confirm_ts') {
  if (!liveOrder.value) return;
  submitting.value = true;
  try {
    await saas.simulateIssuerApi(liveOrder.value.id, step);
    if (step === 'fill') {
      ElMessage.success('已模拟投行直连 API 自动回执成交（Filled），已自动跳转至定盘与 Final TS');
      if (auth.can('order:confirm_ts') && canActIssuerExec.value) {
        activeTab.value = 'ts';
      }
    } else {
      ElMessage.success('已模拟投行直连 API 自动锁定收盘定盘价、配发 ISIN 并归档 Final Term Sheet');
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '模拟投行 API 回执失败');
  } finally {
    submitting.value = false;
  }
}

async function doReplyReprice(accept: boolean) {
  if (!liveOrder.value) return;
  submitting.value = true;
  try {
    await saas.buyerRespondReprice(liveOrder.value.id, accept);
    ElMessage.success(accept ? '已接受重报价，订单成交锁定并自动带入关键交易日期' : '已放弃重报价');
    if (accept && auth.can('order:confirm_ts') && canActIssuerExec.value) {
      activeTab.value = 'ts';
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  } finally {
    submitting.value = false;
  }
}

async function doCancel() {
  if (!liveOrder.value) return;
  if (!cancelReason.value.trim()) {
    ElMessage.warning('请先填写撤单原因');
    return;
  }
  submitting.value = true;
  try {
    await saas.cancelOrder(liveOrder.value.id, cancelReason.value.trim());
    ElMessage.success('订单已撤销并写入变更记录');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '撤单失败');
  } finally {
    submitting.value = false;
  }
}

async function doAmend() {
  if (!liveOrder.value) return;
  if (!amendForm.reason.trim()) {
    ElMessage.warning('请填写修改原因');
    return;
  }
  const payload: Parameters<typeof saas.amendOrder>[1] = {reason: amendForm.reason.trim()};
  if (canEdit('notional') && amendForm.notional !== liveOrder.value.notional) payload.notional = amendForm.notional;
  if (canEdit('currency') && amendForm.currency !== liveOrder.value.currency) payload.currency = amendForm.currency;
  if (canEdit('orderType') && amendForm.orderType !== (liveOrder.value.orderType || 'MARKET_PRICE')) {
    payload.orderType = amendForm.orderType;
  }
  if (canEdit('limitPrice') && amendForm.orderType === 'LIMIT_PRICE' && amendForm.limitPrice !== liveOrder.value.limitPrice) {
    payload.limitUnderlying = amendForm.limitUnderlying || underlyingSymbols.value[0];
    payload.limitPrice = amendForm.limitPrice;
  }
  if (canEdit('endClientId') && amendForm.endClientId !== liveOrder.value.endClientId) {
    payload.endClientId = amendForm.endClientId;
  }
  if (canEdit('custodianOrgId') && amendForm.custodianOrgId !== liveOrder.value.custodianOrgId) {
    payload.custodianOrgId = amendForm.custodianOrgId;
  }
  if (canEdit('isin') && amendForm.isin !== (liveOrder.value.isin || '')) payload.isin = amendForm.isin;
  if (canEdit('valoren') && amendForm.valoren !== (liveOrder.value.valoren || '')) payload.valoren = amendForm.valoren;

  submitting.value = true;
  try {
    await saas.amendOrder(liveOrder.value.id, payload);
    ElMessage.success('订单修改成功，已写入前后对比留痕');
    amendForm.reason = '';
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '修改失败');
  } finally {
    submitting.value = false;
  }
}

async function doCustodian(status: CustodianStatus) {
  if (!liveOrder.value) return;
  submitting.value = true;
  try {
    await saas.updateOrderCustodian(liveOrder.value.id, status, custodianNote.value.trim() || undefined);
    ElMessage.success(`已更新托管状态：${getCustodianStatusLabel(status)}`);
    custodianNote.value = '';
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新托管状态失败');
  } finally {
    submitting.value = false;
  }
}

function addSplitRow() {
  splitRows.value.push({endClientId: assignableClients.value[0]?.id || '', custodianOrgId: '', notional: 0});
}

async function doSplit() {
  if (!liveOrder.value) return;
  submitting.value = true;
  try {
    const children = await saas.splitOrder(
      liveOrder.value.id,
      splitRows.value.map((r) => ({
        endClientId: r.endClientId,
        custodianOrgId: r.custodianOrgId || undefined,
        notional: Number(r.notional),
      })),
      '母单成交后按客户分账拆分',
    );
    ElMessage.success(`母单已拆分为 ${children.length} 笔子单`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '母单拆账失败');
  } finally {
    submitting.value = false;
  }
}

async function doConfirmTs() {
  if (!liveOrder.value) return;
  submitting.value = true;
  try {
    const officialSchedule = tsForm.officialSchedule.trim().split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
      const [scheduledDate, actual, ko, ...rest] = line.split(/[,，]/).map((part) => part.trim());
      const adjustedDate = actual || scheduledDate;
      const koPct = ko ? Number(ko.replace(/%$/, '')) : undefined;
      if (rest.length || !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) || !/^\d{4}-\d{2}-\d{2}$/.test(adjustedDate) ||
          (koPct != null && (!Number.isFinite(koPct) || koPct < 0))) throw new Error(`官方日历第 ${index + 1} 行格式无效`);
      const note = liveOrder.value?.officialSchedule?.find((item) => item.period === index + 1)?.note;
      return {period: index + 1, scheduledDate, adjustedDate, koPct, note};
    });
    await saas.confirmOrderTs(liveOrder.value.id, {
      isin: tsForm.isin || undefined,
      valoren: tsForm.valoren || undefined,
      tradeDate: tsForm.tradeDate || undefined,
      issueDate: tsForm.issueDate || undefined,
      finalValuationDate: tsForm.finalValuationDate || undefined,
      maturityDate: tsForm.maturityDate || undefined,
      fixingPrices: Object.fromEntries(Object.entries(tsForm.fixingPrices).filter((entry): entry is [string, number] => typeof entry[1] === 'number')),
      officialSchedule: officialSchedule.length ? officialSchedule : undefined,
      finalTsDocument: tsForm.finalTsFileName
        ? {
            name: tsForm.finalTsFileName,
            mimeType: tsForm.finalTsMime,
            sizeBytes: tsForm.finalTsSize,
            contentBase64: tsForm.finalTsBase64,
          }
        : undefined,
      reason: tsForm.reason.trim() || undefined,
    });
    ElMessage.success('期初定盘与 Final TS 已确认，订单推进至「待托管起息」');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '确认定盘与 TS 失败');
  } finally {
    submitting.value = false;
  }
}

async function doUploadDoc() {
  if (!liveOrder.value || !docForm.name) return;
  submitting.value = true;
  try {
    await saas.addOrderDocument(liveOrder.value.id, {
      type: docForm.type,
      name: docForm.name,
      mimeType: docForm.mimeType,
      sizeBytes: docForm.sizeBytes,
      contentBase64: docForm.contentBase64 || undefined,
      note: docForm.note.trim() || undefined,
    });
    ElMessage.success(`文档《${docForm.name}》已上传归档`);
    clearGeneralDocFile();
    docForm.note = '';
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '上传文档失败');
  } finally {
    submitting.value = false;
  }
}

async function doSettle() {
  if (!liveOrder.value || settlementBlock.value) return;
  submitting.value = true;
  try {
    await saas.assignIsinAndSettle(liveOrder.value.id, liveOrder.value.isin || '', liveOrder.value.valoren || '');
    ElMessage.success(liveOrder.value.direction === 'unwind' ? '提前平仓已交割并更新存续持仓' : '已起息生效，正式转入存续观察引擎');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '起息交割失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.sheet-wide {
  width: min(860px, 96vw);
  max-width: 96vw;
  overflow-y: auto;
}
.order-stepper {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border-radius: 10px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  flex-wrap: wrap;
}
.step-node {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}
.step-dot {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--muted);
}
.step-node.done {
  color: var(--teal);
}
.step-node.done .step-dot {
  background: var(--teal);
  color: var(--ink-inverse);
  border-color: var(--teal);
}
.step-node.active {
  color: var(--ink);
  font-weight: 700;
}
.step-node.active .step-dot {
  background: var(--ink);
  color: var(--ink-inverse);
  border-color: var(--ink);
}
.terminal-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--danger);
  font-size: 13px;
}
.drawer-tabs {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--line);
  padding-bottom: 8px;
}
.tab-btn {
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.tab-btn:hover:not(.active) {
  background: var(--surface-2);
  color: var(--ink);
}
.tab-btn.active {
  background: var(--ink);
  color: var(--ink-inverse);
  font-weight: 600;
}
.tab-pill {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--teal);
  color: var(--ink-inverse);
  font-weight: 600;
}
.detail-section {
  border-top: 1px solid var(--line);
  padding-top: 12px;
  margin-top: 12px;
}
.detail-section:first-of-type {
  border-top: none;
  padding-top: 0;
  margin-top: 0;
}
.detail-section h3 {
  font-size: 14px;
  margin: 0 0 10px;
  color: var(--ink);
}
.sub-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  margin: 10px 0 6px;
}
.kv-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
}
.kv-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
}
.kv-item small {
  font-size: 11px;
  color: var(--muted);
}
.kv-item strong {
  font-size: 13px;
  word-break: break-word;
}
.edit-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;
}
.sub-card {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
}
.split-row {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}
.doc-upload-bar {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  padding: 10px;
  border: 1px dashed var(--line);
  border-radius: 8px;
  margin-bottom: 10px;
}
.doc-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.doc-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
}
.mod-timeline {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.mod-card {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--teal);
  border-radius: 8px;
  background: var(--surface-2);
}
.diff-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}
.diff-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.diff-label {
  color: var(--muted);
}
.diff-old {
  text-decoration: line-through;
  color: var(--danger);
}
.diff-arrow {
  color: var(--muted);
}
.diff-new {
  font-weight: 600;
  color: var(--teal);
}
.step-btn {
  background: transparent;
  border: none;
  padding: 4px 6px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s ease;
}
.step-btn:hover {
  background: rgba(14, 107, 92, 0.1);
}
.file-picker-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.file-pick-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 5px 12px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.45);
  background: var(--surface-alt);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.file-pick-btn:hover {
  border-color: var(--teal);
  color: var(--teal);
}
.hidden-file-input {
  display: none;
}
.file-picked-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(14, 107, 92, 0.12);
  color: var(--teal);
  font-size: 12px;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.clear-file-btn {
  background: transparent;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  padding: 0 2px;
}
.exec-proxy-bar {
  width: 100%;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-alt);
  border: 1px dashed rgba(14, 107, 92, 0.4);
}
.flow-guide-box {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  font-size: 12.5px;
  line-height: 1.55;
}
.flow-guide-box.active {
  border-color: rgba(14, 107, 92, 0.4);
  background: rgba(14, 107, 92, 0.08);
}
.flow-guide-title {
  color: var(--ink);
  margin-bottom: 3px;
}
.flow-guide-desc {
  margin: 0;
  color: var(--muted);
}
.flow-guide-hint {
  margin: 5px 0 0;
  color: #d97706;
  font-weight: 500;
}
.drawer-head-row {
  flex-wrap: nowrap !important;
  align-items: flex-start !important;
  gap: 10px;
}
.drawer-close-btn {
  flex-shrink: 0;
}
@media (max-width: 640px) {
  .kv-grid,
  .edit-grid {
    grid-template-columns: 1fr;
  }
  .split-row {
    flex-direction: column;
    align-items: stretch;
  }
  .order-stepper {
    flex-shrink: 0;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    padding: 8px;
    gap: 6px;
  }
  .order-stepper::-webkit-scrollbar {
    display: none;
  }
  .step-node {
    flex-shrink: 0;
    white-space: nowrap;
  }
  .drawer-tabs {
    flex-shrink: 0;
    min-height: 40px;
    align-items: center;
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    padding-bottom: 6px;
  }
  .drawer-tabs::-webkit-scrollbar {
    display: none;
  }
  .tab-btn {
    flex-shrink: 0;
    white-space: nowrap;
  }
}
</style>
