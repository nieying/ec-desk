<template>
  <div class="rp-box" :class="{'is-delisted': delisted}">
    <!-- 左侧：精致 SVG 双层环形募集仪表盘（按 Max Size 真实比例分层展示已接受 + 待审核） -->
    <div class="rp-ring-wrap" :title="ringTooltip">
      <svg class="rp-svg" viewBox="0 0 64 64" aria-hidden="true">
        <!-- 背景环轨 -->
        <circle class="rp-track" cx="32" cy="32" :r="R" />

        <!-- 待审核层（叠加在已接受之后，琥珀色） -->
        <circle
          v-if="raisedPct > 0"
          class="rp-seg rp-pending"
          cx="32"
          cy="32"
          :r="R"
          :stroke-dasharray="`${raisedDash} ${C}`"
        />

        <!-- 已接受层（翡翠青） -->
        <circle
          v-if="acceptedPct > 0"
          class="rp-seg rp-accepted"
          cx="32"
          cy="32"
          :r="R"
          :stroke-dasharray="`${acceptedDash} ${C}`"
        />

        <!-- 最小发行门槛刻度线（Min Size 锚点） -->
        <line
          v-if="minSize > 0 && maxSize > 0 && minSize < maxSize"
          class="rp-min-tick"
          :x1="minTick.x1"
          :y1="minTick.y1"
          :x2="minTick.x2"
          :y2="minTick.y2"
        />
      </svg>

      <div class="rp-center">
        <strong class="mono">{{ Math.round(raisedPct) }}%</strong>
        <small>上限占比</small>
      </div>
    </div>

    <!-- 右侧：结构化紧凑募集读数（不再使用横贯全屏的超长条） -->
    <div class="rp-info">
      <div class="rp-top-line">
        <span class="rp-title">
          已募 <strong class="mono">{{ formatCompact(raisedAmount) }}</strong>
          <span class="rp-cap mono">/ {{ formatCompact(maxSize) }} {{ currency }}</span>
        </span>
        <span class="rp-threshold" :class="reachedMin ? 'ok' : 'wait'">
          {{ reachedMin ? `已达门槛 ${formatCompact(minSize)}` : `距成团差 ${formatCompact(minShortfall)}` }}
        </span>
      </div>

      <!-- 精致 3 色图例明细 -->
      <div class="rp-legend">
        <span class="rp-leg-item">
          <i class="dot accepted" />
          已接受 <b class="mono">{{ formatCompact(acceptedAmount) }}</b>
        </span>
        <span class="rp-leg-item">
          <i class="dot pending" />
          待审 <b class="mono">{{ formatCompact(pendingAmount) }}</b>
        </span>
        <span class="rp-leg-item">
          <i class="dot remain" />
          剩余 <b class="mono">{{ formatCompact(remainingMax) }}</b>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed} from 'vue';

const props = withDefaults(
  defineProps<{
    acceptedAmount: number;
    pendingAmount: number;
    minSize: number;
    maxSize: number;
    currency?: string;
    delisted?: boolean;
  }>(),
  {
    currency: 'USD',
    delisted: false,
  },
);

const R = 25;
const C = 2 * Math.PI * R;

const raisedAmount = computed(() => Math.max(0, props.acceptedAmount + props.pendingAmount));
const remainingMax = computed(() => Math.max(0, props.maxSize - raisedAmount.value));
const reachedMin = computed(() => raisedAmount.value >= props.minSize);
const minShortfall = computed(() => Math.max(0, props.minSize - raisedAmount.value));

const safeMax = computed(() => Math.max(1, props.maxSize || props.minSize || 1));
const acceptedPct = computed(() => Math.min(100, (Math.max(0, props.acceptedAmount) / safeMax.value) * 100));
const raisedPct = computed(() => Math.min(100, (raisedAmount.value / safeMax.value) * 100));

const acceptedDash = computed(() => (acceptedPct.value / 100) * C);
const raisedDash = computed(() => (raisedPct.value / 100) * C);

// 计算 Min Size 刻度在圆环上的位置（从正上方 -90deg 顺时针起算）
const minTick = computed(() => {
  const ratio = Math.min(1, Math.max(0, props.minSize / safeMax.value));
  const angle = -Math.PI / 2 + ratio * Math.PI * 2;
  const rIn = R - 4.5;
  const rOut = R + 4.5;
  return {
    x1: 32 + Math.cos(angle) * rIn,
    y1: 32 + Math.sin(angle) * rIn,
    x2: 32 + Math.cos(angle) * rOut,
    y2: 32 + Math.sin(angle) * rOut,
  };
});

const ringTooltip = computed(
  () =>
    `已募集 ${raisedAmount.value.toLocaleString()}（已接受 ${props.acceptedAmount.toLocaleString()} + 待审 ${props.pendingAmount.toLocaleString()}） / 最小发行额 ${props.minSize.toLocaleString()} / 最大上限 ${props.maxSize.toLocaleString()} ${props.currency}`,
);

function formatCompact(val: number): string {
  if (val >= 1_000_000) {
    const m = val / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (val >= 10_000) {
    const k = val / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return val.toLocaleString();
}
</script>

<style scoped>
.rp-box {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 14px;
  border-radius: 12px;
  background: var(--card);
  border: 1px solid var(--line);
  min-width: 0;
}

.rp-box.is-delisted {
  opacity: 0.72;
}

.rp-ring-wrap {
  position: relative;
  width: 60px;
  height: 60px;
  flex-shrink: 0;
}

.rp-svg {
  width: 60px;
  height: 60px;
  display: block;
}

.rp-track {
  fill: none;
  stroke: var(--surface-3);
  stroke-width: 6;
}

.rp-seg {
  fill: none;
  stroke-width: 6;
  stroke-linecap: round;
  transform: rotate(-90deg);
  transform-origin: 32px 32px;
  transition: stroke-dasharray 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}

.rp-accepted {
  stroke: var(--teal);
}

.rp-pending {
  stroke: var(--amber);
}

.rp-min-tick {
  stroke: var(--ink);
  stroke-width: 1.8;
  stroke-linecap: round;
  opacity: 0.72;
}

.rp-center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.05;
}

.rp-center strong {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}

.rp-center small {
  font-size: 8.5px;
  color: var(--muted);
  margin-top: 1px;
}

.rp-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.rp-top-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}

.rp-title {
  font-size: 12.5px;
  color: var(--muted);
}

.rp-title strong {
  font-size: 14px;
  color: var(--ink);
}

.rp-cap {
  font-size: 12px;
  color: var(--muted);
}

.rp-threshold {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  white-space: nowrap;
}

.rp-threshold.ok {
  background: var(--teal-soft);
  color: var(--teal);
}

.rp-threshold.wait {
  background: var(--amber-soft);
  color: var(--amber);
}

.rp-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  font-size: 11.5px;
  color: var(--muted);
}

.rp-leg-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.rp-leg-item b {
  color: var(--ink);
  font-weight: 600;
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.dot.accepted { background: var(--teal); }
.dot.pending { background: var(--amber); }
.dot.remain { background: var(--surface-3); border: 1px solid var(--line); }

@media (max-width: 640px) {
  .rp-box {
    padding: 10px 11px;
    gap: 10px;
  }
}
</style>
