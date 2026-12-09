<template>
  <div v-if="position" class="sheet-backdrop" @click="emit('close')"></div>
  <aside v-if="position" class="sheet sheet-wide" data-testid="position-detail-drawer">
    <div class="row-top" style="margin-bottom: 10px">
      <div>
        <div class="actions" style="gap: 8px; align-items: center">
          <h2 style="margin: 0">{{ position.isin }}</h2>
          <span class="badge">{{ position.productName }}</span>
          <span class="badge" :class="statusClass(position.status)">{{ statusLabel(position.status) }}</span>
          <span v-if="position.kiTriggered" class="badge danger">已敲入 (KI)</span>
        </div>
        <p class="hint" style="margin: 4px 0 0">
          {{ position.code }} · {{ position.underlying }} · {{ position.notional.toLocaleString() }} {{ position.currency }} · 第 {{ position.currentPeriod }}/{{ position.totalPeriods }} 期
        </p>
      </div>
      <div class="actions">
        <button
          v-if="position.status === 'active' && canUnwind"
          class="ghost btn-sm"
          type="button"
          data-testid="btn-open-unwind-box"
          @click="toggleUnwindBox"
        >
          {{ unwindBoxOpen ? '收起提前平仓' : '发起提前平仓 (Unwind)' }}
        </button>
        <button
          v-if="canEvaluate && position.status === 'active'"
          class="teal-btn btn-sm"
          type="button"
          :disabled="evaluating"
          data-testid="btn-drawer-eval-market"
          @click="runMarketEval"
        >
          {{ evaluating ? '试算中...' : '试算本期（不入账）' }}
        </button>
        <button class="ghost btn-sm" type="button" @click="emit('close')">关闭</button>
      </div>
    </div>

    <!-- 提前平仓 / 赎回快捷面板 -->
    <section v-if="unwindBoxOpen && position.status === 'active'" class="detail-section unwind-box" data-testid="unwind-form-box">
      <div class="row-top" style="margin-bottom: 8px">
        <h3 style="margin: 0">发起提前平仓 / 二级赎回 (Unwind)</h3>
        <span class="hint">提交后生成反向平仓订单，经确认交割自动结清或扣减当前存续持仓</span>
      </div>
      <div class="form-grid-2">
        <label class="field">
          <span>本次平仓名义本金 ({{ position.currency }}，上限 {{ position.notional.toLocaleString() }})</span>
          <el-input v-model.number="unwindForm.notional" type="number" data-testid="input-unwind-notional" />
        </label>
        <label class="field">
          <span>二级市场回购净价 (%)</span>
          <el-input v-model.number="unwindForm.unwindPrice" type="number" step="0.1" placeholder="如 98.5" data-testid="input-unwind-price" />
        </label>
      </div>
      <label class="field" style="margin-top: 8px">
        <span>平仓说明 / 原因（选填）</span>
        <el-input v-model="unwindForm.reason" placeholder="如：客户锁定阶段性收益 / 流动性需求" />
      </label>
      <div class="actions" style="justify-content: flex-end; margin-top: 10px">
        <button class="ghost btn-sm" type="button" @click="unwindBoxOpen = false">取消</button>
        <button
          class="solid btn-sm"
          type="button"
          :disabled="unwinding"
          data-testid="btn-submit-unwind"
          @click="submitUnwind"
        >
          {{ unwinding ? '提交中...' : '提交提前平仓卖单' }}
        </button>
      </div>
    </section>

    <!-- 1. 挂钩标的实时行情与 Worst-of 表现 -->
    <section class="detail-section">
      <div class="row-top" style="margin-bottom: 8px">
        <h3 style="margin: 0">1. 挂钩标的实时行情与 Worst-of 监控</h3>
        <div class="actions">
          <span v-if="overview?.markets?.length" class="hint">
            交易所日历：{{ overview.markets.join(' + ') }}（已自动跳过 {{ overview.holidaysSkippedCount }} 次节假日/周末）
          </span>
          <button class="ghost btn-xs" type="button" :disabled="loading" @click="loadOverview">刷新行情</button>
        </div>
      </div>

      <div v-if="loading && !overview" class="hint">正在拉取最新股票行情与交易日历...</div>
      <div v-else-if="overview?.underlyings?.length" class="kv-grid">
        <div
          v-for="u in overview.underlyings"
          :key="u.symbol"
          class="kv-item"
          :class="{solved: u.isWorstOf}"
        >
          <div class="row-top">
            <strong class="mono">{{ u.symbol }}</strong>
            <div class="actions" style="gap: 4px">
              <span v-if="u.isWorstOf" class="badge amber" style="font-size: 10px">Worst-of 最差</span>
              <span class="badge" style="font-size: 10px">{{ u.source === 'yahoo' ? 'Yahoo 实时' : '参考行情' }}</span>
            </div>
          </div>
          <small>{{ u.name }}</small>
          <div class="actions" style="justify-content: space-between; margin-top: 4px">
            <span class="mono">现价 <strong>{{ u.spotPrice }}</strong> {{ u.currency }}</span>
            <span class="mono" :style="{color: u.performancePct >= 100 ? '#0e6b5c' : u.performancePct < (position.kiPct || 70) ? '#b42318' : 'var(--ink)'}">
              相对期初 <strong>{{ u.performancePct }}%</strong>
            </span>
          </div>
          <small class="mono">期初定盘 {{ u.initialPrice }} · 日涨跌 {{ u.changePct > 0 ? '+' : '' }}{{ u.changePct }}%</small>
        </div>
      </div>
    </section>

    <!-- 2. 完整产品条款参数 -->
    <section class="detail-section">
      <div class="row-top" style="margin-bottom: 8px">
        <h3 style="margin: 0">2. 锁定产品条款参数</h3>
        <span class="hint">共 {{ totalTermCount }} 项条款 · 计算代理人 {{ saas.issuerLabel(position.calcAgentOrgId, position.calcAgentName) }}</span>
      </div>

      <div v-if="formattedTerms.core.length" class="kv-grid">
        <div v-for="item in formattedTerms.core" :key="item.key" class="kv-item">
          <small>{{ item.label }}</small>
          <strong class="mono">{{ item.displayValue }}</strong>
        </div>
      </div>
      <div v-if="formattedTerms.advanced.length || formattedTerms.extra.length" style="margin-top: 10px">
        <div class="hint" style="margin-bottom: 6px; font-weight: 600">进阶与补充条款</div>
        <div class="kv-grid">
          <div v-for="item in [...formattedTerms.advanced, ...formattedTerms.extra]" :key="item.key" class="kv-item">
            <small>{{ item.label }}</small>
            <strong class="mono">{{ item.displayValue }}</strong>
          </div>
        </div>
      </div>
    </section>

    <!-- 3. 存续观察日历（跳过法定节假日） -->
    <section class="detail-section">
      <div class="row-top" style="margin-bottom: 8px">
        <h3 style="margin: 0">3. 存续观察日历（自动跳过周末与法定节假日）</h3>
        <span class="hint">下一观察日：<strong class="mono">{{ position.nextObservationDate }}</strong></span>
      </div>

      <div v-if="overview?.schedule?.length" class="table-wrap" style="margin: 0">
        <table class="data-table">
          <thead>
            <tr>
              <th style="white-space: nowrap">期次</th>
              <th>实际观察日（已避节假日）</th>
              <th>有效敲出线</th>
              <th>状态 / 节假日顺延说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="slot in overview.schedule" :key="slot.period">
              <td class="mono" style="white-space: nowrap">
                {{ slot.period }}
                <span v-if="slot.inGuaranteed" class="badge indigo" style="margin-left: 4px; font-size: 10px">保息期</span>
                <span v-if="slot.isFinal" class="badge amber" style="margin-left: 4px; font-size: 10px">到期日</span>
              </td>
              <td class="mono">
                <strong>{{ slot.adjustedDate }}</strong>
                <div v-if="slot.shiftedDays > 0" class="hint" style="color: #b45309">
                  原定 {{ slot.scheduledDate }}（+{{ slot.shiftedDays }}d）
                </div>
              </td>
              <td class="mono">
                <template v-if="slot.inGuaranteed">不看敲出</template>
                <template v-else-if="slot.effectiveKoPct != null">{{ slot.effectiveKoPct }}%</template>
                <template v-else>-</template>
              </td>
              <td>
                <span class="badge" :class="slotClass(slot.status)">{{ slotText(slot.status) }}</span>
                <div v-if="slot.shiftedReason" class="hint" style="margin-top: 2px; color: #b45309">
                  {{ slot.shiftedReason }}
                </div>
                <div v-if="slot.eventSummary" class="hint" style="margin-top: 2px; color: var(--ink)">
                  {{ slot.eventSummary }}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- 4. 存续事件账本 -->
    <section class="detail-section">
      <div class="row-top" style="margin-bottom: 8px">
        <h3 style="margin: 0">4. 存续事件与现金流账本</h3>
        <span class="hint">
          已派息 {{ position.paidCouponAmount.toLocaleString() }} {{ position.currency }}
          <template v-if="position.accruedCouponAmount"> · 滚存 {{ position.accruedCouponAmount.toLocaleString() }}</template>
          <template v-if="position.accumulatedShares"> · 累计 {{ position.accumulatedShares.toLocaleString() }} 股</template>
        </span>
      </div>

      <div v-if="!position.events.length" class="hint">尚无存续观察事件记录</div>
      <div v-else class="timeline">
        <div
          v-for="ev in [...position.events].reverse()"
          :key="ev.id"
          class="timeline-item"
          :class="{ki: ev.type === 'ki' || ev.type === 'mature_shares', ko: ev.type === 'ko' || ev.type === 'rebate'}"
        >
          <div class="row-top" style="margin-bottom: 2px">
            <strong class="mono">{{ ev.date }} · 观察 {{ ev.observedPrice }}%</strong>
            <div class="actions" style="gap: 4px">
              <span class="badge">{{ eventTypeLabel(ev.type) }}</span>
              <span class="badge" :class="ev.verifiedByCalcAgent ? 'teal' : 'amber'">
                {{ ev.verifiedByCalcAgent ? '计算代理已确认' : '行情自动判定' }}
              </span>
            </div>
          </div>
          <div class="hint" style="color: var(--ink)">{{ ev.summary }}</div>
          <div v-if="ev.cashAmount || ev.sharesCount" class="mono hint" style="margin-top: 2px">
            <span v-if="ev.cashAmount">现金流：{{ ev.cashAmount.toLocaleString() }} {{ position.currency }}</span>
            <span v-if="ev.cashAmount && ev.sharesCount"> · </span>
            <span v-if="ev.sharesCount">交割股数：{{ ev.sharesCount.toLocaleString() }} 股</span>
          </div>
        </div>
      </div>
    </section>

    <div class="sheet-actions">
      <span class="hint">官方结果最终以计算代理人（{{ saas.issuerLabel(position.calcAgentOrgId, position.calcAgentName) }}）确认为准</span>
      <button class="solid" type="button" @click="emit('close')">关闭</button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {ElMessage} from 'element-plus';
import type {LifecyclePosition, ObservationScheduleItem, PositionScheduleOverview} from '@ec-desk/shared';
import {api} from '@/api/client';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';
import {useBuyerModules} from '@/composables/useBuyerModules';
import {buildFormattedOrderTerms, enrichPositionTerms} from '@/utils/formatTerms';

const props = defineProps<{
  position: LifecyclePosition | null;
  canEvaluate?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  updated: [];
}>();

const auth = useAuthStore();
const saas = useSaasStore();
const catalog = useCatalog();
const {hasFeature, hasModule} = useBuyerModules();
const canUnwind = computed(() => auth.can('order:unwind') && hasModule('lifecycle') && hasFeature('lifecycle', 'unwind'));

const loading = ref(false);
const evaluating = ref(false);
const overview = ref<PositionScheduleOverview | null>(null);
const unwindBoxOpen = ref(false);
const unwinding = ref(false);
const unwindForm = reactive({
  notional: 0,
  unwindPrice: 98.5,
  reason: '',
});

function toggleUnwindBox() {
  if (!props.position) return;
  unwindBoxOpen.value = !unwindBoxOpen.value;
  if (unwindBoxOpen.value) {
    unwindForm.notional = props.position.notional;
    unwindForm.unwindPrice = 98.5;
    unwindForm.reason = '';
  }
}

async function submitUnwind() {
  if (!props.position) return;
  if (!unwindForm.notional || unwindForm.notional <= 0 || unwindForm.notional > props.position.notional) {
    ElMessage.warning(`平仓本金须在 0 ~ ${props.position.notional.toLocaleString()} 之间`);
    return;
  }
  unwinding.value = true;
  try {
    const ord = await saas.createUnwindOrder({
      positionId: props.position.id,
      notional: unwindForm.notional,
      unwindPrice: unwindForm.unwindPrice,
      reason: unwindForm.reason || undefined,
    });
    unwindBoxOpen.value = false;
    ElMessage.success(`已创建提前平仓卖单 ${ord.code}，请前往订单中心跟进确认与交割`);
    emit('updated');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '发起提前平仓失败');
  } finally {
    unwinding.value = false;
  }
}

const cleanTerms = computed(() => {
  if (!props.position) return {};
  return enrichPositionTerms(props.position);
});

const formattedTerms = computed(() => {
  if (!props.position) return {core: [], advanced: [], extra: []};
  return buildFormattedOrderTerms({
    terms: cleanTerms.value,
    productCode: props.position.productCode,
    products: catalog.products,
    params: catalog.params,
  });
});

const totalTermCount = computed(
  () =>
    formattedTerms.value.core.length +
    formattedTerms.value.advanced.length +
    formattedTerms.value.extra.length,
);

async function loadOverview() {
  if (!props.position) {
    overview.value = null;
    return;
  }
  loading.value = true;
  try {
    overview.value = await api.getPositionSchedule(props.position.id);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载观察日历与行情失败');
  } finally {
    loading.value = false;
  }
}

async function runMarketEval() {
  if (!props.position) return;
  evaluating.value = true;
  try {
    const res = await saas.evaluatePositionWithMarket(props.position.id, {forceNextPeriod: true});
    if (res.missingDate) ElMessage.warning(`缺少 ${res.missingDate} 的观察行情，未入账`);
    else ElMessage.info(`行情试算：预计 ${res.generatedEventsCount} 条事件，未入账`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '行情自动评估失败');
  } finally {
    evaluating.value = false;
  }
}

watch(
  () => [props.position?.id, props.position?.events.length],
  () => {
    void loadOverview();
  },
  {immediate: true},
);

function statusLabel(s: LifecyclePosition['status']) {
  const map: Record<string, string> = {
    active: '存续中',
    knocked_out: '已提前敲出',
    early_redeemed: '已提前平仓赎回',
    matured_par: '到期还本',
    matured_shares: '到期接股结算',
  };
  return map[s] || s;
}

function statusClass(s: LifecyclePosition['status']) {
  if (s === 'active') return 'teal';
  if (s === 'knocked_out' || s === 'early_redeemed') return 'amber';
  if (s === 'matured_shares') return 'danger';
  return 'ink';
}

function slotText(s: ObservationScheduleItem['status']) {
  return {completed: '已完成', due: '到期应评估', upcoming: '待观察', terminated: '已提前终止'}[s];
}

function slotClass(s: ObservationScheduleItem['status']) {
  if (s === 'completed') return 'teal';
  if (s === 'due') return 'amber';
  if (s === 'terminated') return 'danger';
  return '';
}

function eventTypeLabel(t: string) {
  const map: Record<string, string> = {
    initial_fixing: '期初定盘',
    observation: '常规观察',
    coupon: '票息派发',
    ki: '触发敲入 (KI)',
    ko: '提前敲出 (KO)',
    rebate: '障碍返还',
    aq_accrual: '每日累股',
    aq_settle: '周期交割结算',
    mature_par: '到期还本',
    mature_shares: '到期接股结算',
  };
  return map[t] || t;
}
</script>
