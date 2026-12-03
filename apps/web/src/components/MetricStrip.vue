<template>
  <div class="metric-strip" role="tablist">
    <component
      :is="item.clickable !== false ? 'button' : 'div'"
      v-for="item in items"
      :key="item.key"
      :type="item.clickable !== false ? 'button' : undefined"
      class="metric-pill"
      :class="[
        item.tone ? `tone-${item.tone}` : 'tone-neutral',
        {
          clickable: item.clickable !== false,
          active: activeKey !== undefined && activeKey === item.key,
        },
      ]"
      :title="item.hint || item.label"
      @click="item.clickable !== false && emit('select', item.key)"
    >
      <span class="metric-dot" />
      <span class="metric-label">{{ item.label }}</span>
      <strong class="metric-val mono">{{ item.value }}</strong>
      <span v-if="item.suffix" class="metric-suffix">{{ item.suffix }}</span>
    </component>
  </div>
</template>

<script setup lang="ts">
export interface MetricStripItem {
  key: string;
  label: string;
  value: string | number;
  suffix?: string;
  tone?: 'neutral' | 'teal' | 'amber' | 'indigo' | 'danger';
  hint?: string;
  clickable?: boolean;
}

defineProps<{
  items: MetricStripItem[];
  activeKey?: string;
}>();

const emit = defineEmits<{
  (e: 'select', key: string): void;
}>();
</script>

<style scoped>
.metric-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.metric-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface-1);
  color: var(--ink);
  font-size: 12.5px;
  line-height: 1;
  transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.12s ease;
}

.metric-pill.clickable {
  cursor: pointer;
}

.metric-pill.clickable:hover {
  border-color: color-mix(in srgb, var(--teal) 55%, var(--line));
  background: var(--surface-2);
}

.metric-pill.active {
  border-color: var(--teal);
  background: var(--teal-soft);
}

.metric-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--muted);
  flex-shrink: 0;
}

.tone-teal .metric-dot {
  background: var(--teal);
}
.tone-amber .metric-dot {
  background: var(--amber);
}
.tone-indigo .metric-dot {
  background: var(--indigo);
}
.tone-danger .metric-dot {
  background: var(--danger);
}

.metric-label {
  color: var(--muted);
  font-weight: 500;
  white-space: nowrap;
}

.metric-pill.active .metric-label {
  color: var(--ink);
  font-weight: 600;
}

.metric-val {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink);
}

.tone-teal .metric-val {
  color: var(--teal);
}
.tone-amber .metric-val {
  color: var(--amber);
}
.tone-indigo .metric-val {
  color: var(--indigo);
}
.tone-danger .metric-val {
  color: var(--danger);
}

.metric-suffix {
  font-size: 11px;
  color: var(--muted);
  margin-left: -2px;
}

@media (max-width: 600px) {
  .metric-strip {
    gap: 6px;
  }
  .metric-pill {
    height: 31px;
    padding: 0 10px;
    font-size: 12px;
  }
  .metric-val {
    font-size: 13px;
  }
}
</style>
