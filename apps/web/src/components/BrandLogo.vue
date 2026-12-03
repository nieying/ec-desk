<template>
  <span
    class="spw-logo"
    :style="{width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size * 0.28)}px`}"
    aria-hidden="true"
  >
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient :id="bgGradId" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#134E46" />
          <stop offset="55%" stop-color="#0C3530" />
          <stop offset="100%" stop-color="#092120" />
        </linearGradient>
        <linearGradient :id="strokeGradId" x1="8" y1="28" x2="32" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#5EEAD4" />
          <stop offset="55%" stop-color="#E6FFFA" />
          <stop offset="100%" stop-color="#2DD4BF" />
        </linearGradient>
        <linearGradient :id="accentGradId" x1="25" y1="8" x2="33" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#FDE68A" />
          <stop offset="100%" stop-color="#F59E0B" />
        </linearGradient>
      </defs>

      <!-- 深邃翡翠曜石底板与细腻高光内描边 -->
      <rect width="40" height="40" rx="11" :fill="`url(#${bgGradId})`" />
      <rect
        x="0.75"
        y="0.75"
        width="38.5"
        height="38.5"
        rx="10.25"
        stroke="rgba(94, 234, 212, 0.28)"
        stroke-width="1.2"
      />

      <!-- 票据结构基底参考线（Barrier / Strike 层次感） -->
      <path
        d="M9.5 29.5H30.5"
        stroke="rgba(94, 234, 212, 0.24)"
        stroke-width="1.4"
        stroke-linecap="round"
      />
      <path
        d="M9.5 21.5H20.5"
        stroke="rgba(94, 234, 212, 0.2)"
        stroke-width="1.2"
        stroke-linecap="round"
        stroke-dasharray="2.2 2.4"
      />

      <!-- 核心结构化收益阶梯折线 + S&P 动势构图 -->
      <path
        d="M10.5 26.8L16.8 20.5L21.6 24.4L29.6 13.6"
        :stroke="`url(#${strokeGradId})`"
        stroke-width="2.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />

      <!-- 立体结构层叠菱片（象征三边分销与票据打包层） -->
      <path
        d="M10.5 14.2L14.5 11.4L18.5 14.2L14.5 17L10.5 14.2Z"
        fill="rgba(94, 234, 212, 0.22)"
        stroke="#5EEAD4"
        stroke-width="1.25"
        stroke-linejoin="round"
      />

      <!-- 敲出 / 定盘关键观察节点（金珀微光） -->
      <circle cx="29.6" cy="13.6" r="3.4" :fill="`url(#${accentGradId})`" />
      <circle cx="29.6" cy="13.6" r="1.2" fill="#FFFBEB" />
    </svg>
  </span>
</template>

<script setup lang="ts">
import {computed} from 'vue';

const props = withDefaults(
  defineProps<{
    size?: number;
  }>(),
  {
    size: 36,
  },
);

const uid = Math.random().toString(36).slice(2, 8);
const bgGradId = computed(() => `spw-bg-${uid}`);
const strokeGradId = computed(() => `spw-st-${uid}`);
const accentGradId = computed(() => `spw-ac-${uid}`);
</script>

<style scoped>
.spw-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
  box-shadow:
    0 2px 8px rgba(10, 46, 40, 0.26),
    inset 0 1px 0 rgba(255, 255, 255, 0.14);
}

.spw-logo svg {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
