<template>
  <div class="sk-root" role="status" aria-busy="true" aria-label="数据加载中">
    <!-- 表格模式骨架屏 -->
    <div v-if="mode === 'table'" class="sk-table">
      <div class="sk-thead">
        <span
          v-for="c in cols"
          :key="`th-${c}`"
          class="sk-bar sk-th"
          :style="{width: colWidth(c, true)}"
        />
      </div>
      <div v-for="r in rows" :key="`tr-${r}`" class="sk-row">
        <div
          v-for="c in cols"
          :key="`td-${r}-${c}`"
          class="sk-cell"
          :style="{flex: c === 1 ? '1.35' : c === cols ? '0.9' : '1'}"
        >
          <span class="sk-bar" :style="{width: colWidth(c, false, r)}" />
          <span
            v-if="c <= 2 && r % 2 === 1"
            class="sk-bar sk-sub"
            :style="{width: c === 1 ? '48%' : '56%'}"
          />
        </div>
      </div>
    </div>

    <!-- 移动端/桌面卡片模式骨架屏 -->
    <div v-else class="sk-cards">
      <div v-for="r in Math.min(rows, 5)" :key="`card-${r}`" class="sk-card">
        <div class="sk-card-top">
          <div class="sk-card-title-group">
            <span class="sk-bar" style="width: 136px; height: 15px" />
            <span class="sk-bar sk-sub" style="width: 210px; height: 11px" />
          </div>
          <span class="sk-pill" />
        </div>
        <div class="sk-card-tags">
          <span class="sk-pill sk-pill-sm" />
          <span class="sk-pill sk-pill-sm" style="width: 78px" />
          <span class="sk-pill sk-pill-sm" style="width: 64px" />
        </div>
        <div class="sk-card-foot">
          <span class="sk-bar" style="width: 42%; height: 12px" />
          <span class="sk-bar" style="width: 24%; height: 12px" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    mode?: 'table' | 'cards';
    rows?: number;
    cols?: number;
  }>(),
  {
    mode: 'table',
    rows: 6,
    cols: 6,
  },
);

function colWidth(colIndex: number, isHeader: boolean, rowIndex = 1): string {
  if (isHeader) {
    const headerPresets = ['68%', '58%', '52%', '48%', '56%', '46%', '50%'];
    return headerPresets[(colIndex - 1) % headerPresets.length];
  }
  const presets = ['82%', '74%', '66%', '58%', '70%', '62%', '76%'];
  return presets[(colIndex + rowIndex) % presets.length];
}
</script>

<style scoped>
.sk-root {
  width: 100%;
  animation: skFadeIn 0.18s ease-out;
}

.sk-table {
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
  background: var(--card);
}

.sk-thead {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
}

.sk-th {
  height: 11px;
  flex: 1;
  max-width: 110px;
}

.sk-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 13px 14px;
  border-bottom: 1px solid var(--line-soft);
}

.sk-row:last-child {
  border-bottom: 0;
}

.sk-cell {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sk-bar,
.sk-pill {
  display: block;
  border-radius: 6px;
  background: linear-gradient(
    90deg,
    var(--surface-2) 0%,
    var(--surface-3) 45%,
    var(--surface-2) 90%
  );
  background-size: 220% 100%;
  animation: skShimmer 1.35s ease-in-out infinite;
}

.sk-bar {
  height: 13px;
}

.sk-sub {
  height: 10px;
  opacity: 0.72;
}

.sk-cards {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sk-card {
  padding: 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--card);
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.sk-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.sk-card-title-group {
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex: 1;
  min-width: 0;
}

.sk-pill {
  width: 68px;
  height: 22px;
  border-radius: 999px;
  flex-shrink: 0;
}

.sk-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.sk-pill-sm {
  width: 88px;
  height: 20px;
}

.sk-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 8px;
  border-top: 1px solid var(--line-soft);
}

@keyframes skShimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -120% 0;
  }
}

@keyframes skFadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
