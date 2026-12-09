<template>
  <section class="card-panel pos-panel">
    <!-- 顶部工具条：搜索 + 视图切换 -->
    <div class="pos-toolbar">
      <div class="pos-search-wrap">
        <el-input
          v-model="keyword"
          size="small"
          clearable
          placeholder="搜索 ISIN / 产品 / 标的 / 客户…"
          class="pos-search-input"
        />
        <span class="pos-count-hint">共 <strong>{{ searchedPositions.length }}</strong> 笔持仓</span>
      </div>

      <div class="pos-view-switch">
        <button
          type="button"
          :class="{on: viewMode === 'table'}"
          @click="viewMode = 'table'"
        >
          <ActionIcon name="table" :size="13" />
          <span>台账表格</span>
        </button>
        <button
          type="button"
          :class="{on: viewMode === 'cards'}"
          @click="viewMode = 'cards'"
        >
          <ActionIcon name="cards" :size="13" />
          <span>紧凑卡片</span>
        </button>
      </div>
    </div>

    <!-- 骨架屏 Loading -->
    <TableSkeleton
      v-if="loading && !searchedPositions.length"
      :mode="viewMode"
      :rows="5"
      :cols="6"
    />

    <!-- 视图 1：高密度存续台账表（桌面默认，扫一眼看全盘，按需展开观察记录） -->
    <div v-else-if="viewMode === 'table'" class="pos-table-wrap">
      <table class="pos-table">
        <thead>
          <tr>
            <th style="width: 34px"></th>
            <th>ISIN / 产品与标的</th>
            <th>{{ role === 'issuer' ? '观察进度' : '客户与参与方' }}</th>
            <th style="text-align: right">名义本金</th>
            <th>关键线 / 票息</th>
            <th style="text-align: right">累计票息 / 累股</th>
            <th>状态与最新动态</th>
            <th style="text-align: right">操作</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="pos in searchedPositions" :key="pos.id">
            <tr
              class="pos-tr"
              :class="{expanded: expandedIds.includes(pos.id)}"
              @click="toggleExpand(pos.id)"
            >
              <td @click.stop>
                <button
                  type="button"
                  class="pos-expand-btn"
                  :title="expandedIds.includes(pos.id) ? '收起观察记录' : '展开观察记录'"
                  @click="toggleExpand(pos.id)"
                >
                  {{ expandedIds.includes(pos.id) ? '▾' : '▸' }}
                </button>
              </td>

              <!-- ISIN + 产品 + 标的 -->
              <td>
                <div class="pos-id-row">
                  <button
                    type="button"
                    class="link-code mono pos-isin"
                    :data-testid="`btn-pos-detail-${pos.id}`"
                    @click.stop="emit('open-detail', pos.id)"
                  >
                    {{ pos.isin }}
                  </button>
                  <span v-if="pos.kiTriggered" class="pos-ki-dot" title="已触发敲入">已敲入</span>
                </div>
                <div class="pos-prod-row">
                  <strong>{{ pos.productName }}</strong>
                  <span class="pos-under mono">{{ pos.underlying }}</span>
                  <span v-if="tenorText(pos)" class="pos-tenor">{{ tenorText(pos) }}</span>
                </div>
              </td>

              <!-- 参与方 / 期次 -->
              <td>
                <template v-if="role === 'buyer'">
                  <div class="pos-party-main">{{ pos.endClientName }}</div>
                  <div class="pos-party-sub">
                    {{ pos.custodianName }} · 代理 {{ saas.issuerLabel(pos.calcAgentOrgId, pos.calcAgentName) }}
                  </div>
                </template>
                <template v-else-if="role === 'desk'">
                  <div class="pos-party-main">{{ pos.buyerOrgName }} · {{ pos.endClientName }}</div>
                  <div class="pos-party-sub">
                    {{ pos.custodianName }} · 代理 {{ saas.issuerLabel(pos.calcAgentOrgId, pos.calcAgentName) }}
                  </div>
                </template>
                <template v-else>
                  <div class="pos-party-main">第 {{ pos.currentPeriod }} / {{ pos.totalPeriods }} 期</div>
                  <div class="pos-party-sub">下一观察 {{ pos.nextObservationDate }}</div>
                </template>
              </td>

              <!-- 名义本金 -->
              <td class="mono" style="text-align: right; white-space: nowrap">
                <strong class="pos-num">{{ pos.notional.toLocaleString() }}</strong>
                <div class="pos-party-sub">{{ pos.currency }}</div>
              </td>

              <!-- 精炼关键线与核心票息（零重复堆叠） -->
              <td>
                <div class="pos-levels mono">
                  <span>K <b>{{ pos.strikePct }}%</b></span>
                  <span v-if="pos.koPct != null">KO <b>{{ pos.koPct }}%</b></span>
                  <span v-if="pos.kiPct != null && pos.kiType !== 'NONE'" :class="{danger: pos.kiTriggered}">
                    {{ pos.kiType || 'KI' }} <b>{{ pos.kiPct }}%</b>
                  </span>
                </div>
                <div v-if="couponHint(pos)" class="pos-party-sub">{{ couponHint(pos) }}</div>
              </td>

              <!-- 累计票息 / 累股 -->
              <td class="mono" style="text-align: right; white-space: nowrap">
                <strong class="pos-yield teal">{{ yieldText(pos) }}</strong>
                <div class="pos-party-sub">第 {{ pos.currentPeriod }}/{{ pos.totalPeriods }} 期</div>
              </td>

              <!-- 状态 + 最近 1 条观察摘要 -->
              <td>
                <div class="pos-status-line">
                  <span class="badge" :class="posClass(pos.status)">{{ posText(pos.status) }}</span>
                  <span v-if="pos.status === 'active'" class="pos-next-obs mono">
                    下期 {{ pos.nextObservationDate }}
                  </span>
                </div>
                <div class="pos-latest-ev" :title="latestEvent(pos)?.summary || ''">
                  <template v-if="latestEvent(pos)">
                    <span class="mono">{{ latestEvent(pos)!.date.slice(5) }}</span>
                    <span>· {{ latestEvent(pos)!.observedPrice }}% · {{ eventText(latestEvent(pos)!.type) }}</span>
                  </template>
                  <template v-else>等待首个观察日</template>
                </div>
              </td>

              <!-- 快捷操作 -->
              <td style="text-align: right; white-space: nowrap" @click.stop>
                <div class="actions" style="justify-content: flex-end; gap: 5px">
                  <button
                    v-if="canObserve && role === 'desk' && pos.status === 'active'"
                    class="teal-btn btn-xs"
                    type="button"
                    :disabled="evalLoading?.[pos.id]"
                    :data-testid="`btn-eval-market-${pos.id}`"
                    @click="emit('eval-market', pos.id)"
                  >
                    {{ evalLoading?.[pos.id] ? '试算中…' : '行情试算' }}
                  </button>
                  <button
                    class="ghost btn-xs"
                    type="button"
                    @click="toggleExpand(pos.id)"
                  >
                    观察({{ pos.events.length }})
                  </button>
                  <button
                    class="ghost btn-xs"
                    type="button"
                    :data-testid="`btn-open-pos-drawer-${pos.id}`"
                    @click="emit('open-detail', pos.id)"
                  >
                    条款·日历
                  </button>
                </div>
              </td>
            </tr>

            <!-- 行内展开区：精简条款标签 + 紧凑观察记录微表 + 运营/发行商录入栏 -->
            <tr v-if="expandedIds.includes(pos.id)" class="pos-detail-tr">
              <td colspan="8">
                <div class="pos-expand-box">
                  <!-- 顶部：扩展条款补充 + 观察录入快捷条 -->
                  <div class="pos-expand-head">
                    <div class="pos-extra-terms">
                      <span
                        v-for="chip in extraTermChips(pos)"
                        :key="chip.key"
                        class="pos-term-tag"
                      >
                        <small>{{ chip.label }}</small>
                        <b>{{ chip.value }}</b>
                      </span>
                    </div>

                    <!-- 分销台 / 发行商：官方观察快速录入 -->
                    <div
                      v-if="canObserve && pos.status === 'active'"
                      class="pos-obs-entry"
                    >
                      <span class="pos-obs-label">官方观察：</span>
                      <el-input
                        v-model="obsLevels[pos.id]"
                        type="number"
                        step="0.5"
                        size="small"
                        style="width: 84px"
                        placeholder="收盘%"
                      />
                      <el-input
                        v-model="obsDates[pos.id]"
                        size="small"
                        style="width: 112px"
                        placeholder="YYYY-MM-DD"
                      />
                      <el-input v-model="obsRefs[pos.id]" size="small" style="width: 160px" placeholder="计算代理回执来源" />
                      <el-input
                        v-if="String(pos.terms?.koType || '').includes('Memory')"
                        v-model="obsHighs[pos.id]" type="number" size="small" style="width: 108px" placeholder="期内最高 %"
                      />
                      <button
                        class="teal-btn btn-xs"
                        type="button"
                        :data-testid="role === 'issuer' ? 'btn-issuer-observe' : 'btn-record-obs'"
                        :disabled="!canSubmitObs(pos)"
                        @click="submitObs(pos)"
                      >
                        {{ role === 'issuer' ? '确认官方水平' : '记录观察' }}
                      </button>
                      <button
                        v-if="role === 'issuer'"
                        class="ghost btn-xs"
                        type="button"
                        @click="emit('eval-market', pos.id)"
                      >
                        行情试算
                      </button>
                    </div>
                  </div>

                  <!-- 紧凑观察事件微表（单行高可读，无视觉疲劳） -->
                  <div v-if="pos.events.length" class="pos-ev-table-wrap">
                    <table class="pos-ev-table">
                      <thead>
                        <tr>
                          <th style="width: 102px">观察日期</th>
                          <th style="width: 96px">事件类型</th>
                          <th style="width: 88px; text-align: right">观察水平</th>
                          <th>事件说明与现金流 / 交割结论</th>
                          <th style="width: 124px; text-align: right">确认来源</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="ev in pos.events"
                          :key="ev.id"
                          :class="{
                            'is-ko': ev.type === 'ko' || ev.type === 'rebate',
                            'is-ki': ev.type === 'ki' || ev.type === 'mature_shares',
                          }"
                        >
                          <td class="mono">{{ ev.date }}</td>
                          <td>
                            <span class="pos-ev-type" :class="evTone(ev.type)">
                              {{ eventText(ev.type) }}
                            </span>
                          </td>
                          <td class="mono" style="text-align: right">
                            <strong>{{ ev.observedPrice }}%</strong>
                          </td>
                          <td class="pos-ev-summary">{{ ev.summary }}</td>
                          <td style="text-align: right">
                            <span class="pos-source-tag" :class="ev.verifiedByCalcAgent ? 'verified' : 'auto'">
                              {{ ev.verifiedByCalcAgent ? '计算代理确认' : '行情自动判定' }}
                            </span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div v-else class="pos-ev-empty">
                    尚无历史观察事件，等待首个观察日 <span class="mono">{{ pos.nextObservationDate }}</span>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>

      <div v-if="!searchedPositions.length" class="empty">
        {{ emptyText }}
      </div>
    </div>

    <!-- 视图 2：清爽紧凑卡片视图（移动端默认，同样默认折叠历史观察，零拥挤） -->
    <div v-else class="pos-cards-grid">
      <article v-for="pos in searchedPositions" :key="pos.id" class="pos-card">
        <div class="pos-card-head">
          <div style="min-width: 0">
            <div class="pos-id-row">
              <button
                type="button"
                class="link-code mono pos-isin"
                :data-testid="`btn-pos-detail-${pos.id}`"
                @click="emit('open-detail', pos.id)"
              >
                {{ pos.isin }}
              </button>
              <span class="pos-under mono">{{ pos.underlying }}</span>
              <span v-if="pos.kiTriggered" class="pos-ki-dot">已敲入</span>
            </div>
            <div class="pos-card-title">
              <strong>{{ pos.productName }}</strong>
              <span class="pos-party-sub">
                · {{ role === 'desk' ? `${pos.buyerOrgName} / ${pos.endClientName}` : role === 'buyer' ? pos.endClientName : `第 ${pos.currentPeriod}/${pos.totalPeriods} 期` }}
              </span>
            </div>
          </div>
          <span class="badge" :class="posClass(pos.status)">{{ posText(pos.status) }}</span>
        </div>

        <!-- 3 格核心数据条（清爽对齐，不再堆 10 个重复胶囊） -->
        <div class="pos-card-kpis">
          <div>
            <small>名义本金</small>
            <strong class="mono">{{ pos.notional.toLocaleString() }} {{ pos.currency }}</strong>
          </div>
          <div>
            <small>关键线（K / KO / KI）</small>
            <strong class="mono">
              {{ pos.strikePct }}% / {{ pos.koPct ?? '-' }}% / {{ pos.kiPct && pos.kiType !== 'NONE' ? `${pos.kiPct}%` : '无' }}
            </strong>
          </div>
          <div>
            <small>累计票息 / 累股</small>
            <strong class="mono teal">{{ yieldText(pos) }}</strong>
          </div>
        </div>

        <!-- 最新 1 条动态摘要 + 展开开关 -->
        <div class="pos-card-foot">
          <div class="pos-card-latest">
            <template v-if="latestEvent(pos)">
              <span class="mono">{{ latestEvent(pos)!.date }}</span>
              <span>· {{ latestEvent(pos)!.observedPrice }}% {{ eventText(latestEvent(pos)!.type) }}</span>
            </template>
            <template v-else>
              下期观察 <span class="mono">{{ pos.nextObservationDate }}</span>
            </template>
          </div>
          <div class="actions" style="gap: 6px">
            <button
              v-if="canObserve && role === 'desk' && pos.status === 'active'"
              class="teal-btn btn-xs"
              type="button"
              :disabled="evalLoading?.[pos.id]"
              :data-testid="`btn-eval-market-${pos.id}`"
              @click="emit('eval-market', pos.id)"
            >
              {{ evalLoading?.[pos.id] ? '试算中…' : '行情试算' }}
            </button>
            <button
              class="ghost btn-xs"
              type="button"
              @click="toggleExpand(pos.id)"
            >
              {{ expandedIds.includes(pos.id) ? '收起记录' : `观察记录(${pos.events.length})` }}
            </button>
            <button
              class="ghost btn-xs"
              type="button"
              :data-testid="`btn-open-pos-drawer-${pos.id}`"
              @click="emit('open-detail', pos.id)"
            >
              条款·日历
            </button>
          </div>
        </div>

        <!-- 卡片展开观察记录 -->
        <div v-if="expandedIds.includes(pos.id)" class="pos-card-expand">
          <div v-if="canObserve && pos.status === 'active'" class="pos-obs-entry" style="margin-bottom: 10px">
            <el-input
              v-model="obsLevels[pos.id]"
              type="number"
              step="0.5"
              size="small"
              style="width: 82px"
              placeholder="收盘%"
            />
            <el-input
              v-model="obsDates[pos.id]"
              size="small"
              style="width: 110px"
              placeholder="YYYY-MM-DD"
            />
            <el-input v-model="obsRefs[pos.id]" size="small" style="width: 160px" placeholder="计算代理回执来源" />
            <el-input
              v-if="String(pos.terms?.koType || '').includes('Memory')"
              v-model="obsHighs[pos.id]" type="number" size="small" style="width: 108px" placeholder="期内最高 %"
            />
            <button
              class="teal-btn btn-xs"
              type="button"
              :data-testid="role === 'issuer' ? 'btn-issuer-observe' : 'btn-record-obs'"
              :disabled="!canSubmitObs(pos)"
              @click="submitObs(pos)"
            >
              {{ role === 'issuer' ? '确认官方水平' : '记录观察' }}
            </button>
          </div>

          <div v-if="pos.events.length" class="pos-mini-ev-list">
            <div v-for="ev in pos.events" :key="ev.id" class="pos-mini-ev-row">
              <div class="pos-mini-ev-top">
                <span class="mono"><strong>{{ ev.date }}</strong> · {{ ev.observedPrice }}%</span>
                <span class="pos-source-tag" :class="ev.verifiedByCalcAgent ? 'verified' : 'auto'">
                  {{ ev.verifiedByCalcAgent ? '代理确认' : '行情判定' }}
                </span>
              </div>
              <div class="pos-ev-summary">{{ ev.summary }}</div>
            </div>
          </div>
          <div v-else class="pos-ev-empty">尚无历史观察记录</div>
        </div>
      </article>

      <div v-if="!searchedPositions.length" class="empty">{{ emptyText }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, reactive, ref, watchEffect} from 'vue';
import type {LifecyclePosition} from '@ec-desk/shared';
import ActionIcon from '@/components/ActionIcon.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';
import {enrichPositionTerms, formatTermChips} from '@/utils/formatTerms';

const props = withDefaults(
  defineProps<{
    positions: LifecyclePosition[];
    role: 'buyer' | 'desk' | 'issuer';
    loading?: boolean;
    canObserve?: boolean;
    evalLoading?: Record<string, boolean>;
    emptyText?: string;
  }>(),
  {
    loading: false,
    canObserve: false,
    emptyText: '当前筛选条件下暂无存续持仓',
  },
);

const emit = defineEmits<{
  'open-detail': [posId: string];
  'eval-market': [posId: string];
  'record-obs': [payload: {posId: string; level: number; date: string; sourceRef: string; periodHighPct?: number}];
}>();

const saas = useSaasStore();
const catalog = useCatalog();

const keyword = ref('');
const viewMode = ref<'table' | 'cards'>(
  typeof window !== 'undefined' && window.innerWidth < 768 ? 'cards' : 'table',
);
const expandedIds = ref<string[]>([]);
const obsLevels = reactive<Record<string, string>>({});
const obsDates = reactive<Record<string, string>>({});
const obsRefs = reactive<Record<string, string>>({});
const obsHighs = reactive<Record<string, string>>({});
const previousObservationDates = new Map<string, string>();

function handleResize() {
  if (window.innerWidth < 768 && viewMode.value === 'table') {
    viewMode.value = 'cards';
  }
}

onMounted(() => window.addEventListener('resize', handleResize));
onBeforeUnmount(() => window.removeEventListener('resize', handleResize));

watchEffect(() => {
  for (const p of props.positions) {
    if (previousObservationDates.get(p.id) === p.nextObservationDate) continue;
    previousObservationDates.set(p.id, p.nextObservationDate);
    obsDates[p.id] = /^\d{4}-\d{2}-\d{2}$/.test(p.nextObservationDate) ? p.nextObservationDate : '';
    obsLevels[p.id] = '';
    obsRefs[p.id] = '';
    obsHighs[p.id] = '';
  }
});

const searchedPositions = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return props.positions;
  return props.positions.filter((p) =>
    [p.isin, p.productName, p.productCode, p.underlying, p.endClientName, p.buyerOrgName, p.custodianName]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(kw)),
  );
});

function toggleExpand(id: string) {
  const idx = expandedIds.value.indexOf(id);
  if (idx >= 0) expandedIds.value.splice(idx, 1);
  else expandedIds.value.push(id);
}

function canSubmitObs(pos: LifecyclePosition) {
  const {id} = pos;
  return Boolean(obsLevels[id]?.trim() && obsDates[id]?.trim() && obsRefs[id]?.trim() &&
    (!String(pos.terms?.koType || '').includes('Memory') || obsHighs[id]?.trim()));
}

function submitObs(pos: LifecyclePosition) {
  if (!canSubmitObs(pos)) return;
  const posId = pos.id;
  emit('record-obs', {
    posId,
    level: Number(obsLevels[posId]),
    date: obsDates[posId],
    sourceRef: obsRefs[posId].trim(),
    periodHighPct: obsHighs[posId]?.trim() ? Number(obsHighs[posId]) : undefined,
  });
}

function latestEvent(pos: LifecyclePosition) {
  return pos.events.length ? pos.events[pos.events.length - 1] : null;
}

function tenorText(pos: LifecyclePosition) {
  const enriched = enrichPositionTerms(pos);
  const t = enriched.tenor;
  return t ? `${t}m` : '';
}

function couponHint(pos: LifecyclePosition) {
  const enriched = enrichPositionTerms(pos);
  const parts: string[] = [];
  if (enriched.couponPa) parts.push(`票息 ${enriched.couponPa}%`);
  if (enriched.couponBarrier) parts.push(`派息线 ${enriched.couponBarrier}%`);
  if (enriched.memory) parts.push(String(enriched.memory));
  if (enriched.stepdown) parts.push(`递减 ${enriched.stepdown}%`);
  return parts.join(' · ');
}

function extraTermChips(pos: LifecyclePosition) {
  // 展开行里仅展示表格主行未展示的补充条款，彻底避免重复
  const skipKeys = new Set(['underlying', 'strike', 'ko', 'ki', 'kiType', 'currency']);
  return formatTermChips(enrichPositionTerms(pos), pos.productCode, catalog.products, catalog.params).filter(
    (c) => !skipKeys.has(c.key),
  );
}

function yieldText(pos: LifecyclePosition) {
  return pos.productCode === 'AQ' || pos.productCode === 'DQ'
    ? `${pos.accumulatedShares.toLocaleString()} 股`
    : `${pos.paidCouponAmount.toLocaleString()} ${pos.currency}`;
}

function posText(s: LifecyclePosition['status']) {
  return {
    active: '存续中',
    knocked_out: '已提前敲出',
    early_redeemed: '提前平仓',
    matured_par: '到期还本',
    matured_shares: '到期接股',
  }[s];
}

function posClass(s: LifecyclePosition['status']) {
  if (s === 'active') return 'teal';
  if (s === 'knocked_out' || s === 'early_redeemed') return 'amber';
  if (s === 'matured_shares') return 'danger';
  return 'ink';
}

function eventText(type: string) {
  const map: Record<string, string> = {
    initial_fixing: '期初定盘',
    observation: '常规观察',
    coupon: '派息观察',
    missed_coupon: '未达派息线',
    ko: '提前敲出',
    ki: '触发敲入',
    rebate: '障碍返还',
    mature_par: '到期还本',
    mature_shares: '到期接股',
    aq_accrual: '每日累股',
    aq_settle: '周期交割',
  };
  return map[type] || type;
}

function evTone(type: string) {
  if (type === 'ko' || type === 'rebate') return 'amber';
  if (type === 'ki' || type === 'mature_shares') return 'danger';
  if (type === 'coupon' || type === 'mature_par') return 'teal';
  return 'neutral';
}
</script>

<style scoped>
.pos-panel {
  padding: 14px 16px;
}

.pos-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.pos-search-wrap {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 220px;
}

.pos-search-input {
  max-width: 300px;
}

.pos-count-hint {
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}

.pos-view-switch {
  display: inline-flex;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 2px;
}

.pos-view-switch button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.pos-view-switch button.on {
  background: var(--surface-1);
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}

/* ==================== 高密度台账表格 ==================== */
.pos-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
}

.pos-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.pos-table th {
  text-align: left;
  padding: 10px 12px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--muted);
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}

.pos-table td {
  padding: 12px 12px;
  border-bottom: 1px solid var(--line-soft);
  vertical-align: middle;
}

.pos-tr {
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.pos-tr:hover {
  background: var(--surface-2);
}

.pos-tr.expanded {
  background: var(--teal-soft);
}

.pos-expand-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--muted);
  cursor: pointer;
  display: grid;
  place-items: center;
  font-size: 11px;
  transition: border-color 0.14s ease, color 0.14s ease;
}

.pos-expand-btn:hover {
  border-color: var(--teal);
  color: var(--teal);
}

.pos-id-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.pos-isin {
  font-size: 12.5px;
  font-weight: 650;
}

.pos-ki-dot {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--danger-soft);
  color: var(--danger);
}

.pos-prod-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
  flex-wrap: wrap;
}

.pos-prod-row strong {
  font-size: 12.5px;
  color: var(--ink);
}

.pos-under {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--indigo-soft);
  color: var(--indigo);
}

.pos-tenor {
  font-size: 11px;
  color: var(--muted);
}

.pos-party-main {
  font-size: 12.5px;
  color: var(--ink);
  font-weight: 500;
}

.pos-party-sub {
  font-size: 11.5px;
  color: var(--muted);
  margin-top: 2px;
}

.pos-num {
  font-size: 13px;
  color: var(--ink);
}

.pos-yield {
  font-size: 13px;
}

.pos-levels {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}

.pos-levels b {
  color: var(--ink);
  font-weight: 600;
}

.pos-levels .danger b {
  color: var(--danger);
}

.pos-status-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.pos-next-obs {
  font-size: 11px;
  color: var(--muted);
}

.pos-latest-ev {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--muted);
  max-width: 220px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.btn-xs {
  padding: 4px 9px;
  font-size: 11.5px;
  border-radius: 999px;
}

/* ==================== 行内展开：清爽对账单式观察记录 ==================== */
.pos-detail-tr td {
  padding: 0;
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
}

.pos-expand-box {
  padding: 12px 16px 14px 44px;
  animation: posExpandIn 0.18s ease-out both;
}

@keyframes posExpandIn {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.pos-expand-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.pos-extra-terms {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pos-term-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--card);
  border: 1px solid var(--line);
  font-size: 11.5px;
}

.pos-term-tag small {
  color: var(--muted);
}

.pos-term-tag b {
  color: var(--ink);
  font-weight: 600;
}

.pos-obs-entry {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.pos-obs-label {
  font-size: 11.5px;
  color: var(--muted);
  font-weight: 600;
}

.pos-ev-table-wrap {
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  background: var(--card);
}

.pos-ev-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.pos-ev-table th {
  padding: 7px 11px;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
}

.pos-ev-table td {
  padding: 8px 11px;
  border-bottom: 1px solid var(--line-soft);
}

.pos-ev-table tr:last-child td {
  border-bottom: 0;
}

.pos-ev-table tr.is-ko {
  background: var(--amber-soft);
}

.pos-ev-table tr.is-ki {
  background: var(--danger-soft);
}

.pos-ev-type {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
}

.pos-ev-type.teal { background: var(--teal-soft); color: var(--teal); }
.pos-ev-type.amber { background: var(--amber-soft); color: var(--amber); }
.pos-ev-type.danger { background: var(--danger-soft); color: var(--danger); }
.pos-ev-type.neutral { background: var(--surface-2); color: var(--muted); }

.pos-ev-summary {
  color: var(--ink);
  line-height: 1.45;
}

.pos-source-tag {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: 999px;
  white-space: nowrap;
}

.pos-source-tag.verified {
  background: var(--teal-soft);
  color: var(--teal);
}

.pos-source-tag.auto {
  background: var(--surface-2);
  color: var(--muted);
}

.pos-ev-empty {
  padding: 12px;
  text-align: center;
  font-size: 12px;
  color: var(--muted);
  border: 1px dashed var(--line);
  border-radius: 10px;
  background: var(--card);
}

/* ==================== 紧凑卡片视图 ==================== */
.pos-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(420px, 1fr));
  gap: 12px;
}

.pos-card {
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}

.pos-card:hover {
  border-color: var(--teal);
  box-shadow: var(--shadow-sm);
}

.pos-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.pos-card-title {
  margin-top: 4px;
  font-size: 13px;
  color: var(--ink);
}

.pos-card-kpis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 9px 10px;
  border-radius: 10px;
  background: var(--surface-2);
}

.pos-card-kpis small {
  display: block;
  font-size: 10.5px;
  color: var(--muted);
  margin-bottom: 2px;
}

.pos-card-kpis strong {
  font-size: 12.5px;
  color: var(--ink);
}

.pos-card-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line-soft);
}

.pos-card-latest {
  font-size: 11.5px;
  color: var(--muted);
}

.pos-card-expand {
  padding-top: 10px;
  border-top: 1px dashed var(--line);
}

.pos-mini-ev-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pos-mini-ev-row {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-2);
  font-size: 12px;
}

.pos-mini-ev-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 3px;
}

@media (max-width: 768px) {
  .pos-panel {
    padding: 10px;
  }
  .pos-cards-grid {
    grid-template-columns: 1fr;
  }
  .pos-card-kpis {
    grid-template-columns: 1fr 1fr;
  }
  .pos-search-input {
    max-width: none;
  }
}
</style>
