<template>
  <div class="page">
    <div class="page-head rfq-page-head">
      <div>
        <h1>{{ isSelfDirectedEndClient ? '终端客户自主询价与下单工作台' : '买方询价与每日报价工作台' }}</h1>
        <p v-if="isSelfDirectedEndClient">
          当前为终端客户自主下单模式（绑定账户：<strong>{{ selfEndClientName }}</strong>）。仅展示与操作您本人的询价、成交与存续持仓，提交订单后按机构风控规则进入审批或直通发行商。
        </p>
        <p v-else>
          面向大数据量询价管理的高密度工作台：支持多维服务端筛选、行内多家比价、一键生成对客报价图片分享与自定义模板导出。
        </p>
      </div>
      <div class="rfq-head-actions">
        <button
          v-if="canExportRfq"
          class="ghost"
          type="button"
          data-testid="btn-open-rfq-export"
          @click="exportModalOpen = true"
        >
          <ActionIcon name="download" />
          <span>自定义导出{{ selectedRfqIds.length ? ` (${selectedRfqIds.length})` : '' }}</span>
        </button>
        <button
          v-if="canCreateRfq"
          class="solid"
          type="button"
          data-testid="btn-open-new-rfq-drawer"
          @click="openNewRfqDrawer()"
        >
          <ActionIcon name="plus" />
          <span>发起新询价</span>
        </button>
      </div>
    </div>

    <MetricStrip
      :items="rfqMetricItems"
      :active-key="activeMetricKey"
      @select="onMetricSelect"
    />

    <!-- 全宽主工作区：高密度分页询价列表 & 晨间每日报价板 -->
    <section class="card-panel">
      <div class="toolbar-row rfq-top-bar">
        <div class="sub-tabs">
          <button
            v-if="hasRfqModule"
            type="button"
            :class="{on: rightTab === 'rfqs'}"
            @click="rightTab = 'rfqs'"
          >
            询价报价台账 ({{ serverTotal }})
          </button>
          <button
            v-if="hasDailyModule"
            type="button"
            :class="{on: rightTab === 'daily'}"
            @click="rightTab = 'daily'"
          >
            晨间每日报价板 ({{ publishedDaily.length }})
          </button>
        </div>

        <div v-if="rightTab === 'rfqs'" class="rfq-view-controls">
          <div class="view-mode-switch">
            <button
              type="button"
              :class="{on: viewMode === 'table'}"
              data-testid="btn-view-table"
              @click="viewMode = 'table'"
            >
              <ActionIcon name="table" :size="13" />
              <span>高密度表格</span>
            </button>
            <button
              type="button"
              :class="{on: viewMode === 'cards'}"
              data-testid="btn-view-cards"
              @click="viewMode = 'cards'"
            >
              <ActionIcon name="cards" :size="13" />
              <span>卡片比价</span>
            </button>
          </div>
          <button class="ghost btn-sm" type="button" @click="fetchRfqPage()">
            <ActionIcon name="refresh" :size="13" />
            <span>刷新</span>
          </button>
        </div>
      </div>

      <!-- 询价台账 Tab -->
      <template v-if="rightTab === 'rfqs'">
        <!-- 多维筛选条（面向大数据量；移动端默认折叠高级筛选释放首屏） -->
        <div class="rfq-filter-bar">
          <div class="rfq-filter-primary">
            <el-input
              v-model="filters.keyword"
              size="small"
              clearable
              placeholder="搜索单号 / 标的股票 / 客户名 / 产品…"
              class="rfq-kw-input"
              data-testid="rfq-filter-keyword"
              @input="onKeywordInput"
              @clear="resetPageAndFetch"
            />
            <button
              class="ghost btn-xs rfq-mobile-filter-toggle"
              type="button"
              @click="mobileFiltersExpanded = !mobileFiltersExpanded"
            >
              <ActionIcon name="filter" :size="13" />
              <span>{{ mobileFiltersExpanded ? '收起筛选' : `筛选${hasActiveFilters ? ' •' : ''}` }}</span>
            </button>
          </div>
          <div class="rfq-filter-extras" :class="{open: mobileFiltersExpanded}">
            <el-select
              v-model="filters.status"
              size="small"
              class="rfq-filter-select"
              placeholder="全部状态"
              data-testid="rfq-filter-status"
              @change="resetPageAndFetch"
            >
              <el-option label="全部状态" value="all" />
              <el-option label="对客价已释放" value="released" />
              <el-option label="发行商比价中" value="inquiring" />
              <el-option label="待分销台认领" value="submitted" />
              <el-option label="已转入订单" value="ordered" />
              <el-option label="报价已过期" value="expired" />
            </el-select>
            <el-select
              v-model="filters.productCode"
              size="small"
              class="rfq-filter-select"
              placeholder="全部产品"
              @change="resetPageAndFetch"
            >
              <el-option label="全部产品" value="all" />
              <el-option
                v-for="p in catalog.products"
                :key="p.code"
                :label="`${p.name} (${p.code})`"
                :value="p.code"
              />
            </el-select>
            <el-date-picker
              v-model="dateRange"
              type="daterange"
              size="small"
              value-format="YYYY-MM-DD"
              range-separator="至"
              start-placeholder="起始日期"
              end-placeholder="结束日期"
              class="rfq-date-picker"
              @change="resetPageAndFetch"
            />
            <label class="rfq-quick-check">
              <input v-model="filters.onlyQuotable" type="checkbox" @change="resetPageAndFetch" />
              <span>仅看可下单报价</span>
            </label>
            <button
              v-if="hasActiveFilters"
              class="ghost btn-xs"
              type="button"
              @click="clearFilters"
            >
              重置筛选
            </button>
          </div>
        </div>

        <!-- 批量选择操作条 -->
        <div v-if="selectedRfqIds.length" class="rfq-bulk-bar">
          <span>已勾选 <strong>{{ selectedRfqIds.length }}</strong> 条询价记录</span>
          <div class="actions">
            <button v-if="canExportRfq" class="ghost btn-xs" type="button" @click="exportModalOpen = true">
              <ActionIcon name="download" :size="13" />
              <span>导出所选 {{ selectedRfqIds.length }} 条</span>
            </button>
            <button class="ghost btn-xs" type="button" @click="selectedRfqIds = []">清空勾选</button>
          </div>
        </div>

        <!-- 列表骨架屏 Loading -->
        <TableSkeleton
          v-if="loadingRfqs || (saas.backend.loading && !pagedRfqs.length)"
          :mode="viewMode"
          :rows="6"
          :cols="6"
        />

        <!-- 视图 1：高密度分页表格（默认，适合大数据量快速浏览） -->
        <div v-else-if="viewMode === 'table'" class="rfq-table-wrap">
          <table class="rfq-table">
            <thead>
              <tr>
                <th style="width: 36px">
                  <input
                    type="checkbox"
                    :checked="allPageSelected"
                    :indeterminate.prop="somePageSelected && !allPageSelected"
                    @change="toggleSelectAllPage"
                  />
                </th>
                <th style="width: 32px"></th>
                <th>询价单号 / 时间</th>
                <th>产品与条款摘要</th>
                <th>客户与规模</th>
                <th>求解目标</th>
                <th>最优对客价 / 报价数</th>
                <th>状态</th>
                <th style="text-align: right">快捷操作</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="rfq in pagedRfqs" :key="rfq.id">
                <tr
                  class="rfq-tr"
                  :class="{expanded: expandedRfqIds.includes(rfq.id), selected: selectedRfqIds.includes(rfq.id)}"
                >
                  <td>
                    <input
                      type="checkbox"
                      :checked="selectedRfqIds.includes(rfq.id)"
                      @change="toggleSelectRfq(rfq.id)"
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      class="rfq-expand-btn"
                      :title="expandedRfqIds.includes(rfq.id) ? '收起报价详情' : '展开多家比价'"
                      @click="toggleExpandRfq(rfq.id)"
                    >
                      {{ expandedRfqIds.includes(rfq.id) ? '▾' : '▸' }}
                    </button>
                  </td>
                  <td>
                    <div class="mono rfq-code">{{ rfq.code }}</div>
                    <div class="hint">{{ formatShortTime(rfq.createdAt) }}</div>
                  </td>
                  <td>
                    <div class="rfq-prod-line">
                      <strong>{{ rfq.productName }}</strong>
                      <span class="rfq-underlying mono">{{ rfq.terms.underlying || '-' }}</span>
                    </div>
                    <div class="rfq-mini-chips">
                      <span>{{ rfq.terms.tenor || '-' }}m</span>
                      <span v-if="rfq.terms.strike && rfq.solveKey !== 'strike'">Strike {{ rfq.terms.strike }}%</span>
                      <span v-if="rfq.terms.ko">KO {{ rfq.terms.ko }}%</span>
                      <span v-if="rfq.terms.kiType && rfq.terms.kiType !== 'NONE'">{{ rfq.terms.kiType }} {{ rfq.terms.ki }}%</span>
                      <span v-if="isSettlementSelectableProduct(rfq.productCode)">
                        {{ normalizeSettlementType(rfq.terms.settlementType) === 'Physical' ? '实物' : '现金' }}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div class="rfq-client-name">{{ rfq.endClientName || '未指定客户' }}</div>
                    <div class="hint">{{ rfqSizeSummary(rfq) }}</div>
                  </td>
                  <td>
                    <span class="chip custom">{{ rfq.solveTitle }}</span>
                  </td>
                  <td>
                    <template v-if="bestQuoteSummary(rfq)">
                      <div class="rfq-best-price mono teal">
                        {{ bestQuoteSummary(rfq)!.price }}{{ rfq.solveSuffix }}
                      </div>
                      <div class="hint">
                        {{ bestQuoteSummary(rfq)!.issuer }}
                        <template v-if="rfq.issuerQuotes.length > 1">
                          · 共 {{ rfq.issuerQuotes.length }} 家
                        </template>
                      </div>
                    </template>
                    <span v-else class="hint">等待回价</span>
                  </td>
                  <td>
                    <span class="badge" :class="statusClass(rfq.status)">{{ statusLabel(rfq.status) }}</span>
                  </td>
                  <td class="rfq-ops-cell">
                    <div class="actions" style="justify-content: flex-end">
                      <button
                        v-if="canShareRfq && hasReleasedQuotes(rfq)"
                        class="ghost btn-xs share-btn"
                        type="button"
                        data-testid="btn-share-quote-img"
                        @click="openShareModal(rfq)"
                      >
                        <ActionIcon name="share" :size="12" />
                        <span>分享报价图</span>
                      </button>
                      <button
                        v-if="canCreateRfq"
                        class="ghost btn-xs"
                        type="button"
                        title="带入相同条款发起新询价"
                        @click="duplicateRfqToDrawer(rfq)"
                      >
                        <ActionIcon name="copy" :size="12" />
                        <span>复制再询</span>
                      </button>
                      <button
                        class="ghost btn-xs"
                        type="button"
                        @click="toggleExpandRfq(rfq.id)"
                      >
                        {{ expandedRfqIds.includes(rfq.id) ? '收起' : `比价(${rfq.issuerQuotes.length})` }}
                      </button>
                    </div>
                  </td>
                </tr>

                <!-- 展开行：高密度多发行商报价阶梯榜（按最优价自动排序，支持 20+ 家报价轻松比价） -->
                <tr v-if="expandedRfqIds.includes(rfq.id)" class="rfq-expand-row">
                  <td colspan="9">
                    <div class="rfq-expand-box">
                      <QuoteLadderPanel
                        v-if="rfq.issuerQuotes.length"
                        :rfq="rfq"
                        :can-place-order="canPlaceFromRfq"
                        :can-create-listing="canCreateListing"
                        :can-share-quote="canShareRfq"
                        :quote-order-allowed="quoteOrderAllowed"
                        :can-order-fn="canOrder"
                        @place-order="openOrderDrawerFromRfq"
                        @open-listing="openListingModal"
                        @share-quote="openShareModal"
                      />
                      <div v-else class="hint" style="margin-top: 4px">
                        {{ rfq.status === 'submitted' ? '询价已发送，正在等待发行商电子回价' : '正在接收多家发行商报价，回价后将按来源合约在此展示' }}
                      </div>
                      <div v-if="rfq.status === 'released' && !canOrder(rfq).allowed" class="hint danger" style="margin-top: 8px">
                        {{ canOrder(rfq).reason }}
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
          <div v-if="!pagedRfqs.length && !loadingRfqs" class="empty">
            {{ hasActiveFilters ? '没有符合当前筛选条件的询价记录，可尝试放宽条件' : '当前买方机构暂无询价记录，点击右上角「+ 发起新询价」开始' }}
          </div>
        </div>

        <!-- 视图 2：卡片比价视图（保留原有完整视觉密度并补齐分享/勾选） -->
        <div v-else class="list-stack">
          <div v-for="rfq in pagedRfqs" :key="rfq.id" class="row-card static">
            <div class="row-top">
              <div style="display: flex; align-items: flex-start; gap: 10px">
                <input
                  type="checkbox"
                  style="margin-top: 4px"
                  :checked="selectedRfqIds.includes(rfq.id)"
                  @change="toggleSelectRfq(rfq.id)"
                />
                <div>
                  <span class="mono">{{ rfq.code }}</span> · <strong>{{ rfq.productName }}</strong>
                  <div class="hint">
                    意向客户：{{ rfq.endClientName }} · {{ rfqSizeSummary(rfq) }} · {{ formatShortTime(rfq.createdAt) }}
                  </div>
                </div>
              </div>
              <div class="actions">
                <button
                  v-if="canShareRfq && hasReleasedQuotes(rfq)"
                  class="ghost btn-xs share-btn"
                  type="button"
                  @click="openShareModal(rfq)"
                >
                  <ActionIcon name="share" :size="12" />
                  <span>分享报价图</span>
                </button>
                <button
                  v-if="canCreateRfq"
                  class="ghost btn-xs"
                  type="button"
                  @click="duplicateRfqToDrawer(rfq)"
                >
                  <ActionIcon name="copy" :size="12" />
                  <span>复制再询</span>
                </button>
                <span v-if="rfq.issuerQuotes.length > 1 && rfq.status === 'released'" class="badge indigo">
                  共 {{ rfq.issuerQuotes.length }} 家报价可选
                </span>
                <span class="badge" :class="statusClass(rfq.status)">{{ statusLabel(rfq.status) }}</span>
              </div>
            </div>

            <div class="chips" style="margin: 8px 0 10px">
              <span class="chip">标的 {{ rfq.terms.underlying || '-' }}</span>
              <span class="chip">期限 {{ rfq.terms.tenor || '-' }}m</span>
              <span v-if="isSettlementSelectableProduct(rfq.productCode)" class="chip">
                {{ normalizeSettlementType(rfq.terms.settlementType) === 'Physical' ? '实物交割' : '现金交割' }}
              </span>
              <span v-if="rfq.terms.strike && rfq.solveKey !== 'strike'" class="chip">执行价 {{ rfq.terms.strike }}%</span>
              <span v-if="rfq.terms.ko" class="chip">敲出 {{ rfq.terms.ko }}%</span>
              <span v-if="rfq.terms.kiType && rfq.terms.kiType !== 'NONE'" class="chip">{{ rfq.terms.kiType }} {{ rfq.terms.ki }}%</span>
              <span class="chip custom">求解：{{ rfq.solveTitle }}</span>
            </div>

            <QuoteLadderPanel
              v-if="rfq.issuerQuotes.length"
              :rfq="rfq"
              :can-place-order="canPlaceFromRfq"
              :can-create-listing="canCreateListing"
              :can-share-quote="canShareRfq"
              :quote-order-allowed="quoteOrderAllowed"
              :can-order-fn="canOrder"
              @place-order="openOrderDrawerFromRfq"
              @open-listing="openListingModal"
              @share-quote="openShareModal"
            />
            <div v-else class="hint" style="margin-top: 6px">
              {{ rfq.status === 'submitted' ? '询价已发送，正在等待发行商电子回价' : '正在接收多家发行商报价，回价后将按来源合约在此展示' }}
            </div>
            <div v-if="rfq.status === 'released' && !canOrder(rfq).allowed" class="hint danger" style="margin-top: 8px">
              {{ canOrder(rfq).reason }}
            </div>
          </div>
          <div v-if="!pagedRfqs.length && !loadingRfqs" class="empty">当前筛选条件下暂无询价记录</div>
        </div>

        <!-- 服务端分页器 -->
        <div class="rfq-pagination">
          <span class="hint">共 {{ serverTotal }} 条询价，当前第 {{ page }} 页</span>
          <el-pagination
            v-model:current-page="page"
            v-model:page-size="pageSize"
            :page-sizes="[10, 20, 50]"
            :total="serverTotal"
            background
            small
            layout="sizes, prev, pager, next"
            @current-change="fetchRfqPage"
            @size-change="resetPageAndFetch"
          />
        </div>
      </template>

      <!-- 晨间每日报价板 -->
      <div v-else class="list-stack">
        <div v-for="dq in publishedDaily" :key="dq.id" class="row-card static">
          <div class="row-top">
            <div>
              <strong>{{ dq.productName }} · {{ dq.underlying }}</strong>
              <div class="hint">{{ dq.currency }} · {{ dq.tenor }} 个月 · 出票行 {{ saas.issuerLabel(dq.issuerOrgId, dq.issuerName) }}</div>
            </div>
            <span class="badge teal">对客 {{ dq.solveTitle }} {{ dq.clientPrice }}%</span>
          </div>
          <div class="chips" style="margin: 8px 0">
            <span v-for="(val, key) in dq.terms" :key="key" class="chip">{{ key }}: {{ val }}</span>
          </div>
          <div class="actions" style="margin-top: 10px">
            <button
              v-if="canPlaceFromDaily"
              class="teal-btn btn-sm"
              type="button"
              @click="openOrderDrawerFromDaily(dq)"
            >
              配置下单要素并下单
            </button>
            <button
              v-if="canShareRfq"
              class="ghost btn-sm share-btn"
              type="button"
              data-testid="btn-daily-share-quote"
              @click="openDailyShareModal(dq)"
            >
              生成对客报价图
            </button>
          </div>
        </div>
        <div v-if="!publishedDaily.length" class="empty">今日暂未发布每日批量报价</div>
      </div>
    </section>

    <!-- 发起新询价宽抽屉（释放主列表 100% 宽度，支持复制条款快速再询） -->
    <div v-if="newRfqDrawerOpen" class="sheet-backdrop" @click="newRfqDrawerOpen = false"></div>
    <aside v-if="newRfqDrawerOpen" class="sheet new-rfq-sheet">
      <div class="panel-head" style="margin-bottom: 12px">
        <div>
          <h2 style="margin: 0">发起新询价</h2>
          <p class="hint" style="margin: 2px 0 0">选择签约发行商通道与结构化条款，提交后实时路由获取多边对客报价</p>
        </div>
        <span class="badge teal">{{ currentProduct?.category || 'Notes' }}</span>
      </div>

      <div v-if="!activeContracts.length && !isSelfDirectedEndClient" class="contract-alert">
        <span>
          当前机构尚未配置生效交易合约。
          <template v-if="auth.can('contract:manage')">请先前往机构合约页配置至少 1 条合约。</template>
          <template v-else>请联系本机构管理员配置合约（当前按机构白名单兜底）。</template>
        </span>
        <router-link v-if="auth.can('contract:manage')" to="/buyer/contracts" class="ghost btn-sm">去配置合约</router-link>
      </div>

      <div v-else-if="isSelfDirectedEndClient" class="hint" style="margin-bottom: 10px; padding: 8px 10px; border-radius: 8px; background: var(--surface-alt); border: 1px solid var(--border)">
        已按您所属服务机构的生效发行商通道自动路由多边询价，仅展示对客净价（机构合约与分销费率已自动屏蔽）。
      </div>

      <div v-if="activeContracts.length" class="field" style="margin-bottom: 10px">
        <div class="row-top" style="margin-bottom: 6px">
          <span>发行商签约通道（支持按发行商与通道多选）</span>
          <div class="actions">
            <button class="ghost btn-xs" type="button" @click="selectContractsByMode('all')">全选</button>
            <button class="ghost btn-xs" type="button" @click="selectContractsByMode('own')">仅自有直签</button>
            <button class="ghost btn-xs" type="button" @click="selectContractsByMode('platform')">仅平台分销</button>
            <span class="hint">已选 {{ selectedContractIds.length }}/{{ activeContracts.length }}</span>
          </div>
        </div>
        <div class="contract-picker" data-testid="rfq-contract-select">
          <button
            v-for="c in activeContracts"
            :key="c.id"
            type="button"
            class="contract-chip"
            :class="{on: selectedContractIds.includes(c.id)}"
            :data-testid="`rfq-contract-opt-${c.id}`"
            @click="toggleContract(c.id)"
          >
            <strong>{{ saas.issuerLabel(c.issuerOrgId, c.name) }}</strong>
            <span class="badge" :class="c.mode === 'own' ? 'indigo' : 'teal'">
              {{ c.mode === 'own' ? '自有' : '平台' }}
            </span>
            <small class="mono">{{ c.defaultUfBps }}bp</small>
            <small v-if="!c.allowOrder" style="color: var(--amber)">仅询价</small>
          </button>
        </div>
        <div v-if="currentProduct && matchingContractsForProduct.length" class="hint" style="margin-top: 4px">
          当前产品将通过
          <strong style="color: var(--ink)">{{ matchingContractsForProduct.length }}</strong> 条发行商通道询价，回价后按发行商与通道分别展示。
        </div>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>{{ isSelfDirectedEndClient ? '本人终端账户（自主下单已锁定）' : '意向终端客户（选填，可先询价后分享）' }}</span>
          <el-select
            v-model="endClientId"
            :clearable="!isSelfDirectedEndClient"
            :disabled="isSelfDirectedEndClient"
            :placeholder="isSelfDirectedEndClient ? '已绑定本人账户' : '暂不指定客户（匿名询价，出价后分享）'"
            style="width: 100%"
            data-testid="rfq-client-select"
          >
            <el-option
              v-for="c in saas.visibleEndClients"
              :key="c.id"
              :label="`${c.name} (${c.riskLevel})`"
              :value="c.id"
            />
          </el-select>
        </label>
        <label class="field">
          <span>产品类型</span>
          <el-select v-model="productId" style="width: 100%" data-testid="rfq-product-select">
            <el-option v-for="p in allowedProducts" :key="p.id" :label="`${p.name} (${p.code})`" :value="p.id" />
          </el-select>
        </label>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>{{ rfqQuantityLabel }}</span>
          <el-input v-model.number="notional" type="number" data-testid="rfq-notional-input" />
        </label>
        <div class="field">
          <span>向发行商披露客户名</span>
          <el-switch
            v-model="discloseEndClient"
            :disabled="!endClientId"
            active-text="披露"
            :inactive-text="endClientId ? '匿名(默认)' : '未指定客户'"
          />
        </div>
      </div>

      <div class="field" style="margin-top: 4px">
        <span>求解项（一条条款只求解一个数）</span>
        <div class="solve-row" style="margin: 0">
          <button
            v-for="param in solveParams"
            :key="param.id"
            type="button"
            :class="{on: solveKey === param.key}"
            @click="solveKey = param.key"
          >
            {{ param.title }}
          </button>
        </div>
      </div>

      <div class="form-grid-2" style="margin-top: 10px">
        <QuoteField
          v-for="param in visibleCommonParams"
          :key="param.id"
          :param="param"
          :label="labelOf(param)"
          :placeholder="param.key === solveKey ? '待发行商报价' : ''"
          :hint="paramHint(param)"
          :disabled="param.key === solveKey"
          :required="param.key !== solveKey && stateOf(param).required"
          v-model="terms[param.key]"
          v-model:bool="boolTerms[param.key]"
        />
      </div>

      <details v-if="visibleAdvancedParams.length" class="advanced-block">
        <summary>进阶条款 ({{ visibleAdvancedParams.length }})</summary>
        <div class="form-grid-2">
          <QuoteField
            v-for="param in visibleAdvancedParams"
            :key="param.id"
            :param="param"
            :label="labelOf(param)"
            :placeholder="param.key === solveKey ? '待发行商报价' : ''"
            :hint="paramHint(param)"
            :disabled="param.key === solveKey"
            :required="false"
            v-model="terms[param.key]"
            v-model:bool="boolTerms[param.key]"
          />
        </div>
      </details>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="newRfqDrawerOpen = false">取消</button>
        <button
          class="solid"
          type="button"
          data-testid="submit-rfq"
          :disabled="!currentProduct || (activeContracts.length > 0 && !selectedContractIds.length)"
          @click="submitRfq"
        >
          发起询价（直连发行商）
        </button>
      </div>
    </aside>

    <!-- 选报价给终端客户下单确认抽屉（统一支持询价与每日报价） -->
    <div v-if="orderDraft" class="sheet-backdrop" @click="orderDraft = null"></div>
    <aside v-if="orderDraft" class="sheet order-sheet">
      <h2>确认报价并给终端客户下单</h2>
      <p class="hint">核对发行商对客价，选择终端客户、下单币种、按股票市场适配的执行方式及交割/数量口径。</p>

      <div class="price-box" style="margin-top: 12px">
        <div class="metric">
          <small>已选出票发行商</small>
          <strong>{{ orderDraft.issuerName }}</strong>
        </div>
        <div class="metric">
          <small>锁定对客价（{{ orderDraft.solveTitle }}）</small>
          <strong class="teal mono">{{ orderDraft.clientPrice }}{{ orderDraft.solveSuffix }}</strong>
        </div>
        <div class="metric">
          <small>价格来源合约</small>
          <strong>
            {{
              orderDraft.contractName
                ? `${orderDraft.contractMode === 'own' ? '[自有] ' : '[平台] '}${orderDraft.contractName}`
                : '平台默认分销通道'
            }}
          </strong>
        </div>
        <div class="metric">
          <small>产品与标的</small>
          <strong>{{ orderDraft.productName }} · {{ orderDraft.underlying }}</strong>
        </div>
      </div>

      <!-- 1. 终端客户（自主下单强制锁定本人；机构代客选填） -->
      <label class="field" style="margin-top: 12px">
        <span>{{ isSelfDirectedEndClient ? '落单账户（自主下单已锁定本人）' : '落单终端客户（选填，可先锁单后分配）' }}</span>
        <el-select
          v-model="orderForm.endClientId"
          :clearable="!isSelfDirectedEndClient"
          :disabled="isSelfDirectedEndClient"
          :placeholder="isSelfDirectedEndClient ? '已锁定本人账户' : '暂不指定客户（先锁单，后续补充客户归属）'"
          style="width: 100%"
          data-testid="order-drawer-client"
        >
          <el-option
            v-for="c in saas.visibleEndClients"
            :key="c.id"
            :label="`${c.name} (${c.riskLevel} · ${c.isPI ? 'PI' : '非PI'})`"
            :value="c.id"
          />
        </el-select>
      </label>

      <div v-if="selectedOrderClient" class="client-summary-box">
        <div><strong>托管行：</strong>{{ custodianName(selectedOrderClient.custodianOrgId) }}</div>
        <div class="mono hint" style="margin-top: 3px">托管账号：{{ selectedOrderClient.custodianAccount }}</div>
        <div class="hint" style="margin-top: 3px">
          风险等级 {{ selectedOrderClient.riskLevel }} · {{ selectedOrderClient.isPI ? '专业投资者 (PI)' : '非 PI 需关注适当性' }} · 负责投顾 {{ selectedOrderClient.advisorName }}
        </div>
      </div>

      <!-- 2. 下单币种 & 按标的股票市场联动的下单方式 -->
      <div class="booking-section">
        <div class="booking-section-head">
          <strong>执行方式与币种</strong>
          <span class="badge indigo">{{ orderMarketMeta.marketSummary }}</span>
        </div>

        <div class="form-grid-2" style="margin-top: 8px">
          <label class="field">
            <span>
              下单币种（Settlement CCY）
              <em v-if="isQuantoOrder" class="quanto-tag">Quanto</em>
            </span>
            <el-select v-model="orderForm.currency" style="width: 100%" data-testid="order-drawer-currency">
              <el-option v-for="ccy in ORDER_CURRENCIES" :key="ccy" :label="ccy" :value="ccy" />
            </el-select>
          </label>

          <label class="field">
            <span>下单方式（按股票市场适配）</span>
            <el-select v-model="orderForm.orderType" style="width: 100%" data-testid="order-drawer-type">
              <el-option
                v-for="opt in orderMarketMeta.options"
                :key="opt.value"
                :label="opt.supported ? opt.label : `${opt.label}（不可用）`"
                :value="opt.value"
                :disabled="!opt.supported"
              >
                <div class="order-opt-row">
                  <span>{{ opt.label }}</span>
                  <small v-if="!opt.supported" class="hint">{{ opt.disabledReason }}</small>
                </div>
              </el-option>
            </el-select>
          </label>
        </div>

        <!-- 限价方式展开标的与限价 -->
        <div v-if="orderForm.orderType === 'LIMIT_PRICE'" class="limit-row">
          <label class="field">
            <span>限价挂钩标的</span>
            <el-select v-model="orderForm.limitUnderlying" style="width: 100%" data-testid="order-drawer-limit-underlying">
              <el-option
                v-for="u in orderMarketMeta.underlyings"
                :key="u.code"
                :label="`${u.code} (${u.quoteCurrency})`"
                :value="u.code"
              />
            </el-select>
          </label>
          <label class="field">
            <span>限价价格（{{ activeLimitCurrency }}）</span>
            <el-input
              v-model.number="orderForm.limitPrice"
              type="number"
              step="0.1"
              placeholder="输入触发限价"
              data-testid="order-drawer-limit-price"
            />
          </label>
        </div>
      </div>

      <!-- 3. 交割类型（AQ / DQ / VAN）与下单数量口径 -->
      <div class="booking-section">
        <div class="booking-section-head">
          <strong>{{ quantitySectionTitle }}</strong>
          <span v-if="isSettlementSelectable" class="badge teal">
            {{ orderForm.settlementType === 'Physical' ? '实物交割 · 填接股数' : '现金交割 · 填名义本金' }}
          </span>
        </div>

        <div v-if="isSettlementSelectable" class="settlement-toggle" data-testid="order-drawer-settlement">
          <button
            type="button"
            :class="{on: orderForm.settlementType === 'Physical'}"
            data-testid="settlement-physical"
            @click="orderForm.settlementType = 'Physical'"
          >
            实物交割（Physical）
            <small>{{ orderDraft.productCode === 'VAN' ? '按总接股数下单' : '按每日接股数下单' }}</small>
          </button>
          <button
            type="button"
            :class="{on: orderForm.settlementType === 'Cash'}"
            data-testid="settlement-cash"
            @click="orderForm.settlementType = 'Cash'"
          >
            现金交割（Cash）
            <small>按名义本金差价结算</small>
          </button>
        </div>

        <!-- AQ / DQ 实物交割：填每日接股数 + 实时测算参考/最大名义本金 -->
        <template v-if="activeQuantityMode === 'shares_per_day'">
          <div class="form-grid-2" style="margin-top: 10px">
            <label class="field">
              <span>每日接股/累沽数量（Shares / Day）</span>
              <el-input
                v-model.number="orderForm.sharesPerDay"
                type="number"
                step="100"
                min="1"
                data-testid="order-drawer-shares-per-day"
              />
            </label>
            <label class="field">
              <span>参考现货价（{{ primaryUnderlyingQuoteCcy }}）</span>
              <el-input
                v-model.number="orderForm.referenceSpotPrice"
                type="number"
                step="1"
                min="0.01"
                data-testid="order-drawer-spot"
              />
            </label>
          </div>

          <div class="calc-grid">
            <div class="calc-card">
              <small>参考名义本金（Indicative）</small>
              <strong class="mono">{{ physicalCalc.indicativeNotional.toLocaleString() }} {{ orderForm.currency }}</strong>
              <span>{{ orderForm.sharesPerDay || 0 }} 股 × {{ physicalCalc.observationDays }} 天 × {{ orderForm.referenceSpotPrice }}</span>
            </div>
            <div class="calc-card highlight">
              <small>最大名义本金（Maximum · {{ physicalCalc.leverageMultiplier }}x）</small>
              <strong class="mono teal">{{ physicalCalc.maxNotional.toLocaleString() }} {{ orderForm.currency }}</strong>
              <span>{{ physicalCalc.leverageMultiplier }}x × {{ orderForm.sharesPerDay || 0 }} 股 × {{ physicalCalc.observationDays }} 天 × {{ physicalCalc.effectiveStrikePrice }}</span>
            </div>
          </div>
        </template>

        <!-- VAN 实物交割：填总接股数 + 测算等效名义本金 -->
        <template v-else-if="activeQuantityMode === 'total_shares'">
          <div class="form-grid-2" style="margin-top: 10px">
            <label class="field">
              <span>总接股/行权股数（Total Shares）</span>
              <el-input
                v-model.number="orderForm.totalShares"
                type="number"
                step="100"
                min="1"
                data-testid="order-drawer-total-shares"
              />
            </label>
            <label class="field">
              <span>参考现货价（{{ primaryUnderlyingQuoteCcy }}）</span>
              <el-input
                v-model.number="orderForm.referenceSpotPrice"
                type="number"
                step="1"
                min="0.01"
                data-testid="order-drawer-spot"
              />
            </label>
          </div>

          <div class="calc-grid single">
            <div class="calc-card highlight">
              <small>等效名义本金（Total Shares × 执行价）</small>
              <strong class="mono teal">{{ physicalCalc.indicativeNotional.toLocaleString() }} {{ orderForm.currency }}</strong>
              <span>{{ orderForm.totalShares || 0 }} 股 × 执行价 {{ physicalCalc.effectiveStrikePrice }}（现货 {{ orderForm.referenceSpotPrice }} × {{ effectiveStrikePct }}%）</span>
            </div>
          </div>
        </template>

        <!-- 票据类或现金交割：填名义本金 + 可选单张面额 -->
        <template v-else>
          <div class="form-grid-2" style="margin-top: 10px">
            <label class="field">
              <span>最终下单名义本金（{{ orderForm.currency }}）</span>
              <el-input
                v-model.number="orderForm.notional"
                type="number"
                step="100000"
                data-testid="order-drawer-notional"
              />
            </label>
            <label v-if="!isSettlementSelectable" class="field">
              <span>单张面额（Denomination，选填）</span>
              <el-input
                v-model.number="orderForm.denomination"
                type="number"
                step="10000"
                placeholder="如 100000"
                data-testid="order-drawer-denomination"
              />
            </label>
          </div>
        </template>
      </div>

      <div v-if="!bookingValidation.valid" class="approval-hint danger-box">
        <strong>下单校验未通过：</strong>{{ bookingValidation.error }}
      </div>
      <div v-else class="approval-hint" :class="willNeedApproval ? 'amber-box' : 'teal-box'">
        <template v-if="willNeedApproval">
          <strong>将触发买方内部审批：</strong>测算名义规模（{{ bookingValidation.finalNotional.toLocaleString() }} {{ orderForm.currency }}）{{
            approvalThresholdUsd > 0 ? `≥ 本机构审批阈值 ${approvalThresholdUsd.toLocaleString()} USD ` : ''
          }}或为 Step-down SCN，提交后将进入本机构审批岗队列，放行后再送发行商 Last Look。
        </template>
        <template v-else>
          <strong>直通发行商 Last Look：</strong>测算名义规模（{{ bookingValidation.finalNotional.toLocaleString() }} {{ orderForm.currency }}）低于内部审批阈值，确认提交后将直接发往 {{ orderDraft.issuerName }} 做成交终确认。
        </template>
      </div>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="orderDraft = null">取消</button>
        <button
          class="teal-btn"
          type="button"
          data-testid="btn-confirm-place-order"
          :disabled="submittingOrder || !bookingValidation.valid"
          @click="confirmPlaceOrder"
        >
          {{ submittingOrder ? '提交订单中…' : '确认提交订单' }}
        </button>
      </div>
    </aside>

    <!-- 挂出 Marketplace 抽屉 -->
    <div v-if="listingTarget" class="sheet-backdrop" @click="listingTarget = null"></div>
    <aside v-if="listingTarget" class="sheet">
      <h2>发起 Marketplace 跟单</h2>
      <p class="hint">
        基于 <strong>{{ listingQuote ? saas.issuerLabel(listingQuote.issuerOrgId, listingQuote.issuerName) : '' }}</strong> 的对客价（{{ listingQuote?.clientPrice }}{{ listingTarget.solveSuffix }}）挂出拼单，供多方按面额整数倍申购。
      </p>
      <label class="field" style="margin-top: 12px">
        <span>产品与标的</span>
        <el-input :model-value="`${listingTarget.productName} · ${listingTarget.terms.underlying}`" disabled />
      </label>
      <label class="field">
        <span>每张面额（Denomination）</span>
        <el-input v-model.number="listingForm.denomination" type="number" />
      </label>
      <label class="field">
        <span>最小发行额（Min Issue Size）</span>
        <el-input v-model.number="listingForm.minSize" type="number" />
      </label>
      <label class="field">
        <span>最大募集额（Max Offering Size）</span>
        <el-input v-model.number="listingForm.maxSize" type="number" />
      </label>
      <label class="field">
        <span>募集截止时间</span>
        <el-input v-model="listingForm.deadline" />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="listingTarget = null">取消</button>
        <button class="solid" type="button" data-testid="btn-confirm-listing" @click="confirmLaunchListing">挂出跟单</button>
      </div>
    </aside>

    <!-- 对客报价图片分享弹窗 -->
    <QuoteShareModal
      v-model:open="shareModalOpen"
      :rfq="shareRfqTarget"
      :initial-quote-id="shareInitialQuoteId"
      :daily-quote="shareDailyTarget"
    />

    <!-- 自定义模板导出弹窗 -->
    <ExportTemplateModal
      v-model:open="exportModalOpen"
      module="rfq"
      :selected-ids="selectedRfqIds"
      :filters="activeExportFilters"
      :total-filtered-count="serverTotal"
    />
  </div>
</template>

<script setup lang="ts">
import {computed, onMounted, reactive, ref, watch} from 'vue';
import {useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import QuoteField from '@/components/QuoteField.vue';
import QuoteShareModal from '@/components/QuoteShareModal.vue';
import ExportTemplateModal from '@/components/ExportTemplateModal.vue';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import ActionIcon from '@/components/ActionIcon.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';
import QuoteLadderPanel from '@/components/QuoteLadderPanel.vue';
import {
  bestQuoteSummary as buildBestQuoteSummary,
  calcPhysicalSharesNotional,
  canBuyerOrderRfq,
  evaluateParamState,
  formatShortTime,
  getAvailableOrderTypesForUnderlyings,
  getBestReleasedQuoteId,
  getOrderExecutionLabel,
  hasReleasedQuotes,
  isQuoteContractOrderable,
  isSettlementSelectableProduct,
  normalizeSettlementType,
  ORDER_CURRENCIES,
  parseUnderlyings,
  resolveOrderQuantityMode,
  rfqStatusClass,
  rfqStatusLabel,
  validateOrderBooking,
  type DailyQuoteItem,
  type IssuerQuote,
  type OrderExecutionType,
  type ParamAtom,
  type RfqRequest,
  type RfqStatus,
  type SettlementType,
} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';
import {useBuyerModules} from '@/composables/useBuyerModules';
import {api} from '@/api/client';

const router = useRouter();
const auth = useAuthStore();
const catalog = useCatalog();
const saas = useSaasStore();
const {hasModule, hasFeature} = useBuyerModules();

const hasRfqModule = computed(() => hasModule('rfq'));
const hasDailyModule = computed(() => hasModule('daily'));
const canCreateRfq = computed(() => auth.can('rfq:create') && hasFeature('rfq', 'create'));
const canExportRfq = computed(() => hasFeature('rfq', 'export'));
const canShareRfq = computed(() => hasFeature('rfq', 'share'));
const canPlaceFromRfq = computed(
  () => auth.can('order:create') && hasFeature('rfq', 'place_order') && hasModule('order'),
);
const canPlaceFromDaily = computed(
  () => auth.can('order:create') && hasFeature('daily', 'place_order') && hasModule('order'),
);
const canCreateListing = computed(
  () => auth.can('marketplace:create') && hasFeature('marketplace', 'create') && hasModule('marketplace'),
);

const rightTab = ref<'rfqs' | 'daily'>(hasModule('rfq') ? 'rfqs' : 'daily');
watch([hasRfqModule, hasDailyModule], () => {
  if (rightTab.value === 'rfqs' && !hasRfqModule.value && hasDailyModule.value) rightTab.value = 'daily';
  if (rightTab.value === 'daily' && !hasDailyModule.value && hasRfqModule.value) rightTab.value = 'rfqs';
});

const viewMode = ref<'table' | 'cards'>(
  typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'table',
);
const mobileFiltersExpanded = ref(false);
const newRfqDrawerOpen = ref(false);

// 服务端分页 & 大数据量多维筛选状态
const loadingRfqs = ref(false);
const page = ref(1);
const pageSize = ref(20);
const serverTotal = ref(0);
const pagedRfqs = ref<RfqRequest[]>([]);
const serverStats = reactive({total: 0, pending: 0, quoted: 0, ordered: 0});
const expandedRfqIds = ref<string[]>([]);
const selectedRfqIds = ref<string[]>([]);
const dateRange = ref<[string, string] | null>(null);
const filters = reactive({
  keyword: '',
  status: 'all',
  productCode: 'all',
  onlyQuotable: false,
});

// 报价图分享 & 自定义模板导出弹窗状态
const shareModalOpen = ref(false);
const shareRfqTarget = ref<RfqRequest | null>(null);
const shareInitialQuoteId = ref<string | undefined>(undefined);
const shareDailyTarget = ref<DailyQuoteItem | null>(null);
const exportModalOpen = ref(false);

let keywordDebounceTimer: ReturnType<typeof setTimeout> | null = null;

const activeExportFilters = computed(() => ({
  keyword: filters.keyword.trim() || undefined,
  status: filters.status !== 'all' ? filters.status : undefined,
  productCode: filters.productCode !== 'all' ? filters.productCode : undefined,
  dateFrom: dateRange.value?.[0] || undefined,
  dateTo: dateRange.value?.[1] || undefined,
  onlyQuotable: filters.onlyQuotable || undefined,
}));

const hasActiveFilters = computed(
  () =>
    Boolean(filters.keyword.trim()) ||
    filters.status !== 'all' ||
    filters.productCode !== 'all' ||
    Boolean(dateRange.value?.length) ||
    filters.onlyQuotable,
);

const rfqMetricItems = computed<MetricStripItem[]>(() => [
  {
    key: 'all',
    label: '全部询价',
    value: serverStats.total,
    tone: 'neutral',
    hint: '查看全部询价台账（支持服务端分页检索）',
  },
  {
    key: 'released',
    label: '已释放可挑价',
    value: serverStats.quoted,
    tone: 'teal',
    hint: '点击筛选已释放对客价、可下单或出图分享的询价',
  },
  {
    key: 'inquiring',
    label: '等待回价 / 处理中',
    value: serverStats.pending,
    tone: 'amber',
    hint: '点击筛选发行商正在比价或待认领的询价',
  },
  {
    key: 'ordered',
    label: '已转入订单',
    value: serverStats.ordered,
    tone: 'indigo',
    hint: '点击查看已转入交易订单的询价记录',
  },
  {
    key: 'daily',
    label: '晨间每日报价板',
    value: publishedDaily.value.length,
    tone: 'teal',
    hint: `点击切换至晨间每日报价板（名下可用客户 ${saas.visibleEndClients.length} 位）`,
  },
]);

const activeMetricKey = computed(() => {
  if (rightTab.value === 'daily') return 'daily';
  if (filters.status === 'released') return 'released';
  if (filters.status === 'inquiring' || filters.status === 'submitted') return 'inquiring';
  if (filters.status === 'ordered') return 'ordered';
  return 'all';
});

function onMetricSelect(key: string) {
  if (key === 'daily') {
    rightTab.value = 'daily';
    return;
  }
  rightTab.value = 'rfqs';
  filters.status = key === 'all' ? 'all' : key;
  resetPageAndFetch();
}

const allPageSelected = computed(
  () => pagedRfqs.value.length > 0 && pagedRfqs.value.every((r) => selectedRfqIds.value.includes(r.id)),
);
const somePageSelected = computed(() =>
  pagedRfqs.value.some((r) => selectedRfqIds.value.includes(r.id)),
);

let rfqRequestVersion = 0;
watch(() => saas.workspaceRevision.rfq, () => void fetchRfqPage());

async function fetchRfqPage() {
  const request = ++rfqRequestVersion;
  loadingRfqs.value = true;
  try {
    const res = await api.queryRfqs({
      page: page.value,
      pageSize: pageSize.value,
      keyword: filters.keyword,
      status: filters.status,
      productCode: filters.productCode,
      dateFrom: dateRange.value?.[0],
      dateTo: dateRange.value?.[1],
      onlyQuotable: filters.onlyQuotable,
    });
    if (request !== rfqRequestVersion) return;
    pagedRfqs.value = res.items;
    serverTotal.value = res.total;
    serverStats.total = res.stats.total;
    serverStats.pending = res.stats.pending;
    serverStats.quoted = res.stats.quoted;
    serverStats.ordered = res.stats.ordered;
    // 默认自动展开第一条已释放可比价记录（若当前无展开项）
    if (expandedRfqIds.value.length === 0 && res.items.length > 0) {
      const firstReleased = res.items.find((r) => r.issuerQuotes.length > 0);
      if (firstReleased) expandedRfqIds.value = [firstReleased.id];
    }
  } catch {
    if (request !== rfqRequestVersion) return;
    // 兜底使用前端已同步数据
    pagedRfqs.value = saas.visibleRfqs;
    serverTotal.value = saas.visibleRfqs.length;
    serverStats.total = saas.visibleRfqs.length;
    serverStats.quoted = saas.visibleRfqs.filter((r) => r.status === 'released').length;
    serverStats.pending = saas.visibleRfqs.filter((r) => ['submitted', 'inquiring'].includes(r.status)).length;
    serverStats.ordered = saas.visibleRfqs.filter((r) => r.status === 'ordered').length;
  } finally {
    if (request === rfqRequestVersion) loadingRfqs.value = false;
  }
}

function resetPageAndFetch() {
  page.value = 1;
  void fetchRfqPage();
}

function onKeywordInput() {
  if (keywordDebounceTimer) clearTimeout(keywordDebounceTimer);
  keywordDebounceTimer = setTimeout(() => {
    resetPageAndFetch();
  }, 260);
}

function clearFilters() {
  filters.keyword = '';
  filters.status = 'all';
  filters.productCode = 'all';
  filters.onlyQuotable = false;
  dateRange.value = null;
  resetPageAndFetch();
}

function toggleExpandRfq(id: string) {
  if (expandedRfqIds.value.includes(id)) {
    expandedRfqIds.value = expandedRfqIds.value.filter((x) => x !== id);
  } else {
    expandedRfqIds.value = [...expandedRfqIds.value, id];
  }
}

function toggleSelectRfq(id: string) {
  if (selectedRfqIds.value.includes(id)) {
    selectedRfqIds.value = selectedRfqIds.value.filter((x) => x !== id);
  } else {
    selectedRfqIds.value = [...selectedRfqIds.value, id];
  }
}

function toggleSelectAllPage() {
  const ids = pagedRfqs.value.map((r) => r.id);
  if (allPageSelected.value) {
    const removeSet = new Set(ids);
    selectedRfqIds.value = selectedRfqIds.value.filter((id) => !removeSet.has(id));
  } else {
    const merged = new Set([...selectedRfqIds.value, ...ids]);
    selectedRfqIds.value = [...merged];
  }
}

function bestQuoteSummary(rfq: RfqRequest): {price: number; issuer: string} | null {
  return buildBestQuoteSummary(rfq, bestQuoteId(rfq), saas.issuerLabel);
}

function openShareModal(rfq: RfqRequest, quoteId?: string) {
  if (!canShareRfq.value) return;
  shareDailyTarget.value = null;
  shareRfqTarget.value = rfq;
  shareInitialQuoteId.value = quoteId;
  shareModalOpen.value = true;
}

function openDailyShareModal(dq: DailyQuoteItem) {
  if (!canShareRfq.value) return;
  shareRfqTarget.value = null;
  shareInitialQuoteId.value = undefined;
  shareDailyTarget.value = dq;
  shareModalOpen.value = true;
}

function openNewRfqDrawer() {
  newRfqDrawerOpen.value = true;
}

function duplicateRfqToDrawer(rfq: RfqRequest) {
  const matchedProd = allowedProducts.value.find((p) => p.code === rfq.productCode);
  if (matchedProd) {
    productId.value = matchedProd.id;
  }
  solveKey.value = rfq.solveKey;
  notional.value = rfq.notional;
  if (!isSelfDirectedEndClient.value) {
    endClientId.value = rfq.endClientId || '';
  }
  Object.keys(terms).forEach((k) => delete terms[k]);
  Object.entries(rfq.terms || {}).forEach(([k, v]) => {
    terms[k] = String(v);
    boolTerms[k] = String(v) === 'yes';
  });
  newRfqDrawerOpen.value = true;
  ElMessage.info(`已带入 ${rfq.code} 的核心条款，修改后即可重新发起询价`);
}

onMounted(() => {
  void fetchRfqPage();
});

watch(
  () => saas.visibleRfqs.length,
  () => {
    void fetchRfqPage();
  },
);
const selectedContractIds = ref<string[]>([]);
const endClientId = ref('');
const productId = ref('prod-FCN');
const solveKey = ref('couponPA');
const notional = ref(1_000_000);
const discloseEndClient = ref(false);
const terms = reactive<Record<string, string>>({});
const boolTerms = reactive<Record<string, boolean>>({});

interface OrderDraftContext {
  kind: 'rfq' | 'daily';
  rfq?: RfqRequest;
  quote?: IssuerQuote;
  daily?: DailyQuoteItem;
  productCode: string;
  productName: string;
  underlying: string;
  currency: string;
  defaultNotional: number;
  defaultEndClientId?: string;
  issuerName: string;
  contractName?: string;
  contractMode?: 'platform' | 'own';
  solveTitle: string;
  solveSuffix: string;
  clientPrice: number;
  validUntil: string;
  terms: Record<string, string>;
}

const orderDraft = ref<OrderDraftContext | null>(null);
const orderForm = reactive<{
  endClientId: string;
  currency: string;
  orderType: OrderExecutionType;
  limitUnderlying: string;
  limitPrice: number | undefined;
  settlementType: SettlementType;
  notional: number;
  sharesPerDay: number;
  totalShares: number;
  referenceSpotPrice: number;
  denomination: number | undefined;
}>({
  endClientId: '',
  currency: 'USD',
  orderType: 'MARKET_PRICE',
  limitUnderlying: '',
  limitPrice: undefined,
  settlementType: 'Physical',
  notional: 1_000_000,
  sharesPerDay: 500,
  totalShares: 2000,
  referenceSpotPrice: 150,
  denomination: undefined,
});
const submittingOrder = ref(false);

const selectedOrderClient = computed(() =>
  saas.visibleEndClients.find((c) => c.id === orderForm.endClientId),
);

const orderMarketMeta = computed(() =>
  getAvailableOrderTypesForUnderlyings(orderDraft.value?.underlying),
);

const isSettlementSelectable = computed(() =>
  orderDraft.value ? isSettlementSelectableProduct(orderDraft.value.productCode) : false,
);

const activeQuantityMode = computed(() =>
  orderDraft.value
    ? resolveOrderQuantityMode(
        orderDraft.value.productCode,
        isSettlementSelectable.value ? orderForm.settlementType : undefined,
      )
    : 'notional',
);

const primaryUnderlyingQuoteCcy = computed(
  () => orderMarketMeta.value.underlyings[0]?.quoteCurrency || 'USD',
);

const isQuantoOrder = computed(
  () => Boolean(orderDraft.value) && orderForm.currency !== primaryUnderlyingQuoteCcy.value,
);

const activeLimitCurrency = computed(() => {
  const matched = orderMarketMeta.value.underlyings.find((u) => u.code === orderForm.limitUnderlying);
  return matched?.quoteCurrency || primaryUnderlyingQuoteCcy.value;
});

const effectiveStrikePct = computed(() => {
  if (orderDraft.value?.rfq?.solveKey === 'strike' && orderDraft.value.clientPrice > 0) {
    return orderDraft.value.clientPrice;
  }
  const raw = orderDraft.value?.terms.strike || '100';
  return Number(String(raw).replace('%', '')) || 100;
});

const physicalCalc = computed(() => {
  if (!orderDraft.value) {
    return {indicativeNotional: 0, maxNotional: 0, observationDays: 126, leverageMultiplier: 1, effectiveStrikePrice: 0};
  }
  return calcPhysicalSharesNotional({
    productCode: orderDraft.value.productCode,
    sharesPerDay: orderForm.sharesPerDay,
    totalShares: orderForm.totalShares,
    referenceSpotPrice: orderForm.referenceSpotPrice,
    strikePct: effectiveStrikePct.value,
    totalDays: Number(orderDraft.value.terms.totalDays || 0) || undefined,
    tenorMonths: Number(String(orderDraft.value.terms.tenor || '6').replace(/\D/g, '')) || 6,
    normalLeveraged: orderDraft.value.terms.normalLeveraged,
    leveragePct: Number(String(orderDraft.value.terms.leverage || '200').replace('%', '')) || 200,
  });
});

const bookingValidation = computed(() => {
  if (!orderDraft.value) {
    return {valid: false, error: '', quantityMode: 'notional' as const, finalNotional: 0};
  }
  return validateOrderBooking({
    productCode: orderDraft.value.productCode,
    underlying: orderDraft.value.underlying,
    currency: orderForm.currency,
    orderType: orderForm.orderType,
    limitUnderlying: orderForm.limitUnderlying,
    limitPrice: orderForm.limitPrice,
    settlementType: isSettlementSelectable.value ? orderForm.settlementType : undefined,
    notional: orderForm.notional,
    sharesPerDay: orderForm.sharesPerDay,
    totalShares: orderForm.totalShares,
    referenceSpotPrice: orderForm.referenceSpotPrice,
    denomination: orderForm.denomination || undefined,
    terms: orderDraft.value.terms,
  });
});

const quantitySectionTitle = computed(() => {
  if (!orderDraft.value) return '下单规模';
  if (isSettlementSelectable.value) return `交割类型与下单数量（${orderDraft.value.productCode}）`;
  return '名义本金与票据面额';
});

const approvalThresholdUsd = computed(() => saas.currentBuyerOrg?.approvalThresholdUsd ?? 1_000_000);
const orderApprovalEnabled = computed(() => saas.currentBuyerOrg?.orderApprovalEnabled !== false);

const willNeedApproval = computed(() => {
  if (!orderDraft.value || !bookingValidation.value.valid) return false;
  if (!orderApprovalEnabled.value) return false;
  return (
    (approvalThresholdUsd.value > 0 && bookingValidation.value.finalNotional >= approvalThresholdUsd.value) ||
    orderDraft.value.productCode === 'STEP_SCN'
  );
});

// Marketplace 挂单抽屉状态
const listingTarget = ref<RfqRequest | null>(null);
const listingQuote = ref<IssuerQuote | null>(null);
const listingForm = reactive({
  denomination: 100_000,
  minSize: 500_000,
  maxSize: 1_000_000,
  deadline: '2026-12-03 16:00',
});

const activeContracts = computed(() =>
  saas.activeOrgContracts.filter((c) => c.allowQuote !== false),
);

function selectContractsByMode(mode: 'all' | 'own' | 'platform') {
  const matched =
    mode === 'all'
      ? activeContracts.value
      : activeContracts.value.filter((c) => c.mode === mode);
  if (!matched.length) {
    ElMessage.info(mode === 'own' ? '当前机构暂无生效的自有直签通道' : '当前机构暂无生效的平台分销通道');
    return;
  }
  selectedContractIds.value = matched.map((c) => c.id);
}

const selectedContracts = computed(() =>
  activeContracts.value.filter((c) => selectedContractIds.value.includes(c.id)),
);

const allowedProducts = computed(() => {
  const orgAllowed = saas.currentBuyerOrg?.allowedProducts;
  const chosen = selectedContracts.value;
  // 多选合约时，取所选合约支持产品的并集（再受机构白名单约束）
  const unionContractProducts = new Set<string>();
  let hasAnyRestriction = false;
  for (const c of chosen) {
    if (c.productCodes?.length) {
      hasAnyRestriction = true;
      for (const code of c.productCodes) unionContractProducts.add(code);
    }
  }
  return catalog.products.filter((p) => {
    const passOrg = !orgAllowed?.length || orgAllowed.includes(p.code);
    const passContract = !chosen.length || !hasAnyRestriction || unionContractProducts.has(p.code);
    return passOrg && passContract;
  });
});

const matchingContractsForProduct = computed(() => {
  const code = currentProduct.value?.code;
  if (!code) return selectedContracts.value;
  return selectedContracts.value.filter((c) => !c.productCodes?.length || c.productCodes.includes(code));
});

function toggleContract(id: string) {
  const idx = selectedContractIds.value.indexOf(id);
  if (idx >= 0) {
    if (selectedContractIds.value.length <= 1) {
      ElMessage.warning('至少保留一条生效交易合约');
      return;
    }
    selectedContractIds.value.splice(idx, 1);
  } else {
    selectedContractIds.value.push(id);
  }
}

function rfqContractBadges(rfq: RfqRequest): Array<{id: string; name: string; mode: 'platform' | 'own'}> {
  const ids = rfq.contractIds?.length ? rfq.contractIds : rfq.contractId ? [rfq.contractId] : [];
  const out: Array<{id: string; name: string; mode: 'platform' | 'own'}> = [];
  for (const cid of ids) {
    const ctr = saas.contracts.find((c) => c.id === cid);
    if (ctr) {
      out.push({id: ctr.id, name: ctr.name, mode: ctr.mode});
    }
  }
  if (!out.length && rfq.issuerQuotes.length) {
    const seen = new Set<string>();
    for (const q of rfq.issuerQuotes) {
      if (q.contractId && !seen.has(q.contractId)) {
        seen.add(q.contractId);
        out.push({
          id: q.contractId,
          name: q.contractName || q.contractId,
          mode: q.contractMode || 'platform',
        });
      }
    }
  }
  return out;
}

const currentProduct = computed(
  () => allowedProducts.value.find((p) => p.id === productId.value) ?? allowedProducts.value[0],
);

const rfqQuantityLabel = computed(() => {
  const code = currentProduct.value?.code || '';
  const st = normalizeSettlementType(terms.settlementType);
  if (['AQ', 'DQ'].includes(code)) {
    return st === 'Physical' ? '意向每日接股数（股 / 日）' : '意向名义本金';
  }
  if (code === 'VAN') {
    return st === 'Physical' ? '意向总接股数（股）' : '意向名义本金';
  }
  return '意向名义本金';
});

function paramsByIds(ids: string[]) {
  return ids
    .map((id) => catalog.params.find((p) => p.id === id))
    .filter((p): p is ParamAtom => !!p && !['uf', 'nakedNotePrice', 'grossMargin'].includes(p.key));
}

const solveParams = computed(() => paramsByIds(currentProduct.value?.quote.solveFor ?? []));
const commonParams = computed(() => paramsByIds(currentProduct.value?.quote.common ?? []));
const advancedParams = computed(() => paramsByIds(currentProduct.value?.quote.advanced ?? []));

function stateOf(param: ParamAtom) {
  return evaluateParamState(param.key, terms, param.key === solveKey.value);
}
const visibleCommonParams = computed(() => commonParams.value.filter((p) => stateOf(p).visible));
const visibleAdvancedParams = computed(() => advancedParams.value.filter((p) => stateOf(p).visible));
const publishedDaily = computed(() => saas.dailyQuotes.filter((d) => d.published));

function labelOf(param: ParamAtom) {
  return param.suffix ? `${param.title} (${param.suffix})` : param.title;
}

function paramHint(param: ParamAtom) {
  return stateOf(param).hint || '';
}

function custodianName(id: string) {
  return saas.custodianLabel(id, id);
}

function bestQuoteId(rfq: RfqRequest) {
  return getBestReleasedQuoteId(rfq);
}

function rfqSizeSummary(rfq: RfqRequest) {
  const mode = resolveOrderQuantityMode(rfq.productCode, normalizeSettlementType(rfq.terms.settlementType));
  if (mode === 'shares_per_day') {
    return `意向 ${rfq.notional.toLocaleString()} 股/日 (${rfq.currency})`;
  }
  if (mode === 'total_shares') {
    return `意向 ${rfq.notional.toLocaleString()} 股 (${rfq.currency})`;
  }
  return `意向规模 ${rfq.notional.toLocaleString()} ${rfq.currency}`;
}

function syncProductDefaults() {
  const prod = currentProduct.value;
  if (!prod) return;
  const firstSolve = solveParams.value[0]?.key || '';
  if (!solveParams.value.some((p) => p.key === solveKey.value)) {
    solveKey.value = firstSolve;
  }
  const all = [...commonParams.value, ...advancedParams.value];
  const isAqDq = ['AQ', 'DQ'].includes(prod.code);
  if (isAqDq && (!terms.underlying || terms.underlying === 'NVDA.US, AAPL.US')) {
    terms.underlying = '0700.HK';
    terms.currency = 'HKD';
  } else if (prod.code === 'VAN' && (!terms.underlying || terms.underlying === '0700.HK' || terms.underlying === 'NVDA.US, AAPL.US')) {
    terms.underlying = 'NVDA.US';
    terms.currency = 'USD';
  } else if (!isAqDq && prod.code !== 'VAN' && (!terms.underlying || terms.underlying === '0700.HK')) {
    terms.underlying = 'NVDA.US, AAPL.US';
    terms.currency = 'USD';
  }
  for (const p of all) {
    if (terms[p.key] == null || terms[p.key] === '') {
      terms[p.key] =
        p.key === 'underlying'
          ? isAqDq
            ? '0700.HK'
            : 'NVDA.US, AAPL.US'
          : p.defaultValue || '';
    }
    boolTerms[p.key] = terms[p.key] === 'yes';
  }
  // 切换产品时同步合理默认数量（AQ/DQ 默认 500 股/日，VAN 实物默认 2,000 股，票据默认 1,000,000）
  if (['AQ', 'DQ'].includes(prod.code)) {
    if (notional.value >= 100_000) notional.value = 500;
    if (!terms.settlementType) terms.settlementType = '1';
  } else if (prod.code === 'VAN') {
    if (notional.value >= 100_000) notional.value = 2000;
    if (!terms.settlementType) terms.settlementType = '1';
  } else if (notional.value < 10_000) {
    notional.value = 1_000_000;
  }
}

watch(
  () => terms.underlying,
  (val) => {
    const primary = parseUnderlyings(val)[0];
    if (primary && ['AQ', 'DQ', 'VAN'].includes(currentProduct.value?.code || '')) {
      terms.currency = primary.quoteCurrency;
    }
  },
);

const isSelfDirectedEndClient = computed(() => Boolean(auth.user?.linkedEndClientId));
const selfEndClientName = computed(
  () =>
    auth.user?.linkedEndClientName ||
    saas.visibleEndClients.find((c) => c.id === auth.user?.linkedEndClientId)?.name ||
    '本人账户',
);

watch(
  () => [saas.visibleEndClients, auth.user?.linkedEndClientId] as const,
  ([list, linkedId]) => {
    if (linkedId) {
      endClientId.value = linkedId;
      return;
    }
    // 机构代客：终端客户非必填，仅当已选客户不在当前可见列表时清空
    if (endClientId.value && !list.some((c) => c.id === endClientId.value)) {
      endClientId.value = '';
    }
  },
  {immediate: true},
);

watch(endClientId, (val) => {
  if (!val) discloseEndClient.value = false;
});

watch(
  activeContracts,
  (list) => {
    const validExisting = selectedContractIds.value.filter((id) => list.some((c) => c.id === id));
    if (validExisting.length) {
      selectedContractIds.value = validExisting;
    } else {
      // 默认勾选当前机构所有生效合约（同时覆盖平台合约与自有合约）
      selectedContractIds.value = list.map((c) => c.id);
    }
  },
  {immediate: true},
);

watch(
  allowedProducts,
  (list) => {
    if (list.length && !list.some((p) => p.id === productId.value)) {
      productId.value = list[0].id;
    }
  },
  {immediate: true},
);

watch(currentProduct, syncProductDefaults, {immediate: true});

async function submitRfq() {
  if (!currentProduct.value) {
    ElMessage.error('请选择产品类型');
    return;
  }
  if (activeContracts.value.length && !selectedContractIds.value.length) {
    ElMessage.error('请至少选择一条交易合约通道');
    return;
  }
  if (!notional.value || notional.value <= 0) {
    ElMessage.error('意向规模/股数必须大于 0');
    return;
  }
  try {
    const primary = parseUnderlyings(terms.underlying)[0];
    const nextTerms = {...terms, currency: terms.currency || primary.quoteCurrency || 'USD'};
    const rfq = await saas.createRfq({
      endClientId: endClientId.value || undefined,
      discloseEndClient: Boolean(endClientId.value && discloseEndClient.value),
      contractIds: selectedContractIds.value.length ? [...selectedContractIds.value] : undefined,
      productId: currentProduct.value.id,
      solveKey: solveKey.value,
      notional: notional.value,
      terms: nextTerms,
    });
    ElMessage.success(
      rfq.issuerQuotes.length
        ? `询价 ${rfq.code} 已直连发行商，实时收到 ${rfq.issuerQuotes.length} 条对客报价`
        : `询价 ${rfq.code} 已发出，等待发行商回价`,
    );
    newRfqDrawerOpen.value = false;
    expandedRfqIds.value = [rfq.id];
    page.value = 1;
    void fetchRfqPage();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '提交失败');
  }
}

function quoteOrderAllowed(q: IssuerQuote): boolean {
  return isQuoteContractOrderable(q, saas.contracts);
}

function canOrder(rfq: RfqRequest, quoteId?: string) {
  const base = canBuyerOrderRfq(rfq, quoteId);
  if (!base.allowed) return base;
  if (quoteId) {
    const q = rfq.issuerQuotes.find((x) => x.id === quoteId);
    if (q && !quoteOrderAllowed(q)) {
      return {allowed: false, reason: '该发行商合约仅开通询价权限，未开通下单权限'};
    }
  }
  return base;
}

function hydrateOrderForm(ctx: OrderDraftContext) {
  orderDraft.value = ctx;
  const meta = getAvailableOrderTypesForUnderlyings(ctx.underlying);
  const primary = meta.underlyings[0];

  orderForm.endClientId = auth.user?.linkedEndClientId
    ? auth.user.linkedEndClientId
    : ctx.defaultEndClientId && saas.visibleEndClients.some((c) => c.id === ctx.defaultEndClientId)
      ? ctx.defaultEndClientId
      : '';
  orderForm.currency = ctx.currency || primary.quoteCurrency || 'USD';
  orderForm.orderType = meta.defaultOrderType;
  orderForm.limitUnderlying = primary.code;
  orderForm.limitPrice = primary.defaultSpotPrice;
  orderForm.settlementType = normalizeSettlementType(ctx.terms.settlementType);
  orderForm.referenceSpotPrice = primary.defaultSpotPrice;
  orderForm.denomination = undefined;

  const mode = resolveOrderQuantityMode(
    ctx.productCode,
    isSettlementSelectableProduct(ctx.productCode) ? orderForm.settlementType : undefined,
  );
  if (mode === 'shares_per_day') {
    orderForm.sharesPerDay = Number(ctx.terms.sharesPerDay || ctx.defaultNotional) || 500;
    orderForm.notional = 500_000;
  } else if (mode === 'total_shares') {
    orderForm.totalShares = Number(ctx.defaultNotional) || 2000;
    orderForm.notional = 500_000;
  } else {
    orderForm.notional = ctx.defaultNotional || 500_000;
    orderForm.sharesPerDay = 500;
    orderForm.totalShares = 2000;
  }

  // 异步拉取挂钩标的实时行情，刷新限价参考价与实物交割现价
  const symbols = meta.underlyings.map((u) => u.code);
  if (symbols.length) {
    void api
      .getMarketQuotes(symbols)
      .then((quotes) => {
        const q = quotes[orderForm.limitUnderlying] ?? quotes[primary.code];
        if (q && q.price > 0) {
          orderForm.limitPrice = q.price;
          orderForm.referenceSpotPrice = q.price;
        }
      })
      .catch(() => {});
  }
}

function openOrderDrawerFromRfq(rfq: RfqRequest, quote: IssuerQuote) {
  hydrateOrderForm({
    kind: 'rfq',
    rfq,
    quote,
    productCode: rfq.productCode,
    productName: rfq.productName,
    underlying: rfq.terms.underlying || 'NVDA.US',
    currency: rfq.currency || 'USD',
    defaultNotional: rfq.notional,
    defaultEndClientId: rfq.endClientId || undefined,
    issuerName: saas.issuerLabel(quote.issuerOrgId, quote.issuerName),
    contractName: quote.contractName || rfq.contractName,
    contractMode: quote.contractMode || rfq.contractMode,
    solveTitle: rfq.solveTitle,
    solveSuffix: rfq.solveSuffix,
    clientPrice: quote.clientPrice ?? 0,
    validUntil: quote.validUntil || '18:00',
    terms: rfq.terms,
  });
}

function openOrderDrawerFromDaily(dq: DailyQuoteItem) {
  hydrateOrderForm({
    kind: 'daily',
    daily: dq,
    productCode: dq.productCode,
    productName: dq.productName,
    underlying: dq.underlying,
    currency: dq.currency || 'USD',
    defaultNotional: 500_000,
    issuerName: saas.issuerLabel(dq.issuerOrgId, dq.issuerName),
    solveTitle: dq.solveTitle,
    solveSuffix: '%',
    clientPrice: dq.clientPrice,
    validUntil: dq.validDate,
    terms: {...dq.terms, underlying: dq.underlying, tenor: dq.tenor},
  });
}

async function confirmPlaceOrder() {
  if (!orderDraft.value || !bookingValidation.value.valid) return;
  submittingOrder.value = true;
  try {
    const commonPayload = {
      currency: orderForm.currency,
      orderType: orderForm.orderType,
      limitUnderlying: orderForm.orderType === 'LIMIT_PRICE' ? orderForm.limitUnderlying : undefined,
      limitPrice: orderForm.orderType === 'LIMIT_PRICE' ? orderForm.limitPrice : undefined,
      settlementType: isSettlementSelectable.value ? orderForm.settlementType : undefined,
      notional: activeQuantityMode.value === 'notional' ? orderForm.notional : undefined,
      sharesPerDay: activeQuantityMode.value === 'shares_per_day' ? orderForm.sharesPerDay : undefined,
      totalShares: activeQuantityMode.value === 'total_shares' ? orderForm.totalShares : undefined,
      referenceSpotPrice: activeQuantityMode.value !== 'notional' ? orderForm.referenceSpotPrice : undefined,
      denomination: activeQuantityMode.value === 'notional' && orderForm.denomination ? orderForm.denomination : undefined,
    };

    const ord =
      orderDraft.value.kind === 'rfq' && orderDraft.value.rfq && orderDraft.value.quote
        ? await saas.placeOrderFromRfq(orderDraft.value.rfq.id, {
            quoteId: orderDraft.value.quote.id,
            endClientId: orderForm.endClientId || '',
            ...commonPayload,
          })
        : await saas.placeOrderFromDailyQuote(
            orderDraft.value.daily!.id,
            orderForm.endClientId || undefined,
            commonPayload.notional,
            commonPayload,
          );

    const execLabel = getOrderExecutionLabel(ord.orderType);
    orderDraft.value = null;
    ElMessage.success(
      `已按 ${ord.issuerName} · ${execLabel} 生成订单 ${ord.code}（${ord.status === 'pending_approval' ? '待内部审批' : '已送发行商 Last Look'}）`,
    );
    router.push('/buyer/orders');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '下单失败');
  } finally {
    submittingOrder.value = false;
  }
}

function openListingModal(rfq: RfqRequest, quote: IssuerQuote) {
  listingTarget.value = rfq;
  listingQuote.value = quote;
}

async function confirmLaunchListing() {
  if (!listingTarget.value) return;
  try {
    const lst = await saas.launchListingFromRfq(listingTarget.value.id, {
      ...listingForm,
      quoteId: listingQuote.value?.id,
    });
    ElMessage.success(`已挂出 Marketplace 跟单 ${lst.code}`);
    listingTarget.value = null;
    listingQuote.value = null;
    router.push('/buyer/marketplace');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '挂单失败');
  }
}

function statusLabel(status: RfqStatus) {
  return rfqStatusLabel(status);
}

function statusClass(status: RfqStatus) {
  return rfqStatusClass(status);
}
</script>

<style scoped>
.quote-compare-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 10px;
  margin-top: 10px;
}

.quote-option-card {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  color: var(--ink);
  transition: border-color 0.15s ease;
}

.quote-option-card.best {
  border-color: var(--teal);
  box-shadow: inset 0 0 0 1px var(--teal-soft);
}

.quote-option-price {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.quote-option-price small {
  font-size: 11px;
  color: var(--muted);
}

.quote-option-price strong {
  font-size: 20px;
  line-height: 1.25;
}

.order-sheet {
  width: min(560px, 100vw);
}

.client-summary-box {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
  font-size: 12.5px;
}

.booking-section {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.booking-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13px;
}

.quanto-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-style: normal;
  font-size: 10.5px;
  font-weight: 600;
  background: var(--indigo-soft);
  color: var(--indigo);
}

.order-opt-row {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
  padding: 2px 0;
}

.limit-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}

.settlement-toggle {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}

.settlement-toggle button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-1);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.settlement-toggle button small {
  font-weight: 400;
  font-size: 11px;
  color: var(--muted);
}

.settlement-toggle button.on {
  border-color: var(--teal);
  background: var(--teal-soft);
  color: var(--teal);
}

.settlement-toggle button.on small {
  color: var(--teal);
}

.calc-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}

.calc-grid.single {
  grid-template-columns: 1fr;
}

.calc-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--surface-1);
  border: 1px solid var(--line-soft);
}

.calc-card.highlight {
  border-color: var(--teal);
}

.calc-card small {
  font-size: 11px;
  color: var(--muted);
}

.calc-card strong {
  font-size: 14px;
}

.calc-card span {
  font-size: 11px;
  color: var(--muted);
}

.approval-hint {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 12.5px;
  line-height: 1.5;
}

.approval-hint.amber-box {
  background: var(--amber-soft);
  color: var(--amber);
}

.approval-hint.teal-box {
  background: var(--teal-soft);
  color: var(--teal);
}

.approval-hint.danger-box {
  background: var(--danger-soft);
  color: var(--danger);
}

.contract-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 140px;
  overflow-y: auto;
}

.contract-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--ink);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}

.contract-chip.on {
  border-color: var(--teal);
  background: var(--teal-soft);
}

.contract-chip strong {
  font-size: 12.5px;
}

.contract-chip small {
  color: var(--muted);
  font-size: 11px;
}

.btn-xs {
  padding: 2px 8px;
  font-size: 12px;
}

.quote-contract-tag {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 12px;
}

.rfq-page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}

.rfq-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.rfq-top-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.rfq-view-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.view-mode-switch {
  display: inline-flex;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 2px;
}

.view-mode-switch button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease, transform 0.12s ease;
}

.view-mode-switch button:active {
  transform: scale(0.96);
}

.view-mode-switch button.on {
  background: var(--surface-1);
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}

.rfq-filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  margin: 12px 0;
  border-radius: 10px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}

.rfq-filter-primary {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rfq-kw-input {
  width: 240px;
}

.rfq-mobile-filter-toggle {
  display: none;
  flex-shrink: 0;
}

.rfq-filter-extras {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.rfq-filter-select {
  width: 140px;
}

.rfq-date-picker {
  width: 230px !important;
}

@media (max-width: 767px) {
  .rfq-filter-bar {
    flex-direction: column;
    align-items: stretch;
    padding: 8px 10px;
    margin: 10px 0;
  }
  .rfq-filter-primary {
    width: 100%;
  }
  .rfq-kw-input {
    flex: 1;
    width: auto;
  }
  .rfq-mobile-filter-toggle {
    display: inline-flex;
  }
  .rfq-filter-extras {
    display: none;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    padding-top: 6px;
    border-top: 1px dashed var(--line);
  }
  .rfq-filter-extras.open {
    display: grid;
  }
  .rfq-filter-select {
    width: 100%;
  }
  .rfq-date-picker {
    grid-column: 1 / -1;
    width: 100% !important;
  }
  .rfq-quick-check {
    grid-column: 1 / -1;
  }
  .rfq-head-actions {
    width: 100%;
  }
  .rfq-head-actions button {
    flex: 1;
    justify-content: center;
  }
  .rfq-view-controls {
    width: 100%;
    justify-content: space-between;
  }
}

.rfq-quick-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink);
  cursor: pointer;
  padding: 0 4px;
}

.rfq-bulk-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  margin-bottom: 10px;
  border-radius: 10px;
  background: var(--teal-soft);
  border: 1px solid color-mix(in srgb, var(--teal) 36%, transparent);
  color: var(--ink);
  font-size: 12.5px;
}

.rfq-bulk-bar strong {
  color: var(--teal);
}

.rfq-bulk-bar .ghost {
  background: var(--surface-1);
  border-color: var(--line);
  color: var(--ink);
}

.rfq-bulk-bar .ghost:hover {
  border-color: var(--teal);
  color: var(--teal);
}

.rfq-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
}

.rfq-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  min-width: 920px;
}

.rfq-table thead th {
  text-align: left;
  padding: 10px 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}

.rfq-tr td {
  padding: 10px 10px;
  border-bottom: 1px solid var(--line-soft);
  vertical-align: middle;
}

.rfq-tr:hover td {
  background: color-mix(in srgb, var(--surface-2) 65%, transparent);
}

.rfq-tr.selected td {
  background: color-mix(in srgb, var(--teal) 8%, transparent);
}

.rfq-tr.expanded td {
  border-bottom-color: transparent;
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
}

.rfq-expand-btn {
  width: 24px;
  height: 24px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface-1);
  color: var(--ink);
  cursor: pointer;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.rfq-expand-btn:hover {
  border-color: var(--teal);
  color: var(--teal);
}

.rfq-code {
  font-weight: 700;
  font-size: 12.5px;
  color: var(--ink);
}

.rfq-prod-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.rfq-underlying {
  font-size: 12px;
  color: var(--indigo);
  background: var(--indigo-soft);
  border: 1px solid color-mix(in srgb, var(--indigo) 24%, transparent);
  padding: 1px 6px;
  border-radius: 5px;
}

.rfq-mini-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 3px;
  font-size: 11px;
  color: var(--muted);
}

.rfq-client-name {
  font-weight: 600;
  color: var(--ink);
}

.rfq-best-price {
  font-size: 15px;
  font-weight: 700;
}

.rfq-ops-cell {
  white-space: nowrap;
}

.share-btn {
  border-color: color-mix(in srgb, var(--indigo) 42%, transparent) !important;
  color: var(--indigo) !important;
  background: var(--indigo-soft) !important;
}

.share-btn:hover {
  border-color: var(--indigo) !important;
  background: color-mix(in srgb, var(--indigo) 24%, transparent) !important;
}

.rfq-expand-row td {
  padding: 0 12px 14px 44px;
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
  border-bottom: 1px solid var(--line);
}

.rfq-expand-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--surface-1);
  border: 1px solid var(--line);
}

.rfq-expand-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.rfq-pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
}

.new-rfq-sheet {
  width: min(680px, 100vw);
}

.contract-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--amber-soft);
  border: 1px solid var(--amber);
  color: var(--ink);
  font-size: 12.5px;
  margin-bottom: 10px;
}

@media (max-width: 640px) {
  .limit-row,
  .calc-grid,
  .settlement-toggle {
    grid-template-columns: 1fr;
  }
}
</style>
