<template>
  <svg
    class="action-ico"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
  >
    <!-- 分享图片 / 报价图 -->
    <template v-if="name === 'share'">
      <path
        d="M11.5 5.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4ZM4.5 9.7a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4ZM11.5 14.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z"
        stroke="currentColor"
        stroke-width="1.35"
      />
      <path
        d="M6 7.1l4-2.3M6 8.9l4 2.3"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
    </template>

    <!-- 导出 / 下载表格 -->
    <template v-else-if="name === 'download'">
      <path
        d="M8 2.2v7.6M5.2 7.2 8 10l2.8-2.8M2.8 11.2v1.3c0 .7.6 1.3 1.3 1.3h7.8c.7 0 1.3-.6 1.3-1.3v-1.3"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 新建 / 发起询价 -->
    <template v-else-if="name === 'plus'">
      <path
        d="M8 3.2v9.6M3.2 8h9.6"
        stroke="currentColor"
        stroke-width="1.65"
        stroke-linecap="round"
      />
    </template>

    <!-- 复制再询 -->
    <template v-else-if="name === 'copy'">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" stroke="currentColor" stroke-width="1.35" />
      <path
        d="M10.5 5.5V3.9c0-.8-.6-1.4-1.4-1.4H3.9c-.8 0-1.4.6-1.4 1.4v5.2c0 .8.6 1.4 1.4 1.4h1.6"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
    </template>

    <!-- 刷新 -->
    <template v-else-if="name === 'refresh'">
      <path
        d="M13 8a5 5 0 1 1-1.2-3.2M13 2.8v2.5h-2.5"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 筛选 -->
    <template v-else-if="name === 'filter'">
      <path
        d="M2.2 3.4h11.6L9.4 8.4v4l-2.8 1.2V8.4L2.2 3.4Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
    </template>

    <!-- 感叹号 / 页面说明 -->
    <template v-else-if="name === 'info'">
      <circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.35" />
      <path d="M8 5v3.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      <circle cx="8" cy="11" r="0.85" fill="currentColor" />
    </template>

    <!-- 数据隔离盾牌 -->
    <template v-else-if="name === 'shield'">
      <path
        d="M8 1.8L3.2 3.8v3.9c0 3.1 2 5.6 4.8 6.5 2.8-.9 4.8-3.4 4.8-6.5V3.8L8 1.8Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
      <path
        d="M6.1 8l1.3 1.3 2.6-2.7"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 表格视图 -->
    <template v-else-if="name === 'table'">
      <rect x="2.2" y="2.6" width="11.6" height="10.8" rx="1.6" stroke="currentColor" stroke-width="1.3" />
      <path d="M2.2 6h11.6M6.2 6v7.4" stroke="currentColor" stroke-width="1.3" />
    </template>

    <!-- 卡片视图 -->
    <template v-else-if="name === 'cards'">
      <rect x="2.2" y="2.4" width="11.6" height="4.8" rx="1.4" stroke="currentColor" stroke-width="1.3" />
      <rect x="2.2" y="8.8" width="11.6" height="4.8" rx="1.4" stroke="currentColor" stroke-width="1.3" />
    </template>

    <!-- 勾选 / 通过 -->
    <template v-else-if="name === 'check'">
      <path
        d="M3.2 8.2 6.5 11.4 12.8 4.8"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- AI 科技星芒 -->
    <template v-else-if="name === 'sparkle'">
      <path
        d="M8 1.8l1.4 4.2 4.2 1.4-4.2 1.4L8 13l-1.4-4.2L2.4 7.4 6.6 6 8 1.8Z"
        stroke="currentColor"
        stroke-width="1.3"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：询价 / 行情报价 -->
    <template v-else-if="name === 'nav-rfq'">
      <rect x="2" y="2.6" width="12" height="10.8" rx="2" stroke="currentColor" stroke-width="1.35" />
      <path
        d="M4.3 9.8 6.8 7.3 8.8 9.1 11.7 5.8"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M9.8 5.8h1.9v1.9"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：Tap-on 拼单聚合 -->
    <template v-else-if="name === 'nav-marketplace'">
      <path
        d="M8 2.2 13.6 5.2 8 8.2 2.4 5.2 8 2.2Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
      <path
        d="M2.4 8.2 8 11.2l5.6-3M2.4 11 8 14l5.6-3"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：订单与成交确认 -->
    <template v-else-if="name === 'nav-orders'">
      <path
        d="M4.2 2.2h5.4l2.8 2.8v8.4c0 .5-.4.9-.9.9H4.2c-.5 0-.9-.4-.9-.9V3.1c0-.5.4-.9.9-.9Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
      <path
        d="M9.4 2.4v2.8h2.8M5.8 9.6 7.3 11l3-3.1"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：存续观察脉冲 -->
    <template v-else-if="name === 'nav-lifecycle'">
      <path
        d="M1.8 8.2h2.7l1.6-4.2 2.4 8 1.8-5.2 1.2 1.4h2.7"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：终端客户 -->
    <template v-else-if="name === 'nav-clients'">
      <circle cx="6.2" cy="5.4" r="2.2" stroke="currentColor" stroke-width="1.35" />
      <path
        d="M2.2 13.4c.5-2.1 2-3.2 4-3.2s3.5 1.1 4 3.2"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
      <path
        d="M10.5 4.2a1.8 1.8 0 0 1 0 3.4M11.6 10.3c1.2.3 2 1.2 2.3 2.7"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
    </template>

    <!-- 导航：机构合约 -->
    <template v-else-if="name === 'nav-contracts'">
      <path
        d="M3.4 2.4h6.8c.6 0 1.1.5 1.1 1.1v9.4c0 .6-.5 1.1-1.1 1.1H3.4c-.6 0-1.1-.5-1.1-1.1V3.5c0-.6.5-1.1 1.1-1.1Z"
        stroke="currentColor"
        stroke-width="1.35"
      />
      <path
        d="M4.8 5.6h4M4.8 8.2h2.8M10.5 11.4l2.8-2.8"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
      <circle cx="12.6" cy="9.3" r="1.4" stroke="currentColor" stroke-width="1.25" />
    </template>

    <!-- 导航：收入返佣 -->
    <template v-else-if="name === 'nav-revenue'">
      <path
        d="M2.4 13.4h11.2M4.4 13.4V9.2M8 13.4V6.2M11.6 13.4V3.4"
        stroke="currentColor"
        stroke-width="1.45"
        stroke-linecap="round"
      />
      <path
        d="M4 6.2 7.8 3.6 11.6 2.4"
        stroke="currentColor"
        stroke-width="1.25"
        stroke-linecap="round"
        stroke-linejoin="round"
        opacity="0.7"
      />
    </template>

    <!-- 导航：参数字典（透明空心滑块，适配任意底色） -->
    <template v-else-if="name === 'nav-params'">
      <path
        d="M2.2 4.3h2.1M7.3 4.3h6.5M2.2 8h6.7M11.9 8h1.9M2.2 11.7h3.3M8.5 11.7h5.3"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
      <circle cx="5.8" cy="4.3" r="1.45" stroke="currentColor" stroke-width="1.35" />
      <circle cx="10.4" cy="8" r="1.45" stroke="currentColor" stroke-width="1.35" />
      <circle cx="7" cy="11.7" r="1.45" stroke="currentColor" stroke-width="1.35" />
    </template>

    <!-- 导航：产品定义 -->
    <template v-else-if="name === 'nav-products'">
      <path
        d="M8 2.1 13.2 5v6L8 13.9 2.8 11V5L8 2.1Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
      <path
        d="M2.8 5 8 7.9 13.2 5M8 7.9v6"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：机构准入 -->
    <template v-else-if="name === 'nav-orgs'">
      <path
        d="M2 13.6h12M3.2 13.6V3.4c0-.5.4-.9.9-.9h5.2c.5 0 .9.4.9.9v10.2M10.2 6.8h2c.5 0 .9.4.9.9v5.9M5.6 5.4h1.4M5.6 8h1.4M5.6 10.6h1.4"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：发行商（出票银行） -->
    <template v-else-if="name === 'nav-issuers'">
      <path
        d="M2.2 6 8 2.4 13.8 6H2.2ZM2.2 13.4h11.6M4.2 6v7.4M8 6v7.4M11.8 6v7.4"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>

    <!-- 导航：托管行（资产金库） -->
    <template v-else-if="name === 'nav-custodians'">
      <rect x="2.4" y="3.2" width="11.2" height="9.6" rx="1.8" stroke="currentColor" stroke-width="1.35" />
      <circle cx="8" cy="8" r="2.2" stroke="currentColor" stroke-width="1.35" />
      <path
        d="M8 5.8V4.8M8 11.2v-1M5.8 8H4.8M11.2 8h-1M4.6 12.8v1M11.4 12.8v1"
        stroke="currentColor"
        stroke-width="1.3"
        stroke-linecap="round"
      />
    </template>

    <!-- 导航：用户与权限审计 -->
    <template v-else-if="name === 'nav-users'">
      <circle cx="6.2" cy="5.2" r="2.1" stroke="currentColor" stroke-width="1.35" />
      <path
        d="M2.2 13.2c.5-2 2-3.1 4-3.1.8 0 1.5.2 2.1.5"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
      <path
        d="M11.4 7.4 8.8 8.5v2.2c0 1.7 1.1 3.1 2.6 3.6 1.5-.5 2.6-1.9 2.6-3.6V8.5l-2.6-1.1Z"
        stroke="currentColor"
        stroke-width="1.3"
        stroke-linejoin="round"
      />
    </template>
  </svg>
</template>

<script setup lang="ts">
export type ActionIconName =
  | 'share'
  | 'download'
  | 'plus'
  | 'copy'
  | 'refresh'
  | 'filter'
  | 'info'
  | 'shield'
  | 'table'
  | 'cards'
  | 'check'
  | 'sparkle'
  | 'nav-rfq'
  | 'nav-marketplace'
  | 'nav-orders'
  | 'nav-lifecycle'
  | 'nav-clients'
  | 'nav-contracts'
  | 'nav-revenue'
  | 'nav-params'
  | 'nav-products'
  | 'nav-orgs'
  | 'nav-issuers'
  | 'nav-custodians'
  | 'nav-users';

withDefaults(
  defineProps<{
    name: ActionIconName;
    size?: number;
  }>(),
  {
    size: 14,
  },
);
</script>

<style scoped>
.action-ico {
  flex-shrink: 0;
  display: inline-block;
  vertical-align: -0.15em;
}
</style>
