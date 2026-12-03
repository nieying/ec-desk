<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>结构化产品定义</h1>
        <p>每个产品是由参数字典组合而成的有序条款集，卡片展示买方在询价单中看到的常用字段与可求解项。</p>
      </div>
    </div>

    <div class="switcher">
      <button
        v-for="item in CATEGORIES"
        :key="item"
        type="button"
        :class="{on: category === item}"
        @click="category = item"
      >
        {{ item }} ({{ count(item) }})
      </button>
    </div>

    <div class="product-grid">
      <button
        v-if="auth.can('catalog:manage')"
        class="product-card create"
        type="button"
        data-testid="new-product"
        @click="router.push('/products/new')"
      >
        <strong>+ 新建结构化产品</strong>
        <span>从参数字典中组合条款、排序并配置买方询价单求解项。</span>
      </button>
      <button v-for="product in visible" :key="product.id" class="product-card" type="button" @click="router.push(`/products/${product.id}`)">
        <span class="eyebrow">{{ product.category }}<template v-if="product.custom"> · 自定义</template></span>
        <strong>{{ product.name }}</strong>
        <span class="chips">
          <span v-for="title in titles(product.quote?.common ?? [], 4)" :key="title" class="chip">{{ title }}</span>
        </span>
        <span class="chips">
          <span v-for="title in titles(product.quote?.solveFor ?? [], 3)" :key="title" class="chip custom">求解 {{ title }}</span>
        </span>
      </button>
    </div>
    <div v-if="!visible.length" class="card-panel empty">当前产品分类下暂无产品定义</div>
  </div>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue';
import {useRouter} from 'vue-router';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {CATEGORIES, type ProductCategory} from '@ec-desk/shared';

const auth = useAuthStore();
const catalog = useCatalog();
const router = useRouter();
const category = ref<ProductCategory>('Notes');
const visible = computed(() => catalog.products.filter((item) => item.category === category.value));

function count(name: ProductCategory) {
  return catalog.products.filter((item) => item.category === name).length;
}

function titles(ids: string[], limit: number) {
  return ids
    .map((id) => catalog.params.find((item) => item.id === id)?.title)
    .filter((item): item is string => !!item)
    .slice(0, limit);
}
</script>
