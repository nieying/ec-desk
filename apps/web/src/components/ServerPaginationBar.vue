<template>
  <div class="rfq-pagination">
    <span class="hint">共 {{ total }} {{ unit }}，当前第 {{ page }} 页</span>
    <el-pagination
      :current-page="page"
      :page-size="pageSize"
      :page-sizes="pageSizes"
      :total="total"
      background
      small
      layout="sizes, prev, pager, next"
      @update:current-page="onPage"
      @update:page-size="onSize"
    />
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    page: number;
    pageSize: number;
    total: number;
    unit?: string;
    pageSizes?: number[];
  }>(),
  {
    unit: '条',
    pageSizes: () => [10, 20, 50],
  },
);

const emit = defineEmits<{
  'update:page': [value: number];
  'update:pageSize': [value: number];
  change: [];
  'size-change': [];
}>();

function onPage(v: number) {
  emit('update:page', v);
  emit('change');
}

function onSize(v: number) {
  emit('update:pageSize', v);
  emit('size-change');
}
</script>
